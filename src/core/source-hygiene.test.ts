import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * No control characters in source.
 *
 * This has bitten this project more than once, and it is worth a test because
 * of how it fails rather than how often. A `\b` in a regular expression,
 * passed through a shell heredoc into a JavaScript template literal, arrives
 * as an actual backspace - U+0008. The file still parses. The regex still
 * runs. The word boundary is simply gone, and the character that replaced it
 * is invisible in an editor, invisible in a diff and invisible in review.
 *
 * One such character sat in `extractRecallSubject` from the commit that
 * introduced it until this test was written, silently turning a word-boundary
 * assertion into a match for a literal backspace that no input would ever
 * contain.
 *
 * Tabs, newlines and carriage returns are allowed; nothing else below 0x20 is.
 */

/** The repository root, so the scan is not limited to one package. */
const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

/**
 * Everything under `src`, `packages` and `apps`, since the fault can land in
 * any file a patch touches.
 *
 * The list of roots is not cosmetic. This test scanned `src` alone, and when
 * the shared primitives moved to `packages/core` they left both checks below
 * without anything failing - the scan simply stopped seeing them. A hygiene
 * test that silently narrows its own scope is worse than no hygiene test,
 * because the green tick is still there. `expect(files.length)` below is the
 * guard against that happening again.
 */
const SCAN_ROOTS = ['src', 'packages', 'apps'];

function sourceFiles(directory: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(directory)) {
    // Build output and dependencies are not ours to police.
    if (entry === 'node_modules' || entry === 'dist') continue;

    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      found.push(...sourceFiles(path));
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      found.push(path);
    }
  }
  return found;
}

function allSourceFiles(): string[] {
  return SCAN_ROOTS.flatMap((root) => {
    const path = join(ROOT, root);
    // `apps/` does not exist yet. A missing root is not a failure; a root that
    // exists and is skipped would be.
    try {
      if (!statSync(path).isDirectory()) return [];
    } catch {
      return [];
    }
    return sourceFiles(path);
  });
}

const FORBIDDEN = new RegExp(
  '[' +
    String.fromCharCode(0) +
    '-' +
    String.fromCharCode(8) +
    String.fromCharCode(11) +
    String.fromCharCode(12) +
    String.fromCharCode(14) +
    '-' +
    String.fromCharCode(31) +
    ']',
  'g',
);

describe('source hygiene', () => {
  const files = allSourceFiles();

  it('finds source to check', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  /**
   * The scan reaches every workspace root that exists.
   *
   * Stated as its own test because the failure it guards against is a silent
   * one: moving a module into a package it does not scan takes it out of every
   * check in this file and nothing goes red.
   */
  it('scans the shared packages, not just the application', () => {
    const scanned = files.map((file) => file.replace(ROOT, '').replace(/\\/g, '/'));
    expect(scanned.some((file) => file.startsWith('src/'))).toBe(true);
    expect(scanned.some((file) => file.startsWith('packages/core/src/'))).toBe(true);
  });

  it('contains no control characters', () => {
    const offenders: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const matches = text.match(FORBIDDEN);
      if (!matches) continue;

      // Report where, and as a code point: the character itself would be
      // invisible in the failure message too.
      const line = text.slice(0, text.search(FORBIDDEN)).split('\n').length;
      const codes = [...new Set(matches.map((c) => 'U+' + c.charCodeAt(0).toString(16).padStart(4, '0')))];
      offenders.push(`${file.replace(ROOT, '')}:${line} has ${matches.length} (${codes.join(', ')})`);
    }

    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  /**
   * No form of address is hard-coded outside `persona/`.
   *
   * The same shape of failure as the one above: it parses, it runs, and the
   * only symptom is Victor sounding slightly wrong. `voice.ts` exports
   * `ADDRESS_FORMS` and `carriesAddress` precisely so that every matcher is
   * built from one list, and the commit that introduced the second form said
   * so - naming the orchestrator's rate check among the matchers it had
   * rebuilt.
   *
   * It had not been. Both call sites kept a literal `/\bsir\b/`, which knew
   * only one of the two forms, and the damage ran both ways: a reply saying
   * "boss" was reported as unaddressed, so the rolling window under-counted
   * and the address was allowed more often than its target - while `repair`,
   * which does know both forms, saw an address the caller had declared absent
   * and stripped it out. Every "boss" a model produced was deleted. Nothing
   * failed; 1203 tests passed either side of the fix.
   *
   * So the rule is structural rather than remembered. Comments are stripped
   * first, because the explanation above is allowed to quote the pattern it
   * forbids.
   */
  it('hard-codes no single form of address outside the persona module', () => {
    const offenders: string[] = [];

    for (const file of files) {
      const relative = file.replace(ROOT, '').replace(/\\/g, '/');
      // `persona/` owns the forms and is where the list itself lives.
      if (relative.startsWith('src/persona/')) continue;

      const withoutComments = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');

      for (const form of ['sir', 'boss']) {
        // The shape of the bug: a word-boundary match on one form, in a regex
        // literal or built by hand, instead of asking `voice.ts`.
        const pattern = new RegExp('\\\\b' + form + '\\\\b', 'i');
        if (pattern.test(withoutComments)) {
          offenders.push(
            `${relative} matches a hard-coded "${form}" boundary - use carriesAddress() or ADDRESS_FORMS from persona/voice.ts`,
          );
        }
      }
    }

    expect(offenders, offenders.join('\n')).toEqual([]);
  });
  /**
   * The shared packages must not name an application.
   *
   * This is the whole premise of `packages/`. A primitive that says "Victor"
   * in a message, a database name or a default is not shared: it is Victor's,
   * on loan, and the day AXUM uses it the wrong product's name appears in
   * front of a user. The leak is cheap to introduce - copying one line out of
   * `src/` is enough - and invisible until someone reads AXUM's error text.
   * The names come from the caller: see `PathManagerOptions.appName` and
   * `IndexedDbStoreOptions.dbName`.
   *
   * Comments are stripped before the check. Prose explaining which
   * application a boundary was drawn against is useful; a name that reaches a
   * user, a database or a default is the fault.
   *
   * `VictorError` is one allowed exception, and it is a wart rather than a
   * decision: it is the error class every package throws, renaming it touches
   * hundreds of call sites, and a type name is not something a user reads.
   *
   * `packages/link/` is the other, and it is a real one. That package IS the
   * protocol between the two named parties, so an identity is a wire value
   * there, the way `'GET'` is a wire value in an HTTP library.
   *
   * The allowance is an enumerated list of exact literals, not a pattern, and
   * that distinction is the whole of its safety. Each entry is a constant the
   * protocol defines; everything else still fails, including a name inside any
   * other string, which is how a message or a database name would appear.
   * Adding to this list is a deliberate act with a reason attached, which is
   * exactly the bar a product name in shared code should have to clear.
   */
  /**
   * A package named for an application belongs to it, and may say so.
   *
   * The rule this guard enforces is that *shared* code does not name one
   * product, because shared code is read by both and a name in it is one
   * product's vocabulary appearing in the other's output. A package whose
   * directory is named for an application is not shared — `axum-persona` is
   * AXUM's character, the way `src/persona/` is the other's — so there is
   * nothing for the rule to protect there.
   *
   * It may also name the *other* application, and that is deliberate rather
   * than tolerated: AXUM's system prompt has to tell it that it is not the only
   * assistant and not a replacement for the one on the user's own machine,
   * which cannot be said without naming it. A test in that package asserts the
   * prompt says so.
   *
   * The exemption is keyed to the directory name, so it is visible from the
   * path rather than recorded in a list someone has to find. Everything under
   * `packages/` that is not named for an application is still held to the full
   * rule, which is where the guard does its work.
   */
  const APPLICATION_OWNED = /^packages\/(?:victor|axum)-/;

  const PROTOCOL_LITERALS = [
    // The two identities the protocol addresses. Without them there is nothing
    // to check a recipient against.
    "'axum'",
    "'victor'",
    // The tag marking a note as allowed to travel back. Defined by the
    // receiving side, recognised by the sender, and a tag rather than a hidden
    // setting so a person can see what is shared by looking at their notes.
    "'share-with-axum'",
  ] as const;
  it('names no application inside the shared packages', () => {
    const offenders: string[] = [];
    // Case-insensitive, to catch `'victor'` used as a database or file name.
    // Everything but the identifier `VictorError`.
    const named = /victor(?!error)|axum/i;

    for (const file of files) {
      const relative = file.replace(ROOT, '').replace(/\\/g, '/');
      if (!relative.startsWith('packages/')) continue;
      if (APPLICATION_OWNED.test(relative)) continue;

      const withoutComments = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      /**
       * The packages that carry the protocol itself.
       *
       * `link` defines the envelope and `wire` carries it, and neither can
       * address a message without naming the two endpoints: `LinkIdentity`
       * *is* `'axum' | 'victor'`. The exemption stays as narrow as it was —
       * only the exact literals are removed, so a sentence, a file name or an
       * id that happens to contain a product name still fails below.
       */
      const isProtocol =
        relative.startsWith('packages/link/') || relative.startsWith('packages/wire/');

      for (const rawLine of withoutComments.split('\n')) {
        // In the protocol package only, the two identities are wire values.
        // Removing just the exact literals leaves any longer string intact, so
        // a message or a file name carrying a product name still fails below.
        let line = rawLine;
        if (isProtocol) {
          for (const literal of PROTOCOL_LITERALS) line = line.split(literal).join('');
        }
        if (named.test(line)) {
          offenders.push(`${relative} names an application: ${rawLine.trim()}`);
        }
      }
    }

    expect(
      offenders,
      offenders.join('\n') + '\n\nA shared package takes the name from its caller.',
    ).toEqual([]);
  });
});

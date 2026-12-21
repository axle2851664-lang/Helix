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

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

/** Everything under src, since the fault can land in any file a patch touches. */
function sourceFiles(directory: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      found.push(...sourceFiles(path));
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      found.push(path);
    }
  }
  return found;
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
  const files = sourceFiles(ROOT);

  it('finds source to check', () => {
    expect(files.length).toBeGreaterThan(40);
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
});

/**
 * The UI harness never reaches the product.
 *
 * `.harness/` mounts a workspace against a fake mailbox and a fake action
 * runner so interactions can be driven in a browser. That fake is exactly the
 * thing this codebase refuses to ship: a plausible inbox. It is kept out by
 * construction - `tsconfig.app.json` includes only `src`, and the build
 * starts from `index.html` - but "kept out by construction" is a claim that
 * goes stale the moment somebody adds a path alias, so it is also a test.
 */
describe('the UI harness stays out of the product', () => {
  it('is imported by nothing under src', () => {
    const offenders = sourceFiles(ROOT).filter((path) =>
      // Both forms: `from '...'` and a bare side-effect `import '...'`. The
      // first version of this test only caught the first, which made it a
      // decoration rather than a guard - proven by adding a side-effect
      // import and watching it pass.
      /(?:from|import)\s+['"][^'"]*\.harness\//.test(readFileSync(path, 'utf8')),
    );

    expect(offenders).toEqual([]);
  });
});

/**
 * No hand-written vendor prefixes for backdrop-filter.
 *
 * A build setting, caught as a bug, kept as a test, because of how completely
 * it hid. Every glass surface in Victor declared `backdrop-filter` and then
 * `-webkit-backdrop-filter` on the next line, the belt-and-braces spelling
 * that has been correct for a decade. The CSS minifier, lacking an explicit
 * target, read the pair as a duplicate, kept the prefixed one and dropped the
 * standard one - and Chromium, which is what WebView2 is, removed support for
 * the `-webkit-` alias years ago.
 *
 * So the shipped stylesheet asked for a blur using the one spelling the
 * engine no longer answers to. `CSS.supports('-webkit-backdrop-filter', ...)`
 * returns false in Chromium; the declaration was inert. Every panel rendered
 * as flat translucent fill, the whole time, and it looked like a design
 * choice rather than a broken one.
 *
 * The fix is `build.cssTarget` naming the browsers Victor actually runs in,
 * which makes prefixing the build's job. This test keeps the hand-written
 * ones from coming back, because a re-added `-webkit-` line would shadow the
 * standard property again and the only symptom would be glass that quietly
 * stopped being glass.
 */
describe('backdrop-filter prefixes', () => {
  it('are left to the build, not written by hand', () => {
    const styles = join(ROOT, 'ui', 'styles');
    const offenders: string[] = [];

    for (const name of readdirSync(styles)) {
      if (!name.endsWith('.css')) continue;
      const text = readFileSync(join(styles, name), 'utf8');
      text.split(/\r?\n/).forEach((line, index) => {
        // A declaration, not the @supports condition that tests for it.
        if (/^\s*-webkit-backdrop-filter\s*:/.test(line)) {
          offenders.push(`${name}:${index + 1}`);
        }
      });
    }

    expect(offenders, 'remove these and let cssTarget handle prefixing').toEqual([]);
  });

  /** And the target that makes that safe is actually set. */
  it('because the build names the browsers it targets', () => {
    const config = readFileSync(join(ROOT, '..', 'vite.config.ts'), 'utf8');
    expect(config).toMatch(/cssTarget\s*:/);
  });
});

/**
 * The sphere belongs to the shell, not to a workspace.
 *
 * It spent most of its life inside the home workspace, which meant it was not
 * permanent at all: walking to Settings or Spatial left the screen with no
 * Victor on it, and the sphere could only be pressed from one screen. Moving
 * it to the shell fixed that, and this keeps it fixed - a `<Core>` rendered
 * from a workspace would be a second sphere on one screen and none on the
 * rest, which is the exact arrangement that was wrong before.
 *
 * Checked on the import rather than the render, because importing it is the
 * first step either way and it is the thing a future edit would reach for.
 */
describe('the core sphere', () => {
  it('is rendered by the shell, not by any workspace', () => {
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          // The dock is the shell's own component and lives beside Core.
          if (entry.name === 'hero') continue;
          walk(path);
          continue;
        }
        if (!entry.name.endsWith('.tsx') || entry.name.endsWith('.test.tsx')) continue;
        if (entry.name === 'App.tsx') continue;
        /*
          The dock window's root, which is a second *window* and not a
          workspace.

          The rule here is that no screen inside the application may draw
          its own sphere, because then one screen has one and the rest do
          not. `ui/dock/Dock.tsx` is the entire contents of the always-on
          edge window the shell opens at `index.html#dock`; it has no
          workspaces under it to be inconsistent with. The exemption is
          this one path and not the folder, so a second component added
          beside it still has to answer to the rule.
        */
        if (path.endsWith(join('dock', 'Dock.tsx'))) continue;
        const text = readFileSync(path, 'utf8');
        if (/from\s+'[^']*hero\/Core\.js'/.test(text)) offenders.push(entry.name);
      }
    };
    walk(join(ROOT, 'ui'));

    expect(
      offenders,
      'the sphere is docked by the shell (ui/hero/CoreDock.tsx); a workspace rendering its own would be a sphere on one screen and none on the others',
    ).toEqual([]);
  });
});

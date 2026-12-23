/**
 * Letting Victor read a file without letting him read the secrets in it.
 *
 * Your words: "make it so that he can read everything. Not the passwords
 * or anything but at least know they are filled out."
 *
 * Those two halves pull apart, and the second is the interesting one. It
 * would be easy to drop secret lines entirely, but then Victor cannot
 * tell "you have not set your API key" from "I cannot see your API key",
 * and he would say the wrong one with confidence. So the line survives
 * with its NAME and its SHAPE - set or not, and roughly how long - while
 * the value itself never leaves the file.
 *
 * WHAT THIS IS NOT: it is not a guarantee that no secret reaches the
 * model. It recognises the shapes in `secrets.ts`, which is a list, and
 * a list is never complete. A password sitting in prose with no label
 * around it looks exactly like a word. This narrows the exposure from
 * "every byte of every indexed file" to "unlabelled values a pattern did
 * not know"; it does not close it. The honest protection remains not
 * indexing folders full of credentials.
 */

import { isSensitiveKey, secretValuePatterns } from './secrets.js';

/** What replaced a value, and what it said about it. */
export interface Redaction {
  /** The field name, where there was one. */
  name: string | null;
  /** True when something was there, false when the field was empty. */
  filled: boolean;
}

export interface RedactedRead {
  text: string;
  redactions: Redaction[];
}

/**
 * `KEY=value`, `KEY: value`, `"key": "value"`. The value runs to the end
 * of the line, because a secret with a space in it is still a secret.
 */
const ASSIGNMENT = /^(\s*(?:["']?)([A-Za-z_][\w.-]*)(?:["']?)\s*[:=]\s*)(.*)$/;

function describe(value: string): string {
  const trimmed = value.trim().replace(/^["']|["'],?$/g, '');
  if (trimmed === '') return '[not set]';
  return `[set, ${trimmed.length} characters]`;
}

/**
 * Read text with credential values replaced by a note saying whether
 * they are filled in.
 */
export function readRedacted(text: string): RedactedRead {
  const redactions: Redaction[] = [];

  const lines = text.split('\n').map((line) => {
    const match = ASSIGNMENT.exec(line);
    if (match) {
      const [, prefix, name, value] = match;
      if (name !== undefined && isSensitiveKey(name)) {
        const filled = (value ?? '').trim().replace(/^["']|["'],?$/g, '') !== '';
        redactions.push({ name, filled });
        return `${prefix ?? ''}${describe(value ?? '')}`;
      }
    }
    return line;
  });

  // Values that are secrets by their own shape, wherever they sit - an
  // API key pasted into prose has no field name to go by.
  let body = lines.join('\n');
  for (const pattern of secretValuePatterns()) {
    body = body.replace(pattern, (found) => {
      redactions.push({ name: null, filled: true });
      return `[set, ${found.length} characters]`;
    });
  }

  return { text: body, redactions };
}

/**
 * A sentence Victor can say about what he could not see, or null when
 * there was nothing to hide.
 *
 * Said out loud on purpose. Redaction the person cannot see is
 * indistinguishable, from their side, from Victor having missed
 * something.
 */
export function describeRedactions(redactions: readonly Redaction[]): string | null {
  if (redactions.length === 0) return null;

  const named = redactions.filter((entry) => entry.name !== null);
  const filled = redactions.filter((entry) => entry.filled).length;
  const empty = redactions.length - filled;

  const parts: string[] = [];
  if (filled > 0) parts.push(`${filled} filled in`);
  if (empty > 0) parts.push(`${empty} left empty`);

  const names = named
    .slice(0, 3)
    .map((entry) => entry.name)
    .join(', ');

  const which = names === '' ? '' : ` (${names}${named.length > 3 ? ', and more' : ''})`;
  return `${redactions.length} credential${redactions.length === 1 ? '' : 's'} hidden${which}: ${parts.join(', ')}.`;
}

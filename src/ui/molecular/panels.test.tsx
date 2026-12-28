import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

/** A backslash-u in the text of a page is drawn as those six letters. */
describe('what is written on the screen', () => {
  it('has no escape left showing in it', () => {
    const here = new URL('.', import.meta.url);
    for (const name of readdirSync(here).filter((one) => one.endsWith('.tsx'))) {
      for (const [i, line] of readFileSync(new URL(name, here), 'utf8').split('\n').entries()) {
        // In text between tags, where nothing turns it back into a character.
        expect(/>[^<{'"`]*\\u[0-9a-f]{4}/i.test(line), `${name}:${i + 1} ${line.trim()}`).toBe(false);
      }
    }
  });
});

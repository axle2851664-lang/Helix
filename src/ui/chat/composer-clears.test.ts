import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const home = readFileSync(new URL('./HomeWorkspace.tsx', import.meta.url), 'utf8');

/**
 * Sending moved into a shared hook, and the line that emptied the box did not
 * go with it. Every sent message stayed in the box for days, because nothing
 * here looked. There is no DOM in these tests, so this reads the source.
 */
describe('the message box', () => {
  it('is emptied when a message is sent', () => {
    const submit = home.slice(home.indexOf('onSubmit={'), home.indexOf('busy={busy}'));
    expect(submit).toContain("setDraft('')");
    expect(submit).toContain('send(text, ');
  });
});

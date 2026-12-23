import { describe, expect, it } from 'vitest';
import { describeRedactions, readRedacted } from './readRedacted.js';

describe('readRedacted', () => {
  it('leaves ordinary text alone', () => {
    const text = 'Meeting notes\n\nWe agreed to ship on Friday.';
    expect(readRedacted(text)).toEqual({ text, redactions: [] });
  });

  it('hides the value of a password', () => {
    const { text } = readRedacted('PASSWORD=hunter2');
    expect(text).not.toContain('hunter2');
  });

  /*
    The whole point of the exercise. Dropping the line would leave Victor
    unable to tell "you have not set it" from "I cannot see it", and he
    would say one of them wrongly.
  */
  it('keeps the name, so Victor knows WHICH credential it was', () => {
    expect(readRedacted('MISTRAL_API_KEY=abcdef123456').text).toContain('MISTRAL_API_KEY');
  });

  it('says a filled field is filled', () => {
    const { text, redactions } = readRedacted('API_KEY=abcdef');
    expect(text).toContain('[set, 6 characters]');
    expect(redactions).toEqual([{ name: 'API_KEY', filled: true }]);
  });

  it('says an empty field is empty, which is a different fact', () => {
    const { text, redactions } = readRedacted('API_KEY=');
    expect(text).toContain('[not set]');
    expect(redactions).toEqual([{ name: 'API_KEY', filled: false }]);
  });

  it('treats quotes as packaging rather than content', () => {
    const { redactions } = readRedacted('"apiKey": ""');
    expect(redactions).toEqual([{ name: 'apiKey', filled: false }]);
  });

  it('hides a quoted value in JSON', () => {
    const { text } = readRedacted('  "password": "s3cret",');
    expect(text).not.toContain('s3cret');
    expect(text).toContain('"password"');
  });

  it('handles colon as well as equals', () => {
    expect(readRedacted('secret: swordfish').text).not.toContain('swordfish');
  });

  /* A secret with a space in it is still a secret. */
  it('hides the whole value, not just its first word', () => {
    const { text } = readRedacted('PASSWORD=correct horse battery staple');
    expect(text).not.toContain('horse');
    expect(text).not.toContain('staple');
  });

  it('leaves a harmless assignment alone', () => {
    expect(readRedacted('PORT=5173').text).toBe('PORT=5173');
  });

  it('leaves a line that merely mentions a key name alone', () => {
    const text = 'Remember to rotate the api key next week.';
    expect(readRedacted(text).text).toBe(text);
  });

  it('hides several in one file and reports each', () => {
    const { redactions } = readRedacted('USER=sam\nPASSWORD=abc\nTOKEN=\nPORT=80');
    expect(redactions).toEqual([
      { name: 'PASSWORD', filled: true },
      { name: 'TOKEN', filled: false },
    ]);
  });

  /* An API key pasted into prose has no field name to go by. */
  it('hides a credential-shaped value even with no field name', () => {
    const { text, redactions } = readRedacted('I pasted sk-ant-abcdefghijklmnopqrst here.');
    expect(text).not.toContain('sk-ant-abcdefghijklmnopqrst');
    expect(redactions).toEqual([{ name: null, filled: true }]);
  });

  it('keeps the surrounding prose readable', () => {
    const { text } = readRedacted('I pasted sk-ant-abcdefghijklmnopqrst here.');
    expect(text).toMatch(/^I pasted .* here\.$/);
  });

  it('keeps line structure, so a file still reads as a file', () => {
    const { text } = readRedacted('one\nPASSWORD=x\nthree');
    expect(text.split('\n')).toHaveLength(3);
  });

  it('is unbothered by empty input', () => {
    expect(readRedacted('')).toEqual({ text: '', redactions: [] });
  });
});

describe('describeRedactions', () => {
  it('says nothing when nothing was hidden', () => {
    expect(describeRedactions([])).toBeNull();
  });

  /* Silent redaction looks, from the outside, exactly like Victor missing it. */
  it('tells the person something was hidden', () => {
    const line = describeRedactions([{ name: 'API_KEY', filled: true }]);
    expect(line).toContain('1 credential hidden');
    expect(line).toContain('API_KEY');
    expect(line).toContain('1 filled in');
  });

  it('separates filled from empty', () => {
    const line = describeRedactions([
      { name: 'A', filled: true },
      { name: 'B', filled: false },
    ]);
    expect(line).toContain('1 filled in');
    expect(line).toContain('1 left empty');
  });

  it('does not list every name when there are many', () => {
    const line = describeRedactions(
      ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, filled: true })),
    );
    expect(line).toContain('and more');
    expect(line).not.toContain('E');
  });

  it('never prints a value, having never been given one', () => {
    const line = describeRedactions([{ name: 'PASSWORD', filled: true }]);
    expect(line).not.toContain('hunter2');
  });
});

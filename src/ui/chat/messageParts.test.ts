import { describe, expect, it } from 'vitest';
import { messageParts, prosePieces } from './messageParts.js';

describe('messageParts', () => {
  it('leaves a plain reply as one piece of prose', () => {
    expect(messageParts('The supplier is late.')).toEqual([
      { kind: 'prose', text: 'The supplier is late.' },
    ]);
  });

  it('pulls a fenced block out, with its language', () => {
    const parts = messageParts('Try this:\n```ts\nconst x = 1;\n```\nThat should do it.');
    expect(parts).toEqual([
      { kind: 'prose', text: 'Try this:' },
      { kind: 'code', text: 'const x = 1;', language: 'ts' },
      { kind: 'prose', text: 'That should do it.' },
    ]);
  });

  it('handles a fence with no language', () => {
    const parts = messageParts('```\nplain\n```');
    expect(parts).toEqual([{ kind: 'code', text: 'plain', language: null }]);
  });

  it('handles several blocks in one reply', () => {
    const parts = messageParts('a\n```js\none\n```\nb\n```py\ntwo\n```');
    expect(parts.filter((part) => part.kind === 'code')).toHaveLength(2);
    expect(parts.map((part) => part.kind)).toEqual(['prose', 'code', 'prose', 'code']);
  });

  /**
   * What a reply being streamed looks like: the closing fence has not arrived.
   * Shown as prose it would reflow into a paragraph and then jump into a box
   * when the fence landed.
   */
  it('treats an unterminated fence as code to the end', () => {
    const parts = messageParts('Here:\n```ts\nconst half = ');
    expect(parts).toEqual([
      { kind: 'prose', text: 'Here:' },
      { kind: 'code', text: 'const half = ', language: 'ts' },
    ]);
  });

  it('does not mistake prose mentioning backticks for a language', () => {
    const parts = messageParts('Use ``` to open a block');
    expect(parts[parts.length - 1]).toMatchObject({ kind: 'code', language: null });
  });

  it('keeps an empty message renderable', () => {
    expect(messageParts('')).toEqual([{ kind: 'prose', text: '' }]);
  });

  it('does not lose indentation inside a block', () => {
    const parts = messageParts('```py\ndef f():\n    return 1\n```');
    expect((parts[0] as { text: string }).text).toBe('def f():\n    return 1');
  });
});

describe('the marks in a reply', () => {
  const kinds = (text: string) => prosePieces(text).filter((one) => one.kind !== 'text').map((one) => `${one.kind}:${one.text}`);
  it('are drawn and not shown', () => {
    expect(kinds('**Established.** Yes. *Why:* it _is_. https://doi.org/10.1/x_y(2)')).toEqual(['bold:Established.', 'italic:Why:', 'italic:is', 'link:https://doi.org/10.1/x_y(2']);
    expect(prosePieces('- one\n- **two**').map((one) => one.text).join('')).toBe('\u2022 one\n\u2022 two');
  });
  it('are left alone where they are only characters', () => {
    for (const text of ['2 * 3 * 4 = 24', 'my_file_name.txt', 'a ** b', 'C:\\a_b\\c_d', '5*x*y', 'http://plain.example', 'javascript:alert(1)', '<b>no</b>']) expect(kinds(text), text).toEqual([]);
  });
  it('loses nothing', () => { const text = 'Before **b** and *i* then https://a.example/q?x=1. After'; expect(prosePieces(text).map((one) => one.text).join('')).toBe('Before b and i then https://a.example/q?x=1. After'); });
});

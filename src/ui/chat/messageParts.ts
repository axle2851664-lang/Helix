/**
 * Splitting a reply into prose and code.
 *
 * WHY THIS IS PURE AND SEPARATE. A reply is a string, and finding the code in
 * it is the part that can be subtly wrong - an unclosed fence, a fence inside
 * prose, a reply that is nothing but code. Keeping it out of the component
 * means those cases can be tested without rendering anything.
 *
 * DELIBERATELY NOT A MARKDOWN RENDERER. Victor has no markdown dependency and
 * adding one to put code in a box would be a large dependency for a small
 * feature, against a brief that asks for none. This understands triple-backtick
 * fences and nothing else: no bold, no links, no headings. Prose is rendered as
 * text, which means a stray asterisk shows as an asterisk - correct, if plain.
 */

export type MessagePart =
  | { kind: 'prose'; text: string }
  | { kind: 'code'; text: string; language: string | null };

const FENCE = /```([A-Za-z0-9+#._-]*)\n?([\s\S]*?)```/g;

/**
 * The parts of a message, in order.
 *
 * An unterminated fence is treated as code to the end of the message, because
 * that is what a reply being streamed looks like: the closing fence has not
 * arrived yet, and showing the half-written block as prose would make it
 * reflow into a paragraph and then jump back into a box when it closed.
 */
export function messageParts(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let cursor = 0;

  FENCE.lastIndex = 0;
  for (let match = FENCE.exec(text); match !== null; match = FENCE.exec(text)) {
    if (match.index > cursor) {
      const prose = text.slice(cursor, match.index);
      if (prose.trim() !== '') parts.push({ kind: 'prose', text: prose.replace(/\n+$/, '') });
    }
    parts.push({
      kind: 'code',
      text: (match[2] ?? '').replace(/\n$/, ''),
      language: match[1] !== undefined && match[1] !== '' ? match[1] : null,
    });
    cursor = match.index + match[0].length;
  }

  const tail = text.slice(cursor);
  const unterminated = tail.indexOf('```');
  if (unterminated !== -1) {
    const before = tail.slice(0, unterminated);
    if (before.trim() !== '') parts.push({ kind: 'prose', text: before.replace(/\n+$/, '') });

    const rest = tail.slice(unterminated + 3);
    const newline = rest.indexOf('\n');
    const language = newline === -1 ? rest.trim() : rest.slice(0, newline).trim();
    const body = newline === -1 ? '' : rest.slice(newline + 1);
    parts.push({
      kind: 'code',
      text: body,
      language: /^[A-Za-z0-9+#._-]+$/.test(language) ? language : null,
    });
  } else if (tail.trim() !== '') {
    parts.push({ kind: 'prose', text: tail.replace(/^\n+/, '') });
  }

  // A message with nothing in it is still a message: returning no parts would
  // render an empty bubble with no indication anything was there.
  return parts.length > 0 ? parts : [{ kind: 'prose', text }];
}

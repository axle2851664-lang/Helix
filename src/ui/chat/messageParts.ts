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
 * fences here, and `prosePieces` below understands the four marks that Victor's
 * own answers use: bold, italics, bullets and a web address. Anything else, a
 * stray asterisk included, is shown as it was written, and nothing is ever HTML.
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

export type ProsePiece = { kind: 'text' | 'bold' | 'italic' | 'link'; text: string };

/*
  Marks count only against a word on their inside, so "2 * 3 * 4" and a
  file_name_like_this are left alone. An address is shown as itself and never
  behind other words, since a reply may have been written from a stranger's page.
*/
const MARKS = /\*\*(?=\S)([^\n]+?)(?<=\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\w*])|(?<!\w)_(?=[^\s_])([^\n]+?)(?<=[^\s_])_(?!\w)|(https:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]*_])/g;

export function prosePieces(prose: string): ProsePiece[] {
  const text = prose.replace(/^(\s*)[-*] (?=\S)/gm, '$1\u2022 ');
  const pieces: ProsePiece[] = [];
  let cursor = 0;
  for (const match of text.matchAll(MARKS)) {
    if (match.index > cursor) pieces.push({ kind: 'text', text: text.slice(cursor, match.index) });
    const [whole, bold, star, line, link] = match;
    pieces.push(bold !== undefined ? { kind: 'bold', text: bold } : link !== undefined ? { kind: 'link', text: link } : { kind: 'italic', text: star ?? line ?? '' });
    cursor = match.index + whole.length;
  }
  if (cursor < text.length) pieces.push({ kind: 'text', text: text.slice(cursor) });
  return pieces;
}

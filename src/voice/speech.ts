import type { ToolCard } from '../tools/cards.js';

/** Long enough to answer, short enough to listen to. */
const MOST = 600;

/**
 * A reply as it should be heard.
 *
 * What reads well is often unbearable aloud: a web address letter by letter,
 * "open bracket one close bracket", a hundred lines of code. Nothing is
 * changed on the screen. This is only what goes to the voice.
 */
export function forSpeech(text: string, most = MOST): string {
  const plain = text
    .replace(/```[\s\S]*?(?:```|$)/g, ' The code is on the screen. ')
    .replace(/!?\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    // Numbered sources, one or several.
    .replace(/\s*\[\d+(?:\s*[,-]\s*\d+)*\]/g, '')
    .replace(/\bhttps?:\/\/(?:www\.)?([^\s/)>\]]+)[^\s)>\]]*/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, '')
    .replace(/\s*\|\s*/g, ', ')
    // A line is a breath. Without a stop at the end of it they run together.
    .replace(/([^\s.!?:;,])[ \t]*\n+/g, '$1. ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= most) return plain;

  const cut = plain.slice(0, most);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return `${end > most / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}.`} The rest is written down.`;
}

const POINTS = /\b(?:on (?:the )?screen|the card)\b/i;

/**
 * A reply that only points at the screen, with the top of what is there.
 *
 * On a call the screen may be put away, and "the list is on screen" is then
 * no answer at all.
 */
export function withTopOf(text: string, card: ToolCard | undefined): string {
  if (card === undefined || !POINTS.test(text)) return text;
  const items = card.sections.flatMap((section) => section.items).slice(0, 3);
  if (items.length === 0) return text;
  return `${text.replace(/([^.!?])$/, '$1.')} First: ${items.map((item) => item.label.replace(/[.\s]+$/, '')).join('. ')}.`;
}

import type { Experiment } from './Experiments.js';

const day = (at: number) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** What is said of something on the screen, without what only makes sense there. */
export const offTheScreen = (text: string): string => text
  .replace(/(^|[.!?)*_]\s+|\n)(?:It is under \*\*[^.]*\.|(?:Press|Ask|Say|Tell me|Add weights|Watch)\b[^.\n]*(?:\.(?=\s|$)|$))/gm, '$1')
  .replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/** One experiment as a document that says everything without Victor beside it. */
export function paperOf(one: Experiment, kind: string, said: readonly string[], named?: string): string {
  const called = named?.trim() || (one.name ?? one.title);
  return `${[
    `# ${called}`,
    [`- **Kind:** ${kind}`, ...(called === one.title ? [] : [`- **Of:** ${one.title}`]), `- **Done:** ${day(one.made)}`, ...(one.seen - one.made < 60_000 ? [] : [`- **Last worked on:** ${day(one.seen)}`])].join('\n'),
    ...(one.result === null ? [] : [`**Result:** ${one.result}`]),
    ...(one.notes === undefined || one.notes.trim() === '' ? [] : [`## My notes\n\n${one.notes.trim()}`]),
    ...said.map(offTheScreen).filter((it) => !/^## [^\n]*$/.test(it)),
    '---\n\nWorked out by Victor on a computer. It is a prediction and not a measurement.',
  ].join('\n\n')}\n`;
}

/**
 * Words made ready to be said by a voice on this computer.
 *
 * ElevenLabs reads "3:05", "$4.50" and "Dr. Hale" as a person would. This one
 * is given sounds and not words, so that part is done here. The rules for
 * numbers, money and the sounds themselves follow kokoro-js (Apache-2.0), the
 * voice's own library.
 */

const year = (digits: string): string => {
  const value = Number(digits.slice(0, 4));
  if (value < 1100 || value % 1000 < 10) return digits;
  const [left, right] = [digits.slice(0, 2), Number(digits.slice(2, 4))];
  const s = digits.endsWith('s') ? 's' : '';
  if (right === 0) return value % 1000 >= 100 ? `${left} hundred${s}` : digits;
  return right < 10 ? `${left} oh ${right}${s}` : `${left} ${right}${s}`;
};

const MONEY: Readonly<Record<string, readonly [string, string, string]>> = {
  $: ['dollar', 'cent', 'cents'], '\u00a3': ['pound', 'penny', 'pence'], '\u20ac': ['euro', 'cent', 'cents'],
};

function money(sign: string, amount: string, of = ''): string {
  const [whole = '0', part = ''] = amount.replace(/,/g, '').split('.');
  const [unit, one, many] = MONEY[sign] ?? ['', '', ''];
  if (of !== '') return `${whole}${part === '' ? '' : ` point ${part.split('').join(' ')}`}${of} ${unit}s`;
  const main = `${whole} ${unit}${whole === '1' ? '' : 's'}`;
  const small = Number(part.padEnd(2, '0').slice(0, 2));
  return small === 0 ? main : `${main} and ${small} ${small === 1 ? one : many}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const clock = (hour: string, minute: string): string =>
  minute === '00' ? `${hour} o'clock` : minute.startsWith('0') ? `${hour} oh ${minute.slice(1)}` : `${hour} ${minute}`;

/** The same thing in words that can be read straight off. */
export function asSaid(text: string): string {
  return text
    // Written for the eye: links, emphasis, headings, bullets.
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_#>|~]+/g, ' ')
    .replace(/^\s*(?:[-\u2022]|\d+\.)\s+/gm, '')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/\bDr\.?(?= [A-Z])/g, 'Doctor').replace(/\bMr\.?(?= [A-Z])/g, 'Mister').replace(/\bMrs\.?(?= [A-Z])/g, 'Missus').replace(/\bMs\.?(?= [A-Z])/g, 'Miz')
    .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?(?= \d)/g, (_, short: string) => MONTHS.find((month) => month.startsWith(short.slice(0, 3))) ?? short)
    .replace(/\bSt\.(?= [A-Z])/g, 'Saint').replace(/\bNo\.(?= \d)/g, 'number')
    .replace(/\betc\.?/gi, 'et cetera').replace(/\be\.g\.,?/gi, 'for example').replace(/\bi\.e\.,?/gi, 'that is').replace(/\bvs\.?(?=\s)/gi, 'versus')
    .replace(/([$\u00a3\u20ac])(\d[\d,]*(?:\.\d+)?)( (?:hundred|thousand|million|billion|trillion))?/g, (_, sign: string, amount: string, of?: string) => money(sign, amount, of))
    .replace(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*([ap])\.?m\b\.?/gi, (_, hour: string, minute: string, half: string) => `${minute === '00' ? Number(hour) : clock(String(Number(hour)), minute)} ${half.toUpperCase()} M`)
    .replace(/\b(\d{1,2})\s?([ap])\.?m\b\.?/gi, (_, hour: string, half: string) => `${hour} ${half.toUpperCase()} M`)
    .replace(/\b(1[0-2]|[1-9]):([0-5]\d)\b(?!:)/g, (_, hour: string, minute: string) => clock(hour, minute))
    .replace(/(\d)%/g, '$1 percent').replace(/(\d)\s?\u00b0\s?C\b/g, '$1 degrees Celsius').replace(/(\d)\s?\u00b0\s?F\b/g, '$1 degrees Fahrenheit').replace(/(\d)\s?\u00b0/g, '$1 degrees')
    .replace(/\b(\d+)\.(\d+)\b/g, (_, whole: string, part: string) => `${whole} point ${part.split('').join(' ')}`)
    .replace(/(\d)\s?-\s?(?=\d)/g, '$1 to ')
    .replace(/(?<![\d,.])(?:1[1-9]|20)\d\ds?\b(?![,.]\d)/g, year)
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/&/g, ' and ').replace(/\s\+\s/g, ' plus ').replace(/\s=\s/g, ' equals ').replace(/@/g, ' at ')
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n+ ?/g, '\n').replace(/ ([,.;:!?])/g, '$1')
    .trim();
}

/** Longest piece said in one go. */
const MOST = 170;
/**
 * The first is short, because nothing is heard until all of it is ready. The
 * next is made while this one is being said.
 */
const FIRST = 52;
const LEAST = 18;
/** Where a person would draw breath, in a sentence with no comma in it. */
const BREATH = /\s(?=(?:and|but|because|where|which|who|when|while|if|until|before|after|unless|although)\s)/g;

/** One at a time, in order, each a breath or less. */
export interface Piece {
  readonly text: string;
  /** Whether it ends a sentence, or only part of one. */
  readonly ends: boolean;
}

export function inPieces(text: string): readonly Piece[] {
  const sentences = text
    .split('\n')
    .flatMap((line) => line.match(/(?:[^.!?]|[.!?](?!["')\]]*(?:\s|$)))+(?:[.!?]+["')\]]*)?/g) ?? [])
    .map((one) => one.trim())
    .filter((one) => /[\p{L}\p{N}]/u.test(one));
  const pieces: Piece[] = [];
  for (const sentence of sentences) {
    let left = sentence;
    for (;;) {
      const room = pieces.length === 0 ? FIRST : MOST;
      if (left.length <= room) break;
      // At a comma where there is one, and between words where there is not.
      const within = left.slice(0, room);
      const comma = Math.max(within.lastIndexOf(', '), within.lastIndexOf('; '), within.lastIndexOf(': '));
      if (room === FIRST && comma < LEAST) {
        const breath = [...within.matchAll(BREATH)].map((match) => match.index).find((index) => index >= LEAST);
        if (breath !== undefined) {
          // A comma, so that it is said as something with more to come.
          pieces.push({ text: `${left.slice(0, breath).trim()},`, ends: false });
          left = left.slice(breath).trim();
          continue;
        }
      }
      const at = comma >= LEAST ? comma + 1 : room === FIRST ? -1 : within.lastIndexOf(' ');
      if (at <= 0) {
        // Not worth breaking the first one mid-breath to have it sooner.
        if (room === FIRST && left.length <= MOST) break;
        const space = left.slice(0, MOST).lastIndexOf(' ');
        const cut = space > 0 ? space : MOST;
        pieces.push({ text: left.slice(0, cut).trim(), ends: false });
        left = left.slice(cut).trim();
        continue;
      }
      pieces.push({ text: left.slice(0, at).trim(), ends: false });
      left = left.slice(at).trim();
    }
    pieces.push({ text: left, ends: true });
  }
  return pieces;
}

const MARKS = /(\s*[;:,.!?"()]+\s*)/;

/** Sounds, with the marks that tell it where to pause left where they were. */
export async function inSounds(text: string, sound: (words: string) => Promise<readonly string[]>): Promise<string> {
  const parts = await Promise.all(text.split(MARKS).map(async (part, i) => (i % 2 === 1 ? part : part.trim() === '' ? part : (await sound(part)).join(' '))));
  return parts
    .join('')
    .replace(/\u02b2/g, 'j').replace(/r/g, '\u0279').replace(/x/g, 'k').replace(/\u026c/g, 'l')
    .replace(/ z(?=[;:,.!?" ]|$)/g, 'z')
    .trim();
}

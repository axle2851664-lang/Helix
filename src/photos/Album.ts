import { messageFrom } from '../ai/transport.js';
import type { Logger } from '../core/Logger.js';
import type { CatalogueFile } from '../platform/PlatformAdapter.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';
import type { VisionDesk } from '../vision/VisionDesk.js';
import { nearest } from './near.js';
import { factsOf, readBlob, type Facts, type ReadAt, type Taken } from './taken.js';

/** What was made of a picture by looking at it. */
export interface Understood { readonly says: string; readonly tags: readonly string[]; /** Words that are in it. */ readonly words: string; /** A day that is printed or written in it. */ readonly printed: string | null; /** About when it looks to be from, where nothing else says. */ readonly era: string | null; readonly by: string; readonly at: number }
export interface Photo extends Facts { readonly path: string; readonly name: string; readonly size: number; readonly modified: number; readonly seen?: Understood; /** Given by hand, and only here until Victor is closed. */ readonly given?: true }
/** The parts of the computer that are needed for it. All of them only look. */
export interface Eyes {
  readonly heads: (paths: readonly string[], each: number) => Promise<readonly Uint8Array[]>;
  readonly part: (path: string, from: number, many: number) => Promise<Uint8Array>;
  /** A small copy, as JPEG, made by Windows. */
  readonly small: (path: string, size: number) => Promise<Blob>;
}
export interface AlbumState {
  readonly photos: readonly Photo[];
  readonly scanning: { readonly done: number; readonly of: number } | null;
  readonly looking: { readonly done: number; readonly of: number; readonly name: string } | null;
  readonly scannedAt: number | null;
  readonly trouble: string | null;
}
const SPACE = 'photos';
const SEEN = 'photos-seen';
const EACH = 96 * 1024;
const AT_ONCE = 32;
/** Smaller than this it is an icon or a button, and nobody's picture. */
const LEAST_BYTES = 12 * 1024;
export const PICTURES = /^(?:jpe?g|jfif|png|webp|hei[cf]|avif|tiff?|dng|cr2|nef|arw|orf|rw2)$/;
/** Large enough to read a sign by, and no larger. */
const TO_BE_SEEN = 1_536;

const ASK = [
  'Look at this picture and say what is in it, for somebody who wants to find it again later. Answer with JSON and nothing else:',
  '{"says": "one or two plain sentences: what and who is in it (describe people, do not name them), what is happening, and where it seems to be", "tags": ["six to twelve single words or short phrases to find it by: things, animals, place, event, season, colours"], "words": "any writing in it, exactly as it is, or an empty string", "printed": "a date printed, stamped or written IN the picture as YYYY-MM-DD, YYYY-MM or YYYY, or null", "era": "only if it looks like an old photograph: about when, such as \\"1970s\\", judged by clothes, cars, film and print, or null"}',
  'Say only what can be seen. Leave out what you are not sure of, or say "looks like". A date is only given if it is really written in the picture.',
].join('\n');

/** Out of whatever it was wrapped in. */
export function readUnderstood(text: string, by: string, now: number): Understood | null {
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  let it: Record<string, unknown> | null = null;
  try { it = from >= 0 && to > from ? (JSON.parse(text.slice(from, to + 1)) as Record<string, unknown>) : null; } catch { it = null; }
  const plain = text.replace(/```(?:json)?/g, '').trim();
  if (it === null) return plain === '' || from >= 0 ? null : { says: plain.slice(0, 600), tags: [], words: '', printed: null, era: null, by, at: now };
  const word = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
  const says = word(it.says, 600);
  const printed = word(it.printed, 12);
  const era = word(it.era, 60);
  return says === '' ? null : { says, tags: Array.isArray(it.tags) ? [...new Set(it.tags.map((one) => word(one, 40).toLowerCase()).filter((one) => one !== ''))].slice(0, 16) : [], words: word(it.words, 1_500), printed: /^(?:1[89]|20)\d{2}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(printed) ? printed : null, era: era === '' || /^(?:null|none|unknown)$/i.test(era) ? null : era, by, at: now };
}
/** When it was taken, by all that is known of it by now. */
export function whenOf({ taken, seen }: Pick<Photo, 'taken' | 'seen'>): Taken | null {
  if (seen?.printed != null && (taken === null || taken.sure !== 'sure')) return { at: seen.printed, from: 'words', sure: 'likely', says: 'It is printed in the picture.' };
  return taken;
}
const byTime = (a: Photo, b: Photo) => (whenOf(b)?.at ?? '').localeCompare(whenOf(a)?.at ?? '') || b.modified - a.modified;

/**
 * Every picture in the folders that were given, when each was taken, and what is in
 * those that have been looked at.
 *
 * Scanning reads the first few lines of each file and sends nothing anywhere. Being
 * looked at is another thing: that is done by a model, only for those that are asked
 * for, and only once it has been agreed to.
 */
export class Album {
  #state: AlbumState = { photos: [], scanning: null, looking: null, scannedAt: null, trouble: null };
  readonly #heard = new Set<() => void>();
  readonly #eyes: Eyes | null;
  readonly #files: () => Promise<readonly CatalogueFile[]>;
  readonly #store: KeyValueStore;
  readonly #vision: () => VisionDesk;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #given = new Map<string, Blob>();
  readonly #small = new Map<string, Promise<Blob>>();
  #stop = false;
  #scan: Promise<number> | null = null;
  readonly ready: Promise<void>;
  constructor(options: { readonly eyes: Eyes | null; readonly files: () => Promise<readonly CatalogueFile[]>; readonly store: KeyValueStore; readonly vision: () => VisionDesk; readonly logger: Logger; readonly now?: () => number }) {
    this.#eyes = options.eyes;
    this.#files = options.files;
    this.#store = options.store;
    this.#vision = options.vision;
    this.#logger = options.logger;
    this.#now = options.now ?? Date.now;
    const store = options.store;
    this.ready = (async () => {
      const had = await store.get<{ photos: readonly Photo[]; at: number }>(SPACE, 'index').catch(() => undefined);
      const seen = new Map(await store.entries<Understood>(SEEN).catch(() => []));
      if (had !== undefined && Array.isArray(had.photos)) this.#set({ photos: had.photos.map((one) => this.#with(one, seen.get(one.path))), scannedAt: had.at });
    })();
  }
  get state(): AlbumState { return this.#state; }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #set(next: Partial<AlbumState>): void { this.#state = { ...this.#state, ...next }; for (const hear of this.#heard) hear(); }
  #with(one: Photo, seen: Understood | undefined): Photo { return seen === undefined ? one : { ...one, seen }; }
  /** Whether the computer's own folders can be looked through at all. */
  get canScan(): boolean { return this.#eyes !== null; }

  /** All of them, and how many there are. Those that have not changed since last time are not read again. */
  scan(): Promise<number> { return (this.#scan ??= this.#scanned().finally(() => { this.#scan = null; this.#set({ scanning: null }); })); }
  async #scanned(): Promise<number> {
    const eyes = this.#eyes;
    if (eyes === null) { this.#set({ trouble: 'Folders can only be looked through in the desktop app. Pictures can still be added by hand.' }); return 0; }
    await this.ready;
    this.#stop = false;
    this.#set({ scanning: { done: 0, of: 0 }, trouble: null });
    try {
      const files = (await this.#files()).filter((one) => PICTURES.test(one.extension) && one.sizeBytes >= LEAST_BYTES);
      const had = new Map(this.#state.photos.map((one) => [one.path, one]));
      const same = (one: CatalogueFile) => { const old = had.get(one.path); return old !== undefined && old.size === one.sizeBytes && old.modified === one.modifiedMs; };
      const fresh = files.filter((one) => !same(one));
      const found = new Map(files.filter(same).map((one) => [one.path, had.get(one.path)!]));
      const seen = new Map(await this.#store.entries<Understood>(SEEN).catch(() => []));
      this.#set({ scanning: { done: 0, of: fresh.length } });
      for (let i = 0; i < fresh.length && !this.#stop; i += AT_ONCE) {
        const some = fresh.slice(i, i + AT_ONCE);
        const heads = await eyes.heads(some.map((one) => one.path), EACH).catch(() => []);
        const read = await Promise.all(some.map(async (one, k) => {
          const head = heads[k] ?? new Uint8Array(0);
          // Most of what is wanted is in the first part. Only what is not is asked for again.
          const at: ReadAt = async (from, many) => (from + many <= head.length || head.length < EACH ? head.subarray(from, from + many) : from === 0 && many <= EACH ? head : eyes.part(one.path, from, many));
          return { path: one.path, name: one.fileName, size: one.sizeBytes, modified: one.modifiedMs, ...(await factsOf(at, one.fileName, { path: one.path, modified: one.modifiedMs || null, now: this.#now() })) } satisfies Photo;
        }));
        // One that was changed is another picture now, and what was said of it may no longer be so.
        for (const one of read) { const old = had.get(one.path); found.set(one.path, this.#with(one, old === undefined ? seen.get(one.path) : undefined)); }
        this.#set({ scanning: { done: Math.min(fresh.length, i + some.length), of: fresh.length }, ...(i % (AT_ONCE * 8) === 0 ? { photos: [...found.values(), ...this.#hand()].sort(byTime) } : {}) });
      }
      const photos = [...found.values()];
      this.#set({ photos: [...photos, ...this.#hand()].sort(byTime), scannedAt: this.#now() });
      await this.#keep();
      return photos.length;
    } catch (error) {
      this.#logger.warn('Pictures were not scanned.', { reason: String(error) });
      this.#set({ trouble: `I could not look through your folders: ${messageFrom(error)}` });
      return 0;
    }
  }
  #hand(): readonly Photo[] { return this.#state.photos.filter((one) => one.given === true); }
  async #keep(): Promise<void> { await this.#store.set(SPACE, 'index', { at: this.#state.scannedAt ?? this.#now(), photos: this.#state.photos.filter((one) => one.given !== true).map(({ seen: _, ...one }) => one) }).catch((error: unknown) => this.#set({ trouble: `What I found could not be saved: ${messageFrom(error)}` })); }
  stop(): void { this.#stop = true; }

  /** Given by hand. What they are is known at once, and they go nowhere. */
  async add(files: readonly File[]): Promise<readonly Photo[]> {
    const made: Photo[] = [];
    for (const file of files) {
      const path = `given:${file.name}:${file.size}:${file.lastModified}`;
      this.#given.set(path, file);
      made.push({ path, name: file.name, size: file.size, modified: file.lastModified, given: true, ...(await factsOf(readBlob(file), file.name, { modified: file.lastModified || null, now: this.#now() })) });
    }
    const paths = new Set(made.map((one) => one.path));
    this.#set({ photos: [...made, ...this.#state.photos.filter((one) => !paths.has(one.path))].sort(byTime), trouble: null });
    return made;
  }
  /** To be seen on the screen. Kept while Victor is open, and a few hundred at most. */
  small(photo: Photo, size = 320): Promise<Blob> {
    const given = this.#given.get(photo.path);
    if (given !== undefined) return Promise.resolve(given);
    const key = `${photo.path} ${size}`;
    let it = this.#small.get(key);
    if (it === undefined) {
      const eyes = this.#eyes;
      it = eyes === null ? Promise.reject(new Error('It cannot be shown here.')) : eyes.small(photo.path, size).catch(async (error: unknown) => {
        // Windows could not, and the window itself may be able to.
        const type = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' } as Record<string, string>)[photo.name.split('.').pop()?.toLowerCase() ?? ''];
        if (type === undefined) throw error;
        return new Blob([(await eyes.part(photo.path, 0, photo.size)) as Uint8Array<ArrayBuffer>], { type });
      });
      this.#small.set(key, it);
      it.catch(() => this.#small.delete(key));
      for (const old of [...this.#small.keys()].slice(0, Math.max(0, this.#small.size - 400))) this.#small.delete(old);
    }
    return it;
  }
  /**
   * Looked at, one after another, and what is in them written down. Whether they may be
   * sent is asked before this, for all of them at once. The reason, when none could be.
   */
  async understand(photos: readonly Photo[]): Promise<{ readonly done: number; readonly why: string | null }> {
    if (this.#state.looking !== null) return { done: 0, why: 'I am looking at some already.' };
    this.#stop = false;
    let done = 0;
    let missed = 0;
    let why: string | null = null;
    try {
      for (const [i, one] of photos.entries()) {
        if (this.#stop) { why = 'Stopped.'; break; }
        this.#set({ looking: { done: i, of: photos.length, name: one.name }, trouble: null });
        try {
          const vision = this.#vision();
          const picture = await vision.add(await this.small(one, TO_BE_SEEN), one.name);
          const { text, by } = await vision.ask(picture.id, ASK, { agreed: true }).finally(() => vision.drop(picture.id));
          const seen = readUnderstood(text, by.name, this.#now());
          if (seen === null) throw new Error(`${by.name} gave no answer that I could read.`);
          if (one.given !== true) await this.#store.set(SEEN, one.path, seen);
          this.#set({ photos: this.#state.photos.map((each) => (each.path === one.path ? { ...each, seen } : each)) });
          done += 1;
          missed = 0;
        } catch (error) {
          why = `${one.name}: ${messageFrom(error)}`;
          missed += 1;
          // Three in a row is not the pictures.
          if (missed >= 3 || (done === 0 && /not set up|no model|key/i.test(why))) break;
        }
      }
    } finally { this.#set({ looking: null, photos: [...this.#state.photos].sort(byTime), ...(why === null || why === 'Stopped.' ? {} : { trouble: `${done === 0 ? 'I could not look at them.' : `I looked at ${done} of ${photos.length}.`} ${why}` }) }); }
    return { done, why };
  }
  /** Those that were meant, the latest first. */
  find(asked: string, now = new Date(this.#now())): { readonly photos: readonly Photo[]; readonly when: Span | null; readonly words: readonly string[]; /** Of those at that time, how many nobody has looked at. */ readonly unseen: number } {
    const { span, rest } = spanIn(asked, now);
    const words = rest.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((one) => one.length > 1 && !SMALL.has(one)).map(stem);
    const then = this.#state.photos.filter((one) => { if (span === null) return true; const at = whenOf(one)?.at; return at !== undefined && at.slice(0, 10) >= span.from && (at.length >= 10 ? at.slice(0, 10) <= span.to : at <= span.to.slice(0, at.length) && at >= span.from.slice(0, at.length)); });
    const about = (one: Photo) => ` ${[one.seen?.says, one.seen?.tags.join(' '), one.seen?.words, one.name.replace(/\.[^.]+$/, ''), one.given === true ? '' : one.path.split(/[\\/]/).slice(-3, -1).join(' '), one.camera, one.place === null ? '' : nearest(one.place)?.name].join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u).map(stem).join(' ')} `;
    return { photos: words.length === 0 ? then : then.filter((one) => { const all = about(one); return words.every((word) => all.includes(` ${word} `) || (word.length > 4 && all.includes(` ${word}`))); }), when: span, words, unseen: then.filter((one) => one.seen === undefined).length };
  }
}
const SMALL = new Set('the a an my me i of in on at to from with and or for by is are was were be it its this that these those all any some show find get see look open give bring list photo photos picture pictures image images pic pics taken took take shot snapped where when which what have has do does did you your please can could every only during around about scan understand newest latest oldest first last'.split(' '));
const stem = (word: string) => (word.length > 4 && word.endsWith('ies') ? `${word.slice(0, -3)}y` : word.length > 4 && /(?:ches|shes|sses|xes)$/.test(word) ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);

export interface Span { readonly from: string; readonly to: string; readonly says: string }
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const two = (n: number) => String(n).padStart(2, '0');
const day = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
const up = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** The time that is named in it, and what is left without. */
export function spanIn(text: string, now: Date): { readonly span: Span | null; readonly rest: string } {
  const said = ` ${text.toLowerCase()} `;
  const make = (found: RegExpExecArray, from: string, to: string, says: string) => ({ span: { from, to, says }, rest: `${said.slice(0, found.index)} ${said.slice(found.index + found[0].length)}`.trim() });
  const month = (y: number, m: number) => [`${y}-${two(m)}-01`, `${y}-${two(m)}-${two(new Date(y, m, 0).getDate())}`] as const;
  const year = now.getFullYear();
  const M = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)';
  const which = (word: string) => MONTHS.findIndex((one) => one.startsWith(word.slice(0, 3))) + 1;
  /** One without a year is the last that there was. */
  const last = (m: number) => (m <= now.getMonth() + 1 ? year : year - 1);
  let it = /\b(?:on |from )?(\d{4})-(\d{2})-(\d{2})\b/.exec(said);
  if (it !== null) { const at = `${it[1]}-${it[2]}-${it[3]}`; return make(it, at, at, at); }
  it = new RegExp(`\\b(?:on |from )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${M}(?:,? (\\d{4}))?\\b`).exec(said);
  if (it !== null) { const m = which(it[2]!); const y = Number(it[3] ?? last(m)); const at = `${y}-${two(m)}-${two(Number(it[1]))}`; return make(it, at, at, `${Number(it[1])} ${up(MONTHS[m - 1]!)} ${y}`); }
  it = new RegExp(`\\b(?:on |from )?${M} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))\\b`).exec(said);
  if (it !== null) { const m = which(it[1]!); const at = `${it[3]}-${two(m)}-${two(Number(it[2]))}`; return make(it, at, at, `${Number(it[2])} ${up(MONTHS[m - 1]!)} ${it[3]}`); }
  it = /\b(?:christmas|xmas)(?: (?:of |in )?(\d{4}))?\b/.exec(said);
  if (it !== null) { const y = Number(it[1] ?? (now.getMonth() === 11 && now.getDate() > 24 ? year : year - 1)); return make(it, `${y}-12-20`, `${y}-12-31`, `Christmas ${y}`); }
  it = /\b(?:in |from |during |last |this )*(spring|summer|autumn|fall|winter)(?: (?:of |in )?(\d{4}))?\b/.exec(said);
  if (it !== null && (it[2] !== undefined || /last|this/.test(it[0]))) { const s = { spring: 3, summer: 6, autumn: 9, fall: 9, winter: 12 }[it[1]!]!; const y = Number(it[2] ?? (/this/.test(it[0]) ? year : now.getMonth() + 1 > s + 2 ? year : year - 1)); return make(it, `${y}-${two(s)}-01`, s === 12 ? month(y + 1, 2)[1] : month(y, s + 2)[1], `${it[1]} ${y}`); }
  it = new RegExp(`\\b(?:in |from |during |last |this )*${M}(?: (?:of |in )?(\\d{4}))\\b`).exec(said) ?? new RegExp(`\\b(?:in|from|during|last|this|since) ${M}\\b`).exec(said);
  if (it !== null) { const m = which(it[1]!); const y = Number(it[2] ?? last(m)); return make(it, ...month(y, m), `${up(MONTHS[m - 1]!)} ${y}`); }
  it = /\b(?:between |from )(\d{4}) (?:and|to|until) (\d{4})\b/.exec(said);
  if (it !== null) return make(it, `${it[1]}-01-01`, `${it[2]}-12-31`, `${it[1]} to ${it[2]}`);
  it = /\b(?:in |from |during |of )*((?:19|20)\d{2})s\b/.exec(said);
  if (it !== null) { const y = Math.floor(Number(it[1]) / 10) * 10; return make(it, `${y}-01-01`, `${y + 9}-12-31`, `the ${y}s`); }
  it = /\b(before|after|since) ((?:19|20)\d{2})\b/.exec(said);
  if (it !== null) return it[1] === 'before' ? make(it, '0000', `${Number(it[2]) - 1}-12-31`, `before ${it[2]}`) : make(it, `${Number(it[2]) + (it[1] === 'after' ? 1 : 0)}-01-01`, '9999', `${it[1]} ${it[2]}`);
  it = /\b(?:in |from |during |of )*((?:19|20)\d{2})\b/.exec(said);
  if (it !== null) return make(it, `${it[1]}-01-01`, `${it[1]}-12-31`, it[1]!);
  const back = (days: number) => day(new Date(year, now.getMonth(), now.getDate() - days));
  it = /\b(?:from |on |in )?(today|yesterday|this week|last week|this month|last month|this year|last year|(?:the )?(?:last|past) (\d{1,3}) (days?|weeks?|months?|years?))\b/.exec(said);
  if (it !== null) {
    const word = it[1]!;
    const many = Number(it[2] ?? 0) * (/^d/.test(it[3] ?? '') ? 1 : /^w/.test(it[3] ?? '') ? 7 : /^m/.test(it[3] ?? '') ? 30.5 : 365.25);
    const [from, to] = word === 'today' ? [back(0), back(0)] : word === 'yesterday' ? [back(1), back(1)] : word === 'this week' ? [back((now.getDay() + 6) % 7), back(0)] : word === 'last week' ? [back(7 + ((now.getDay() + 6) % 7)), back(1 + ((now.getDay() + 6) % 7))]
      : word === 'this month' ? [`${year}-${two(now.getMonth() + 1)}-01`, back(0)] : word === 'last month' ? month(now.getMonth() === 0 ? year - 1 : year, now.getMonth() === 0 ? 12 : now.getMonth()) : word === 'this year' ? [`${year}-01-01`, back(0)] : word === 'last year' ? [`${year - 1}-01-01`, `${year - 1}-12-31`] : [back(Math.round(many)), back(0)];
    return make(it, from, to, word);
  }
  return { span: null, rest: text };
}

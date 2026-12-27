import { readUrl, siteName } from '../desktop/route.js';

/**
 * What is at hand in a conversation: what he found, what he opened, and where.
 *
 * "Open the second one", "close it" and "search for that in Chrome" are whole
 * orders to anybody who was there. Read alone they were not: he typed "the
 * second one" into Google. This is what was there.
 *
 * Kept in memory for as long as Victor runs, and holding only what he did
 * himself when asked. Nothing is read off the screen for it.
 */
export interface Page {
  readonly url: string;
  readonly title: string;
}

/** The last thing that was opened or brought up. */
export type Opened =
  | { readonly kind: 'app'; readonly name: string }
  /** `tab` is what Chrome calls it. It stays on this computer. */
  | { readonly kind: 'page'; readonly where: 'chrome' | 'inside'; readonly url: string | null; readonly name: string; readonly tab?: string }
  /** A new tab, or one with a search in it. */
  | { readonly kind: 'tab'; readonly tab?: string };

/** As long as the rest of what is remembered about a conversation. */
const LASTS = 6;
/** Carrying on where the last thing happened, and not much later. */
const STRAIGHT_AFTER = 2;

export class Recent {
  readonly #turn: () => number;
  #pages: { list: readonly Page[]; at: number } | null = null;
  #search: { query: string; where: 'chrome' | 'background'; at: number } | null = null;
  #opened: { thing: Opened; at: number } | null = null;
  #place: 'chrome' | 'inside' | null = null;
  #page: { page: Page; at: number } | null = null;
  #acted = -1;
  #asked = -1;
  /** What the last pages he read actually said, newest first. */
  #read: Array<{ text: string; at: number }> = [];
  /** What was still to be done when he had to ask something first. */
  #rest: { orders: readonly string[]; at: number } | null = null;

  constructor(turn: () => number) {
    this.#turn = turn;
  }

  #fresh<T extends { at: number }>(value: T | null, within = LASTS): T | null {
    return value !== null && this.#turn() - value.at <= within ? value : null;
  }

  get pages(): readonly Page[] {
    return this.#fresh(this.#pages)?.list ?? [];
  }
  get opened(): Opened | null {
    return this.#fresh(this.#opened)?.thing ?? null;
  }
  /** When it was, to set against something else "it" could be. */
  get openedAt(): number {
    return this.#opened?.at ?? -1;
  }
  get pagesAt(): number {
    return this.#pages?.at ?? -1;
  }
  get search(): { query: string; where: 'chrome' | 'background' } | null {
    return this.#fresh(this.#search);
  }
  /** What the last message searched for, if that is what it did. */
  get justSearched(): string | null {
    return this.#fresh(this.#search, 1)?.query ?? null;
  }
  /** Where web pages have been going. Chosen once is chosen. */
  get place(): 'chrome' | 'inside' | null {
    return this.#place;
  }
  /** Set when Chrome is where the last thing or two happened. */
  get inChrome(): boolean {
    const opened = this.#fresh(this.#opened, STRAIGHT_AFTER)?.thing;
    return opened !== undefined && (opened.kind === 'tab' || (opened.kind === 'page' && opened.where === 'chrome') || (opened.kind === 'app' && opened.name === 'Chrome'));
  }
  /** The site that is up in Chrome, when it was he who put it there. */
  get site(): string | null {
    const opened = this.#fresh(this.#opened, STRAIGHT_AFTER)?.thing;
    return opened?.kind === 'page' && opened.where === 'chrome' ? opened.url : null;
  }
  /** Whether the last message was something he did, rather than talk. */
  get justActed(): boolean {
    return this.#turn() - this.#acted <= 1;
  }
  get empty(): boolean {
    return this.pages.length === 0 && this.opened === null && this.search === null;
  }

  /** The page last opened or read, whichever it was. */
  get page(): Page | null {
    return this.#fresh(this.#page)?.page ?? null;
  }
  get pageAt(): number {
    return this.#page?.at ?? -1;
  }
  /** He asked something, and this may be the answer. It is taken as it is. */
  get waiting(): boolean {
    return this.#turn() - this.#asked === 1;
  }

  /** He has just asked something, in this same turn. */
  get asking(): boolean {
    return this.#asked === this.#turn();
  }

  /** Something was done for the message just now, or asked about it. */
  acted(asking: boolean): void {
    if (asking) this.#asked = this.#turn();
    else this.#acted = this.#turn();
  }

  leave(orders: readonly string[]): void {
    this.#rest = orders.length === 0 ? null : { orders, at: this.#turn() };
  }
  /** Taken once, by the answer to what he asked. */
  takeRest(): readonly string[] {
    const rest = this.#fresh(this.#rest, 1)?.orders ?? [];
    this.#rest = null;
    return rest;
  }

  /**
   * The words he read, so that the next question about them can be answered
   * from them. Only the answer was kept, and "what about its battery?" was
   * asked of somebody who had read the page and forgotten it.
   */
  readUp(text: string): void {
    this.#read = [{ text, at: this.#turn() }, ...this.#read.filter((one) => one.text !== text)].slice(0, 3);
  }
  /** As much of it as fits, newest first. */
  readings(letters: number): readonly string[] {
    const fit: string[] = [];
    let left = letters;
    for (const one of this.#read) {
      // From an earlier message. This one's own it has in front of it already.
      if (one.at === this.#turn() || this.#fresh(one) === null || left < 500) continue;
      fit.push(one.text.length <= left ? one.text : `${one.text.slice(0, left)}\n[Cut short.]`);
      left -= one.text.length;
    }
    return fit;
  }

  found(query: string, pages: readonly Page[]): void {
    this.#search = { query, where: 'background', at: this.#turn() };
    if (pages.length > 0) this.#pages = { list: pages.slice(0, 8), at: this.#turn() };
  }

  #open(thing: Opened | null): void {
    this.#opened = thing === null ? null : { thing, at: this.#turn() };
    if (thing?.kind === 'page') {
      this.#place = thing.where;
      if (thing.url !== null) this.#look(thing.url);
    }
    if (thing?.kind === 'tab') this.#place = 'chrome';
  }

  #look(url: string): void {
    this.#page = { page: this.pages.find((page) => page.url === url) ?? { url, title: siteName(url) }, at: this.#turn() };
  }

  openedInside(url: string): void {
    if (readUrl(url) === null) return;
    this.#open({ kind: 'page', where: 'inside', url, name: siteName(url) });
  }

  /** Something he did, whoever chose it: the person's words or the model. */
  did(action: string, params: Readonly<Record<string, unknown>>, report = ''): void {
    const text = (name: string) => (typeof params[name] === 'string' ? params[name].trim() : '');
    if (action === 'chrome.do') {
      const url = readUrl(text('url'));
      // "youtube.com is open in Chrome: \"Cats - YouTube\"."
      const tab = /"(.+)"\.?$/.exec(report)?.[1];
      const called = tab === undefined ? {} : { tab };
      switch (text('what')) {
        case 'go': return url === null ? undefined : this.#open({ kind: 'page', where: 'chrome', url, name: siteName(url), ...called });
        case 'new-tab': case 'new-window': return this.#open({ kind: 'tab' });
        case 'search':
          this.#open({ kind: 'tab', ...(/^I typed/.test(report) ? {} : called) });
          this.#search = { query: text('query'), where: 'chrome', at: this.#turn() };
          return;
        case 'switch-tab': return this.#open({ kind: 'page', where: 'chrome', url: null, name: text('tab'), ...called });
        case 'open': return this.#open({ kind: 'app', name: 'Chrome' });
        case 'close-tab': return this.#open(null);
        default: return;
      }
    }
    if (action === 'web.read') {
      const url = readUrl(text('url'));
      return url === null ? undefined : this.#look(url);
    }
    if (action === 'desktop.close') return this.#open(null);
    if (/^(?:desktop\.(?:open|switch|resize)|computer\.launch)$/.test(action) && !/^(?:|this)$/i.test(text('name'))) {
      this.#open({ kind: 'app', name: text('name') });
    }
  }
}

const ORDINALS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^(?:first|1st|top|number one|number 1|one|1)$/, 0], [/^(?:second|2nd|number two|number 2|two|2)$/, 1],
  [/^(?:third|3rd|number three|number 3|three|3)$/, 2], [/^(?:fourth|4th|number four|number 4|four|4)$/, 3],
  [/^(?:fifth|5th|number five|number 5|five|5)$/, 4], [/^(?:last|bottom)$/, -1],
];
const SOMETHING = '(?:one|result|link|page|site|website|article|option|source)';

/** Which of the pages these words pick out, if they do. */
export function pickPage(words: string, pages: readonly Page[]): Page | null {
  const address = readUrl(words);
  if (address !== null) return pages.find((page) => page.url === address) ?? null;
  const said = words.toLowerCase().replace(/^the\s+/, '').trim();
  const bare = said.replace(new RegExp(`\\s+${SOMETHING}$`), '').replace(new RegExp(`^${SOMETHING}\\s+(?=\\w+$)`), '');
  for (const [pattern, index] of ORDINALS) if (pattern.test(bare)) return pages.at(index) ?? null;
  // "The Wikipedia one", "the one from PCMag": by its site or its title.
  const named = new RegExp(`^(?:one|page|link|article|result) (?:from|on|at|by|about) (?:the )?(.+)$`).exec(said)?.[1]
    ?? (bare !== said ? bare : undefined);
  if (named === undefined || /^(?:this|that|other|same|next|previous|whole)$/.test(named)) return null;
  const key = named.replace(/[^a-z0-9]/g, '');
  const fits = pages.filter((page) => key.length > 2 && (siteName(page.url).toLowerCase().replace(/[^a-z0-9]/g, '').includes(key) || page.title.toLowerCase().includes(named)));
  return fits.length === 1 ? (fits[0] ?? null) : null;
}

export type Resolved =
  /** The same order with nothing left out. */
  | { readonly say: string }
  /** Something to do, where saying it could only blur which thing is meant. */
  | { readonly act: string; readonly params: Readonly<Record<string, string>> }
  /** To be read, and the question answered from it. */
  | { readonly read: Page };

const IT = '(?:it|that|this|that one|this one|that page|this page)';
const OPENING = /^(?:open|show(?: me)?|go to|pull up|bring up|visit|load|click(?: on)?|take me to)(?: up)?\s+(.+?)(\s+(?:in|on|inside|using|with)\s+(?:(?:my |the |a new )?(?:google )?chrome(?: tab)?|victor|your(?:self| own browser| browser)|you|my screen|my desktop|the background))?$/i;
const READING = /^(?:read(?: me| out)?|summari[sz]e|sum up|explain|tell me (?:more )?about|what does|what's in|what is in)\s+(.+?)(?:\s+(?:say|says|to me|for me|out loud|aloud))?$/i;
const WINDOW = new RegExp(`^(close|shut|quit|exit|minimi[sz]e|maximi[sz]e|restore|switch to|switch back to|go back to|bring back|bring up|open)\\s+${IT}(?:\\s+(?:again|back|up|down|now))?$|^(bring|get)\\s+(?:it|that)\\s+(?:back|up)(?: up| again)?$`, 'i');
const SEARCHING = new RegExp(`^(search for|search|google|look up|look for)\\s+(?:it|that|this|the same(?: thing)?)(\\s+(?:in|on|using)\\s+.+)?$`, 'i');

const polite = (text: string) =>
  text.trim().replace(/[.!?]+$/, '').replace(/^(?:(?:ok|okay|now|then|and|so|please|victor|can you|could you|will you|would you|just)[,\s]+)+/i, '').replace(/[,\s]+(?:please|for me|then|now|thanks)$/i, '').trim();

/**
 * An order that leans on what is at hand, said in full. Null when it does not,
 * or when what it leans on is not certain. No model, and no guessing.
 *
 * `focusAt` is when something of Victor's own, such as a note, last came up.
 * "It" is whichever was later.
 */
export function resolveHere(text: string, recent: Recent, focusAt = -1): Resolved | null {
  const said = polite(text);
  const { pages, opened } = recent;

  const window = WINDOW.exec(said);
  if (window !== null && opened !== null && recent.openedAt >= focusAt && !(window[1]?.toLowerCase() === 'open')) {
    const verb = (window[1] ?? 'switch to').toLowerCase().replace(/^(?:switch back to|go back to|bring back|bring up)$/, 'switch to');
    const closing = /^(?:close|shut|quit|exit)$/.test(verb);
    if (closing && opened.kind !== 'app') {
      if (opened.kind === 'page' && opened.where === 'inside') return null;
      // By its own name, in case another tab is in front by now.
      const tab = opened.tab ?? (opened.kind === 'page' ? opened.name : '');
      return { act: 'chrome.do', params: { what: 'close-tab', ...(tab === '' ? {} : { tab }) } };
    }
    const name = opened.kind === 'app' ? opened.name : 'Chrome';
    if (closing) return { act: 'desktop.close', params: { name } };
    if (verb === 'switch to') return { act: 'desktop.switch', params: { name } };
    return { act: 'desktop.resize', params: { name, state: verb.startsWith('min') ? 'minimised' : verb.startsWith('max') ? 'maximised' : 'restored' } };
  }
  // "Go back" and "refresh", with a page of his in front.
  if (recent.inChrome && recent.openedAt >= focusAt && /^(?:(?:go )?back|(?:go )?forward|refresh|reload)(?: it| that| the page)?$/i.test(said)) {
    return { say: `${said.replace(/\s+(?:it|that|the page)$/i, '')} in chrome` };
  }

  const search = SEARCHING.exec(said);
  if (search !== null && recent.justSearched !== null) return { say: `search for ${recent.justSearched}${search[2] ?? ''}` };

  const itself = new RegExp(`^${IT}$`, 'i');
  /** The one page "it" can be, when a page is the last thing there was. */
  const last = recent.page !== null && recent.pageAt >= Math.max(focusAt, recent.pagesAt) && !(opened?.kind === 'app' && recent.openedAt > recent.pageAt) ? recent.page : null;
  if (pages.length > 0 || last !== null) {
    const opening = OPENING.exec(said);
    const page = opening?.[1] === undefined ? null : itself.test(opening[1]) ? last : pickPage(opening[1], pages);
    if (page !== null) {
      // Asked to open something he found, on a computer, is asked to be shown.
      const where = opening?.[2]?.trim() ?? (recent.place === 'inside' ? 'inside you' : 'in chrome');
      return { say: `open ${page.url} ${where}` };
    }
    const reading = READING.exec(said);
    const read = reading?.[1] === undefined ? null : itself.test(reading[1]) ? last : pickPage(reading[1], pages);
    if (read !== null) return { read };
  }
  return null;
}

const ORDER = '(?:open|close|search|google|look up|go to|click|play|read|summari[sz]e|minimi[sz]e|maximi[sz]e|type|press|scroll|switch|show me|tell me|visit|refresh)';
const LEANS = /\b(?:it|that|this|them|first|second|third|fourth|fifth|last|top|one|ones|result|results|link)\b/i;

/**
 * "Search for laptops and open the first one": two orders, and the second
 * needs what the first one found.
 *
 * Split only where the second plainly is one. "Search for how to open and
 * close a door" is one search, and "rock and roll" is one thing.
 */
export function inOrder(text: string): readonly string[] {
  if (!new RegExp(`^(?:(?:please|victor|can you|could you|ok|okay|hey)[,\\s]+)*${ORDER}\\b`, 'i').test(text.trim())) return [text];
  // "Open Chrome and search for X" is read as one already, and says where.
  if (/^\W*(?:open|launch|start|go to|switch to)(?: up)? (?:google )?chrome\b/i.test(text)) return [text];
  const lead = /^(?:(?:please|victor|can you|could you|ok|okay|hey)[,\s]+)*/i.exec(text.trim())?.[0] ?? '';
  const parts = text.trim().slice(lead.length).split(new RegExp(`(?:,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+then\\s+|\\s+then\\s+|\\s+and\\s+)(?=${ORDER}\\b)`, 'i'));
  if (parts.length < 2 || parts.length > 4) return [text];
  const stands = parts.slice(1).every((part) => LEANS.test(part) || readUrl(part) !== null || /\bin (?:google )?chrome\b/i.test(part) || new RegExp('^(?:search|google|look up)\\b', 'i').test(part));
  return stands && parts.every((part) => part.trim().split(/\s+/).length > 1) ? parts.map((part, i) => `${i === 0 ? lead : ''}${part.trim()}`) : [text];
}

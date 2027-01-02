import type { EventBus } from '../core/EventBus.js';
import { whenOf, type Album, type Photo } from './Album.js';
import { sayPlace } from './near.js';
import { sayTaken, sayWhen } from './taken.js';

/** What was asked of their pictures. */
export type PhotoAsked = { readonly do: 'scan' } | { readonly do: 'find'; readonly words: string; readonly end: 'newest' | 'oldest' | null } | { readonly do: 'when'; readonly name: string } | { readonly do: 'understand'; readonly words: string };
const PICS = '(?:photos?|pictures?|pics?|images?|snapshots?|selfies?)';
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |would you |i want you to |i want to |i need you to |i'd like to |let's |go |so |and |now |also )+/i, '').replace(/,? please$/i, '').replace(/\s+/g, ' ').trim();
/** Of those on this computer. What is asked of the web, of one that is shown, or to be made, is for others. */
export function askedPhotos(text: string): PhotoAsked | null {
  const said = tidy(text);
  if (said.length > 200 || /\b(?:web|online|internet|google|unsplash|pexels|generate|draw|paint|create|make me|molecule|simulation|experiment|delete|remove|send|email)\b/i.test(said)) return null;
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  const MINE = '(?:(?:all )?(?:of )?(?:my|the|our|these|those) |all )';
  const HERE = '(?: (?:on|in|from) (?:my |the |this )?(?:computer|pc|laptop|files?|folders?|machine|disk|pictures folder))?';
  if (is(`(?:scan|go through|look through|read through|index|check|catalogue|sort|date) (?:through )?${MINE}?(?:\\w+ )?${PICS}${HERE}(?:,? (?:and|to|for|so).*)?`) !== null && !/^(?:check|sort|date|look through) (?:the|this) (?:photo|picture|image)$/i.test(said)) return { do: 'scan' };
  const file = /^(?:when|what (?:date|day|year|time)) (?:was|did i take|were) (?:my |the |that )?(?:photo |picture |image |file )?["\u201c]?([^"\u201d]+?\.(?:jpe?g|png|heic|heif|webp|tiff?|dng|avif|jfif|cr2|nef|arw))["\u201d]?(?: taken| shot| made| from)?$/i.exec(said)?.[1];
  if (file !== undefined) return { do: 'when', name: file };
  const about = is(`(?:understand|describe|look at|tag|recogni[sz]e|label|analy[sz]e|tell me (?:about|what(?:'s| is) in)|what(?:'s| is| are) in) ${MINE}(.*?)${PICS}${HERE}(.*)`);
  if (about !== null && (/s$/i.test(/\b(photos?|pictures?|pics?|images?|snapshots?|selfies?)\b/i.exec(said)?.[1] ?? '') || about[2] !== '')) return { do: 'understand', words: `${about[1] ?? ''} ${about[2] ?? ''}`.trim() };
  const end = is(`(?:show|find|open|get|see|what(?:'s| is| was)|when was|bring up)(?: me)? (?:my |the )?(newest|latest|most recent|last|oldest|first|earliest) ${PICS}(?: (?:i took|taken|i have|of mine))?(.*)`);
  if (end !== null) return { do: 'find', words: end[2]?.trim() ?? '', end: /oldest|first|earliest/i.test(end[1]!) ? 'oldest' : 'newest' };
  const find = is(`(?:show|find|open|get|see|list|bring up|pull up|look for|search for|where are|do i have|which)(?: me)?(?: all)?(?: of)? (?:(?:any|some) )?(${MINE})?(.*?)${PICS}((?: (?:of|from|in|with|taken|that|where|i took|at|on|by|between|during|before|after|since|last|this)\\b.*)?)${HERE}`);
  if (find !== null) {
    const words = `${find[2] ?? ''} ${find[3] ?? ''}`.trim();
    // "Find pictures of cats" may be of anybody's. "My pictures", or a time, makes it theirs.
    const theirs = find[1] !== undefined && /my|our|all/i.test(find[1]) || /\b(?:i took|taken|from|last|this|yesterday|today)\b/i.test(find[3] ?? '') || /^(?:do i have|where are)/i.test(said) || /\b(?:computer|pc|laptop|folder|disk)\b/i.test(said);
    return theirs ? { do: 'find', words, end: null } : null;
  }
  return null;
}
export const sayPhoto = (one: Photo): string => [`**${one.name}**`, sayTaken(whenOf(one)), ...(one.camera === null ? [] : [`With ${/^[aeio]/i.test(one.camera) ? 'an' : 'a'} ${one.camera}.`]), ...(one.place === null ? [] : [`It was ${sayPlace(one.place)}.`]), ...(one.seen === undefined ? [] : [one.seen.says, ...(one.seen.era !== null && whenOf(one)?.sure !== 'sure' ? [`It looks to be from about the ${one.seen.era}.`] : [])])].join(' ');

/** Their pictures, asked about in words. Nothing is sent to answer any of it but "understand", which asks first. */
export class PhotoDesk {
  readonly #album: Album;
  readonly #bus: EventBus;
  readonly #agree: (many: number) => Promise<true | string>;
  constructor(album: Album, bus: EventBus, agree: (many: number) => Promise<true | string>) { this.#album = album; this.#bus = bus; this.#agree = agree; }
  /** Whether so many of them may be looked at, which is asked where it has to be. */
  may(many: number): Promise<true | string> { return this.#agree(many); }
  matches(text: string): boolean { return askedPhotos(text) !== null; }
  /** Asked for just now, for a screen that was not open to hear it. */
  wanted = '';
  #show(words: string): void { this.wanted = words; this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'photos' }); this.#bus.emit('PHOTOS_WANTED', { words }); }
  async answer(text: string, aloud: boolean, later?: (text: string) => void): Promise<string | null> {
    const it = askedPhotos(text);
    return it === null ? null : this.does(it, aloud, later);
  }
  async does(it: PhotoAsked, aloud = false, later?: (text: string) => void): Promise<string> {
    const album = this.#album;
    await album.ready;
    if (it.do === 'scan') {
      this.#show('');
      if (!album.canScan) return 'I can only look through your folders in the desktop app. You can still add pictures by hand on the Photos screen, and I will read when each was taken.';
      const many = await album.scan();
      return album.state.trouble ?? this.#sum(many, aloud);
    }
    if (album.state.photos.length === 0 && album.canScan) await album.scan();
    if (album.state.photos.length === 0) { this.#show(''); return album.state.trouble ?? (album.canScan ? 'I have found no pictures yet. The Photos screen is open. Add some there, or give me the folders they are in, in Settings under Folders, and ask me to scan them.' : 'The Photos screen is open, and there is nothing on it yet. Press Add pictures there, and I will read when each was taken. I can go through your folders by myself in the desktop app.'); }
    if (it.do === 'when') {
      const wanted = it.name.toLowerCase();
      const found = album.state.photos.filter((one) => one.name.toLowerCase() === wanted);
      return found.length === 0 ? `I have no picture called ${it.name}. If it is new, ask me to scan your pictures again.` : found.slice(0, 4).map(sayPhoto).join('\n\n');
    }
    const { photos, when, words, unseen } = album.find(it.words);
    const of = `${words.length === 0 ? '' : ` of ${words.join(' ')}`}${when === null ? '' : ` from ${when.says}`}`;
    if (it.do === 'understand') {
      const some = (photos.length > 0 ? photos : album.find('').photos).filter((one) => one.seen === undefined).slice(0, MOST_AT_ONCE);
      if (some.length === 0) return photos.length === 0 ? `I found no pictures${of}.` : `I have looked at all ${photos.length} of those already. Ask me to find something in them.`;
      this.#show(it.words);
      const said = await this.#agree(some.length);
      if (said !== true) return said;
      void album.understand(some).then(({ done, why }) => later?.(done === 0 ? `I could not look at them. ${why ?? ''}`.trim() : `I have looked at ${done} of your pictures${why === null || why === 'Stopped.' ? '' : `, and not at all of them: ${why}`}. Ask me for what is in them, such as \u201cfind my photos of the sea\u201d.`));
      return `I am looking at ${some.length === 1 ? 'it' : `${some.length} of them`} now, one after another. You can watch on the Photos screen, and stop me there.`;
    }
    if (it.end !== null) {
      const known = photos.filter((one) => { const at = whenOf(one); return at !== null && at.sure !== 'guess'; });
      const one = it.end === 'newest' ? known[0] ?? photos[0] : known.at(-1) ?? photos.at(-1);
      if (one === undefined) return `I found no pictures${of}.`;
      this.#show(one.name);
      return `Your ${it.end} one is ${sayPhoto(one)}`;
    }
    this.#show(it.words);
    if (photos.length === 0) return `I found no pictures${of}.${words.length > 0 && unseen > 0 ? ` I have not looked at what is in ${unseen} of them yet, so it may be there. Say \u201cunderstand my pictures\u201d and I will.` : ''}`;
    const first = photos[0]!;
    return `${photos.length === 1 ? `One picture${of}: ${sayPhoto(first)}` : `${photos.length} pictures${of}. They are on the Photos screen.${aloud ? '' : `\n${photos.slice(0, 6).map((one) => `- **${one.name}**, ${whenOf(one) === null ? 'no date' : sayWhen(whenOf(one)!)}${one.seen === undefined ? '' : `: ${one.seen.says}`}`).join('\n')}`}`}`;
  }
  #sum(many: number, aloud: boolean): string {
    const { photos } = this.#album.state;
    if (many === 0) return 'I looked through your folders and found no pictures. Other folders can be added in Settings, under Folders.';
    const count = (of: (one: Photo) => boolean) => photos.filter(of).length;
    const sure = count((one) => whenOf(one)?.sure === 'sure');
    const likely = count((one) => whenOf(one)?.sure === 'likely');
    const dated = photos.filter((one) => whenOf(one)?.sure !== 'guess' && whenOf(one) !== null);
    const [newest, oldest] = [dated[0], dated.at(-1)];
    const span = newest === undefined || oldest === undefined ? '' : ` They go from ${sayWhen({ at: whenOf(oldest)!.at.slice(0, 10) })} to ${sayWhen({ at: whenOf(newest)!.at.slice(0, 10) })}.`;
    if (aloud) return `I found ${many} pictures, and know when ${sure} of them were taken.${span}`;
    return `I found **${many.toLocaleString('en')} pictures**.${span}\n- The camera wrote down when it took ${sure.toLocaleString('en')} of them.\n- ${likely.toLocaleString('en')} more go by their name or what is written in them.\n- The rest are only a guess, by their folder or file.\n\nNothing was sent anywhere. To have me see what is in them, say \u201cunderstand my pictures\u201d, or press **Understand** on the Photos screen.`;
  }
}
/** More than this is asked for again, so that nobody is surprised by what it came to. */
export const MOST_AT_ONCE = 60;

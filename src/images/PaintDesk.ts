import { askedSolid } from '../solid/SolidDesk.js';
import type { EventBus } from '../core/EventBus.js';
import { VictorError } from '../core/VictorError.js';
import { Told } from '../molecular/outdoors/Trial.js';
import type { ToComputer } from '../projects/keepMade.js';
import type { Shelf, Shelved } from '../projects/Shelf.js';
import { askedEdit, edited, NOTHING, type Edit, type Points } from './edit.js';
import { editIntent, generationIntent } from './generate.js';
import { paintAsk, pictureIn, PRICE, wordsIn, type Painted } from './painting.js';
import { cleanSvg, DRAW } from './svg.js';

export type How = 'draw' | 'paint';
export interface PaintOptions {
  readonly bus: EventBus; readonly shelf: Shelf; readonly toComputer: ToComputer;
  readonly think: (system: string, words: string) => Promise<string>;
  /** Mistral's own, asked for a picture. Null where there is no key for it here. */
  readonly paint: { readonly ready: () => string | null; /** It could be done, and has not been turned on. */ readonly off?: () => boolean; readonly models: () => readonly string[]; readonly ask: (body: unknown) => Promise<unknown>; readonly fetch: (from: Painted) => Promise<Blob>; /** Asked each time, since it costs money. True, or why not. */ readonly agree: (what: string) => Promise<true | string> } | null;
  /** The parts that need a screen to draw on. */
  readonly look: { readonly points: (picture: Blob) => Promise<Points>; readonly png: (points: Points) => Promise<Blob> };
}
export interface Work { readonly name: string; readonly what: string; readonly how: How | 'given'; readonly blob: Blob; readonly points: Points; readonly file: Shelved | null }
const clean = (what: string) => what.replace(/\s+/g, ' ').trim();
const nameOf = (what: string) => { const it = clean(what).replace(/^(?:an?|the|some) /i, '').slice(0, 48).replace(/\s\S*$/, (end) => (what.length > 48 ? '' : end)); return it === '' ? 'Picture' : it.charAt(0).toUpperCase() + it.slice(1); };

/** Pictures that are made here, and what is done to them afterwards. */
export class PaintDesk extends Told {
  now: Work | null = null;
  edit: Edit = NOTHING;
  busy: string | null = null;
  trouble: string | null = null;
  showing = false;
  #turn = 0;
  readonly #options: PaintOptions;
  constructor(options: PaintOptions) { super(); this.#options = options; }
  /** Why it cannot be painted here, or null where it can. */
  get cannotPaint(): string | null { return this.#options.paint === null ? 'Painting needs the desktop app, and a Mistral key in Settings.' : this.#options.paint.ready() ?? (this.paintingOff ? 'Painting costs money, so it is off until you turn it on, on the Make Pictures screen.' : null); }
  get paintingOff(): boolean { const { paint } = this.#options; return paint !== null && paint.ready() === null && paint.off?.() === true; }
  nudge(): void { this.tell(); }
  set(edit: Edit): void { this.edit = edit; this.tell(); }
  async #work<T>(busy: string, work: (turn: number) => Promise<T>): Promise<T> { const turn = (this.#turn += 1); this.busy = busy; this.trouble = null; this.tell(); try { return await work(turn); } catch (error) { if (turn === this.#turn) this.trouble = error instanceof Error ? error.message : 'That did not work.'; throw error; } finally { if (turn === this.#turn) { this.busy = null; this.tell(); } } }
  async #keep(what: string, how: How, blob: Blob, end: 'svg' | 'png' | 'jpg' | 'webp', turn: number): Promise<Work> {
    const points = await this.#options.look.points(blob);
    const name = nameOf(what);
    // Kept by itself, as everything that is made here is. If it cannot be, it can still be seen and saved.
    const file = await this.#options.shelf.keep({ project: 'Pictures', name: `${name}.${end}`, data: blob, type: blob.type, metadata: { prompt: what, how } }).catch(() => null);
    const work: Work = { name, what, how, blob, points, file };
    if (turn === this.#turn) { this.now = work; this.edit = NOTHING; }
    return work;
  }
  /** Drawn in shapes by the model that is in use. It costs what a page or two of its writing does. */
  async draw(what: string): Promise<Work> {
    return this.#work(`Drawing ${clean(what)}`, async (turn) => {
      let got = cleanSvg(await this.#options.think(DRAW, `Draw this: ${clean(what)}`));
      if (typeof got === 'string') { const again = await this.#options.think(DRAW, `Draw this: ${clean(what)}\n\nAnswer with the <svg> element only, complete.`); const next = cleanSvg(again); if (typeof next === 'string') throw new VictorError('VALIDATION_FAILED', /<svg/i.test(again) ? `I could not draw that. ${next}` : again.trim() === '' ? next : again.trim().slice(0, 300), { technical: got }); got = next; }
      return this.#keep(what, 'draw', new Blob([got.svg], { type: 'image/svg+xml' }), 'svg', turn);
    });
  }
  /** Painted by Mistral's own painter, like a photograph or a painting, for money. Asked about every time. */
  async paint(what: string): Promise<Work> {
    const { paint } = this.#options;
    const no = this.cannotPaint;
    if (no !== null || paint === null) throw new VictorError('CAPABILITY_UNAVAILABLE', no ?? 'I cannot paint here.', { technical: 'no painter' });
    const agreed = await paint.agree(clean(what));
    if (agreed !== true) throw new VictorError('PERMISSION_DENIED', agreed, { technical: 'not agreed' });
    return this.#work(`Painting ${clean(what)}`, async (turn) => {
      let last: unknown = null;
      for (const model of paint.models()) {
        let answer: unknown;
        // Not every model has the painter. One that refuses has made nothing and charged nothing.
        try { answer = await paint.ask(paintAsk(model, clean(what))); } catch (error) { last = error; if (/\b(?:400|404|422)\b|tool|not support/i.test(error instanceof Error ? error.message : String(error))) continue; throw error; }
        const found = pictureIn(answer);
        if (found === null) throw new VictorError('VALIDATION_FAILED', wordsIn(answer) ?? 'Mistral answered with no picture in it.', { technical: 'no image in the answer' });
        const blob = await paint.fetch(found);
        return this.#keep(what, 'paint', blob, blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png', turn);
      }
      throw last instanceof Error ? last : new VictorError('CAPABILITY_UNAVAILABLE', 'None of your Mistral models would paint.', { technical: 'every model refused' });
    });
  }
  /** One of theirs, to be worked on. The file it came from is not touched. */
  async open(name: string, blob: Blob, file: Shelved | null = null): Promise<void> { await this.#work('Opening it', async (turn) => { const points = await this.#options.look.points(blob); if (turn === this.#turn) { this.now = { name: name.replace(/\.[^.]+$/, ''), what: '', how: 'given', blob, points, file }; this.edit = NOTHING; } }); }
  async openShelved(file: Shelved): Promise<void> { const type = { svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[file.asset.fileName.toLowerCase().replace(/^.*\./, '')] ?? 'image/png'; const words = file.asset.metadata?.['prompt']; await this.open(file.asset.fileName, new Blob([(await this.#options.shelf.data(file)).slice()], { type }), file); if (this.now !== null && typeof words === 'string') this.now = { ...this.now, what: words, how: file.asset.metadata?.['how'] === 'paint' ? 'paint' : 'draw' }; this.tell(); }
  /** As it is now, with all that has been done to it. */
  points(): Points | null { return this.now === null ? null : edited(this.now.points, this.edit); }
  get untouched(): boolean { return JSON.stringify(this.edit) === JSON.stringify(NOTHING); }
  async file(): Promise<{ readonly name: string; readonly blob: Blob }> {
    const { now } = this;
    if (now === null) throw new VictorError('VALIDATION_FAILED', 'There is no picture here yet.', { technical: 'nothing open' });
    if (this.untouched && /^image\/(?:png|jpeg|webp)$/.test(now.blob.type)) return { name: `${now.name}.${now.blob.type === 'image/jpeg' ? 'jpg' : now.blob.type.slice(6)}`, blob: now.blob };
    return { name: `${now.name}.png`, blob: await this.#options.look.png(this.points()!) };
  }
  async save(where: 'files' | 'computer'): Promise<string> {
    const { name, blob } = await this.file();
    if (where === 'computer') return `Saved to ${await this.#options.toComputer(name, blob)}.`;
    const { asset, project } = await this.#options.shelf.keep({ project: 'Pictures', name, data: blob, type: blob.type, metadata: { prompt: this.now!.what, how: 'edited' } });
    return `Kept as ${asset.fileName}, in ${project.name} in Victor\u2019s Files.`;
  }
  /** All that have been made and kept, the newest first. */
  async made(): Promise<readonly Shelved[]> { const project = (await this.#options.shelf.projects()).find((one) => one.name === 'Pictures'); return project === undefined ? [] : [...await this.#options.shelf.files(project)].filter(({ asset }) => asset.kind === 'image').sort((a, b) => b.asset.createdAt - a.asset.createdAt); }

  #asked(text: string): { readonly what: string; readonly how: How } | { readonly edit: NonNullable<ReturnType<typeof askedEdit>> } | { readonly save: 'files' | 'computer' } | { readonly cannot: true } | null {
    if (this.showing && this.now !== null) { const edit = askedEdit(text, this.edit); if (edit !== null) return { edit }; const save = /^(?:please )?(?:save|download|export|keep) (?:it|this|that|the (?:picture|image|drawing|painting))(?: (?:to|on|in) (?:my )?(computer|pc|pictures|files))?[.!]?$/i.exec(text.trim()); if (save !== null) return { save: /computer|pc|pictures/i.test(save[1] ?? '') ? 'computer' : 'files' }; }
    // "A 3D picture of a skull" is for the screen that has things to be looked at from all sides.
    const made = askedSolid(text, false)?.do === 'make' ? null : generationIntent(text);
    if (made !== null) return { what: made.prompt, how: /\b(?:photo\w*|paint\w*|realistic|photorealistic|render(?:ed)?|like a photo)\b/i.test(text) ? 'paint' : 'draw' };
    return editIntent(text) ? { cannot: true } : null;
  }
  /** What is to be made, where that is what was asked. */
  wanted(text: string): { readonly what: string; readonly how: How } | null { const it = this.#asked(text); return it !== null && 'what' in it && it.what !== '' ? it : null; }
  matches(text: string): boolean { return this.#asked(text) !== null; }
  async answer(text: string): Promise<string | null> {
    const it = this.#asked(text);
    if (it === null) return null;
    const open = () => this.#options.bus.emit('WORKSPACE_REQUESTED', { workspace: 'image-generation' });
    try {
      if ('edit' in it) { this.set(it.edit.edit); return it.edit.said; }
      if ('save' in it) return await this.save(it.save);
      if ('cannot' in it) { open(); return this.now === null ? 'Open the picture on the Pictures screen first, with **Open one of mine**. Then tell me what to do to it: brighter, black and white, square, sharper, turned. I cannot put things in it or take them out.' : 'I can make it brighter or darker, warmer or cooler, sharper or softer, black and white, turned, flipped, or cut to shape. I cannot put things in it or take them out.'; }
      if (it.what === '') { open(); return 'Of what? Say it on the Pictures screen, or here, such as \u201cdraw a picture of a lighthouse at night\u201d.'; }
      open();
      // Something that looks like a photograph can only be painted, and that costs money, so it is said and asked first.
      if (it.how === 'paint' && this.cannotPaint === null) { const work = await this.paint(it.what); return `Here is **${work.name}**, painted by Mistral. It is kept in Files, under Pictures.`; }
      const work = await this.draw(it.what);
      return `Here is **${work.name}**. I drew it from shapes, so it looks like an illustration${it.how === 'paint' ? ' and not like a photograph' : ''}. It is kept in Files, under Pictures.${it.how === 'paint' ? ` ${this.cannotPaint ?? ''}` : ` For one like a photograph, press **Paint it** there. That costs ${PRICE} on your Mistral account, and I ask each time.`}`.trim();
    } catch (error) { return error instanceof VictorError ? error.userMessage : error instanceof Error ? error.message : 'That did not work.'; }
  }
}

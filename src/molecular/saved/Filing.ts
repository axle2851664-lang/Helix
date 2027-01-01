import { messageFrom } from '../../ai/transport.js';
import type { Shelf } from '../../projects/Shelf.js';
import { calledOf, type Experiment, type Experiments } from './Experiments.js';

/** One experiment that could go into Files, and the name they give it there. */
export interface Row { readonly id: string; readonly name: string; readonly on: boolean; /** What it is called in Files, where it was put there before. */ readonly had: string | null }
export interface FilingState { readonly rows: readonly Row[] | null; readonly project: string; readonly busy: boolean; readonly done: string | null; readonly trouble: string | null }
export const PROJECT = 'Molecular';
const SHUT: FilingState = { rows: null, project: PROJECT, busy: false, done: null, trouble: null };

/**
 * Experiments put into Files, each under a name that they gave it. Nothing goes
 * there before they have seen the names, unless they said what the names are.
 */
export class Filing {
  readonly #saved: Experiments;
  readonly #shelf: Shelf;
  readonly #heard = new Set<() => void>();
  #state: FilingState = SHUT;
  constructor(saved: Experiments, shelf: Shelf) { this.#saved = saved; this.#shelf = shelf; }
  get state(): FilingState { return this.#state; }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #set(next: Partial<FilingState>): void { this.#state = { ...this.#state, ...next }; for (const hear of this.#heard) hear(); }

  /** The list of them to be named. With none given, all of them. */
  async open(which?: readonly Experiment[]): Promise<number> {
    await this.#saved.settled();
    await this.#saved.ready;
    const list = which ?? this.#saved.state.list;
    const before = new Map((await this.#shelf.files()).flatMap(({ asset }) => (typeof asset.metadata?.experiment === 'string' ? [[asset.metadata.experiment, asset.fileName] as const] : [])));
    // The ones that are there already stay out, unless it is those that were asked for.
    this.#set({ ...SHUT, project: this.#state.project, rows: list.map((one) => ({ id: one.id, name: calledOf(one), on: which !== undefined || !before.has(one.id), had: before.get(one.id) ?? null })) });
    return list.length;
  }
  close(): void { this.#set({ ...SHUT, project: this.#state.project }); }
  name(id: string, name: string): void { this.#set({ trouble: null, done: null, rows: this.#state.rows?.map((one) => (one.id === id ? { ...one, name, on: true } : one)) ?? null }); }
  pick(id: string, on: boolean): void { this.#set({ done: null, rows: this.#state.rows?.map((one) => (one.id === id ? { ...one, on } : one)) ?? null }); }
  pickAll(on: boolean): void { this.#set({ done: null, rows: this.#state.rows?.map((one) => ({ ...one, on })) ?? null }); }
  into(project: string): void { this.#set({ project, trouble: null, done: null }); }
  /** Put there, those that are picked, as they are named now. What is said is what was done. */
  async save(): Promise<string | null> {
    const { rows, project, busy } = this.#state;
    if (rows === null || busy) return null;
    const picked = rows.filter((one) => one.on);
    const stop = (trouble: string) => { this.#set({ trouble }); return null; };
    if (picked.length === 0) return stop('Pick at least one.');
    if (project.trim() === '') return stop('Name the project that they go into.');
    const bare = picked.filter((one) => one.name.trim() === '').length;
    if (bare > 0) return stop(bare === 1 ? 'One of them has no name.' : `${bare} of them have no name.`);
    this.#set({ busy: true, trouble: null, done: null });
    const made = new Map<string, string>();
    const not: string[] = [];
    let home = project.trim();
    for (const one of picked) {
      try {
        const it = await this.#shelf.write({ project: home, name: one.name, text: await this.#saved.paper(one.id, one.name), metadata: { experiment: one.id } });
        home = it.project.name;
        made.set(one.id, it.asset.fileName);
      } catch (error) { not.push(`${one.name}: ${messageFrom(error)}`); }
    }
    const done = made.size === 0 ? null : `${made.size === 1 ? `\u201c${[...made.values()][0]}\u201d is` : `${made.size} experiments are`} in Files now, in the project ${home}.`;
    // Those that did not go stay picked, to be tried again.
    this.#set({ busy: false, done, trouble: not.length === 0 ? null : `${not.length === 1 ? 'One was' : `${not.length} were`} not added. ${not.join(' ')}`, rows: this.#state.rows?.map((one) => (made.has(one.id) ? { ...one, on: false, had: made.get(one.id) ?? null } : one)) ?? null });
    return done;
  }
}

import { VictorError } from '../core/VictorError.js';
import type { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import type { ProjectManager } from './ProjectManager.js';
import type { ProjectAsset, ProjectSummary } from './types.js';
import { fileExtension, sanitizeFileName } from './validation.js';

/** What can be written out as words, and how it is called. */
const WORDS: Readonly<Record<string, string>> = { md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', yaml: 'application/yaml', yml: 'application/yaml', xml: 'application/xml' };
const OTHERS = /^(?:pdf|docx?|xlsx?|pptx?|rtf|odt|png|jpe?g|gif|webp|svg|bmp|mp[34]|zip|exe|bat|cmd|ps1|vbs|js|ts|py|sh|html?|glb|gltf|obj|stl|msi|dll)$/i;
/** "Acetone/Heptane" is a name and not a folder with something in it. */
const safe = (name: string): string => (name.trim() === '' ? '' : sanitizeFileName(name.trim().replace(/\s*[\\/]+\s*/g, '-').replace(/\s*:\s*/g, ' - ')));
export const canBeRead = (fileName: string): boolean => fileExtension(fileName) in WORDS;
const plain = (text: string) => text.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export interface Shelved { readonly asset: ProjectAsset; readonly project: ProjectSummary }
/** What to put there. `project` is made if there is none of that name. */
export interface ToShelve { readonly project: string; readonly name: string; readonly text: string; readonly metadata?: Record<string, unknown> }

/**
 * Victor's own files, by the names people use. `ProjectManager` keeps them by
 * their ids, which nobody says out loud. Whatever is put here can be searched at
 * once, and nothing that is there is ever written over by something new.
 */
export class Shelf {
  readonly #projects: ProjectManager;
  readonly #knowledge: KnowledgeIndex;
  constructor(projects: ProjectManager, knowledge: KnowledgeIndex) { this.#projects = projects; this.#knowledge = knowledge; }
  readonly subscribe = (hear: () => void): (() => void) => this.#projects.subscribe(hear);

  async projects(): Promise<readonly ProjectSummary[]> { return this.#projects.listProjects(); }
  async files(project?: ProjectSummary): Promise<readonly Shelved[]> {
    const all = project === undefined ? await this.projects() : [project];
    return (await Promise.all(all.map(async (one) => (await this.#projects.listAssets(one.id)).map((asset) => ({ asset, project: one }))))).flat();
  }
  /** The one of exactly that name, or else the nearest to it. */
  async project(name: string): Promise<ProjectSummary | null> {
    const all = await this.projects();
    const exact = all.find((one) => plain(one.name) === plain(name));
    if (exact !== undefined) return exact;
    const [best, next] = await this.#projects.searchProjects(name);
    return best !== undefined && best.score >= 0.6 && (next === undefined || next.score < best.score) ? best.project : null;
  }
  /** Those that were meant, the very name of one before those that only have the words in it. */
  async find(name: string, project?: ProjectSummary): Promise<readonly Shelved[]> {
    const all = await this.files(project);
    const exact = all.filter(({ asset }) => asset.fileName.toLowerCase() === name.trim().toLowerCase());
    if (exact.length > 0) return exact;
    const wanted = plain(name);
    if (wanted === '') return [];
    const same = all.filter(({ asset }) => plain(asset.fileName) === wanted);
    return same.length > 0 ? same : all.filter(({ asset }) => wanted.split(' ').every((word) => plain(asset.fileName).includes(word)));
  }
  /** One that there can be no doubt about, or why there is. */
  async one(name: string, project?: ProjectSummary): Promise<Shelved> {
    const found = await this.find(name, project);
    if (found.length === 1) return found[0]!;
    throw found.length === 0 ? wrong(`There is no file called "${name}" in Victor's Files.`) : wrong(`${found.length} files go by "${name}": ${found.slice(0, 8).map((it) => `${it.asset.fileName} in ${it.project.name}`).join(', ')}. Say which.`);
  }
  async create(name: string): Promise<ProjectSummary> {
    const made = await this.#projects.createProject(name.trim());
    return (await this.#projects.getSummary(made.id))!;
  }
  /** That name, or with a number after it where there is one already. */
  async #free(projectId: string, wanted: string, but?: string): Promise<string> {
    const taken = new Set((await this.#projects.listAssets(projectId)).filter((one) => one.id !== but).map((one) => one.fileName.toLowerCase()));
    if (!taken.has(wanted.toLowerCase())) return wanted;
    const end = fileExtension(wanted);
    const stem = end === '' ? wanted : wanted.slice(0, -end.length - 1);
    for (let n = 2; ; n += 1) { const next = `${stem} (${n})${end === '' ? '' : `.${end}`}`; if (!taken.has(next.toLowerCase())) return next; }
  }
  async write({ project, name, text, metadata }: ToShelve): Promise<Shelved> {
    if (text.trim() === '') throw wrong('There is nothing to put in it.');
    const fileName = named(name);
    const home = (await this.projects()).find((one) => plain(one.name) === plain(project)) ?? (await this.create(project));
    const data = new TextEncoder().encode(text);
    const type = WORDS[fileExtension(fileName)];
    if (type === undefined) throw wrong(`I can write ${Object.keys(WORDS).join(', ')} files, and not .${fileExtension(fileName)}.`);
    const asset = await this.#projects.addFileToProject({ projectId: home.id, file: { name: await this.#free(home.id, fileName), size: data.byteLength, type }, data: data.buffer as ArrayBuffer, origin: 'generated', ...(metadata === undefined ? {} : { metadata }) });
    await this.#knowledge.indexAsset(asset.id).catch(() => undefined);
    return { asset, project: home };
  }
  /** Something made that is not words: a picture, or a thing in 3D. */
  async keep({ project, name, data, type, metadata }: { readonly project: string; readonly name: string; readonly data: Blob; readonly type: string; readonly metadata?: Record<string, unknown> }): Promise<Shelved> {
    const end = fileExtension(name);
    if (!/^(?:png|jpg|webp|svg|stl|glb|obj)$/.test(end)) throw wrong(`I do not keep .${end} files that way.`);
    const home = (await this.projects()).find((one) => plain(one.name) === plain(project)) ?? (await this.create(project));
    const asset = await this.#projects.addFileToProject({ projectId: home.id, file: { name: await this.#free(home.id, `${safe(name.slice(0, -end.length - 1)) || 'Untitled'}.${end}`), size: data.size, type }, data, origin: 'generated', ...(metadata === undefined ? {} : { metadata }) });
    return { asset, project: home };
  }
  async data({ asset }: Shelved): Promise<Uint8Array> {
    const got = await this.#projects.getAssetData(asset.id);
    if (got === undefined) throw wrong(`I have lost what was in ${asset.fileName}.`);
    return new Uint8Array(got instanceof Blob ? await got.arrayBuffer() : got);
  }
  /** Other words in it. Its name and its place stay. */
  async change({ asset, project }: Shelved, text: string): Promise<Shelved> {
    if (!canBeRead(asset.fileName)) throw wrong(`${asset.fileName} is not a text file, so I cannot write in it.`);
    if (text.trim() === '') throw wrong('That would leave nothing in it. Delete it instead, if that is what you want.');
    const data = new TextEncoder().encode(text);
    const next = await this.#projects.updateFile(asset.id, { data: data.buffer as ArrayBuffer });
    await this.#knowledge.indexAsset(asset.id).catch(() => undefined);
    return { asset: next, project };
  }
  async rename({ asset, project }: Shelved, name: string): Promise<Shelved> {
    const end = fileExtension(asset.fileName);
    const said = safe(name);
    if (plain(said) === '') throw wrong('What should it be called?');
    // What kind of file it is does not change with its name.
    const next = await this.#projects.updateFile(asset.id, { fileName: await this.#free(project.id, end === '' || fileExtension(said) === end ? said : `${said}.${end}`, asset.id) });
    await this.#knowledge.indexAsset(asset.id).catch(() => undefined);
    return { asset: next, project };
  }
  async move({ asset }: Shelved, to: ProjectSummary): Promise<Shelved> {
    const next = await this.#projects.updateFile(asset.id, { projectId: to.id, fileName: await this.#free(to.id, asset.fileName, asset.id) });
    await this.#knowledge.indexAsset(asset.id).catch(() => undefined);
    return { asset: next, project: to };
  }
  /** For good. Only called once somebody has said yes. */
  async remove({ asset }: Shelved): Promise<void> { await this.#projects.removeFileFromProject(asset.id); await this.#knowledge.remove(asset.id).catch(() => undefined); }
  async renameProject(project: ProjectSummary, name: string): Promise<void> { await this.#projects.renameProject(project.id, name); }
  async removeProject(project: ProjectSummary): Promise<void> {
    const files = await this.files(project);
    await this.#projects.deleteProject(project.id);
    for (const { asset } of files) await this.#knowledge.remove(asset.id).catch(() => undefined);
  }
  async read({ asset }: Shelved): Promise<string> {
    if (!canBeRead(asset.fileName)) throw wrong(`${asset.fileName} is a ${asset.kind === 'model3d' ? '3D model' : asset.kind} that I cannot read as text.`);
    const data = await this.#projects.getAssetData(asset.id);
    if (data === undefined) throw wrong(`What was in ${asset.fileName} is missing from storage.`);
    return new TextDecoder().decode(data instanceof ArrayBuffer ? data : ArrayBuffer.isView(data) ? data : await (data as Blob).arrayBuffer());
  }
}
/** With something after the dot, since a file without it is refused. */
export function named(name: string): string {
  const said = safe(name);
  if (plain(said) === '') throw wrong('It needs a name.');
  const end = fileExtension(said);
  if (end in WORDS) return said;
  // "Strand, 1.5 mm" has a dot in it and nothing that says what kind of file it is.
  if (OTHERS.test(end)) throw wrong(`I can write ${Object.keys(WORDS).join(', ')} files, and not .${end}.`);
  return `${said}.md`;
}
const wrong = (message: string) => new VictorError('VALIDATION_FAILED', message, { technical: `shelf: ${message}` });

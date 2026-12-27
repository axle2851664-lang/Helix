import { describe, expect, it, vi } from 'vitest';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import { ActionRunner } from '../actions/ActionRunner.js';
import { fileActions } from '../actions/files.js';
import { libraryActions } from '../actions/library.js';
import { Logger } from '../core/Logger.js';
import type { CatalogueFile } from '../platform/PlatformAdapter.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { FileCatalogueStore } from '../vault/FileCatalogueStore.js';
import { arrange, Nearby } from './arrange.js';
import { Galaxy } from './Galaxy.js';
import { GOOGLE_SERVICES, hostOf, ownHost } from './google.js';
import { kindOfFile } from './star.js';
import { buildUniverse, countIn, MOST_FILES, pathTo, rootOf, search, SUN, type ChromeLibrary, type Sources } from './universe.js';

const DOCS = 'C:\\Users\\someone\\Documents';
const file = (path: string, modifiedMs = 1): CatalogueFile => ({ path, fileName: path.split('\\').pop() ?? '', extension: path.split('.').pop() ?? '', sizeBytes: 1000, modifiedMs });
const CHROME: ChromeLibrary = {
  why: '', profile: 'Home',
  bookmarks: [{ title: 'Maths help', url: 'https://maths.example/x', folder: ['Bookmarks bar', 'School'] }, { title: 'News', url: 'https://news.example/', folder: ['Bookmarks bar'] }],
  sites: [{ host: 'mail.google.com', url: 'https://mail.google.com/', visits: 40, lastMs: 5 }, { host: 'news.example', url: 'https://news.example/', visits: 9, lastMs: 5 }],
  downloads: [{ path: `${DOCS}\\tax.pdf`, fileName: 'tax.pdf', sizeBytes: 1, whenMs: 1, from: '' }, { path: 'D:\\setup.exe', fileName: 'setup.exe', sizeBytes: 1, whenMs: 1, from: 'store.example' }],
  extensions: [{ id: 'a'.repeat(32), name: 'Tab Tidy' }], icons: {},
};
const all = (more: Partial<Sources> = {}): Sources => ({
  files: [file(`${DOCS}\\tax.pdf`), file(`${DOCS}\\School\\essay.docx`, 3), file(`${DOCS}\\School\\plan.xlsx`, 2)], roots: [DOCS], chrome: CHROME, tabs: ['Inbox'],
  hidden: new Set(), realms: new Set(['files', 'chrome', 'google']), ...more,
});

describe('what is in the galaxy', () => {
  it('is files in their folders, Chrome, and every Google service, all joined to Victor', () => {
    const universe = buildUniverse(all());
    expect((universe.children.get(SUN) ?? []).map((star) => star.title)).toEqual(['Documents', 'Open tabs', 'Bookmarks', 'Sites you visit', 'Chrome downloads', 'Extensions', 'Google']);
    const essay = universe.stars.find((star) => star.title === 'essay.docx');
    expect(pathTo(universe, essay?.id ?? '').map((star) => star.title)).toEqual(['Documents', 'School', 'essay.docx']);
    expect(pathTo(universe, 'bookmark:https://maths.example/x').map((star) => star.title)).toEqual(['Bookmarks', 'School', 'Maths help']);
    expect(countIn(universe, 'google')).toBe(GOOGLE_SERVICES.length);
    for (const star of universe.stars) if (star.id !== SUN) expect(universe.byId.has(star.parent ?? '')).toBe(true);
  });

  it('has a download once, where the file is, and not twice', () => {
    const universe = buildUniverse(all());
    expect(universe.stars.filter((star) => star.title === 'tax.pdf')).toHaveLength(1);
    expect(universe.stars.find((star) => star.title === 'setup.exe')).toMatchObject({ kind: 'program', parent: 'chrome:downloads', note: 'From store.example.' });
  });

  it('knows how often a Google service is used, where that can be told', () => {
    const universe = buildUniverse(all());
    expect(universe.stars.find((star) => star.title === 'Gmail')?.visits).toBe(40);
    // Docs and Sheets are one host, so whose visits they were is not known.
    expect(ownHost(GOOGLE_SERVICES.find((one) => one.name === 'Sheets')!)).toBeNull();
    expect(universe.stars.find((star) => star.title === 'Sheets')?.visits).toBeUndefined();
  });

  it('leaves out what was hidden, and the folder that leaves empty', () => {
    const universe = buildUniverse(all({ hidden: new Set(['bookmark:https://maths.example/x']) }));
    expect(universe.stars.some((star) => star.title === 'Maths help')).toBe(false);
    expect(pathTo(universe, 'marks:Bookmarks bar/School')).toEqual([]);
    expect(buildUniverse(all({ hidden: new Set(['google']) })).stars.some((star) => star.realm === 'google')).toBe(false);
  });

  it('is only what was asked for', () => {
    expect(new Set(buildUniverse(all({ realms: new Set(['google']) })).stars.filter((star) => star.id !== SUN).map((star) => star.realm))).toEqual(new Set(['google']));
  });

  it('shows the newest of a great many, and says how many there are', () => {
    const files = Array.from({ length: MOST_FILES + 500 }, (_, i) => file(`${DOCS}\\a\\f${i}.txt`, i));
    const universe = buildUniverse(all({ files }));
    expect(universe.files).toEqual({ total: MOST_FILES + 500, shown: MOST_FILES });
    expect(universe.stars.some((star) => star.title === 'f0.txt')).toBe(false);
  });

  it('belongs to a folder of his only when it is inside it', () => {
    expect(rootOf('c:/users/someone/documents/a.txt', [DOCS])).toBe(DOCS);
    expect(rootOf('C:\\Users\\someone\\Documents-old\\a.txt', [DOCS])).toBeNull();
    expect(rootOf(`${DOCS}\\School\\a.txt`, [DOCS, `${DOCS}\\School`])).toBe(`${DOCS}\\School`);
  });

  it('is searched by name and by address', () => {
    const universe = buildUniverse(all());
    expect(search(universe, 'essay').map((star) => star.title)).toEqual(['essay.docx']);
    expect(search(universe, 'gmail')[0]?.title).toBe('Gmail');
    expect(search(universe, 'maths.example')[0]?.title).toBe('Maths help');
    expect(search(universe, '  ')).toEqual([]);
  });

  it('knows a file by its ending', () => {
    expect(['PDF', '.docx', 'csv', 'heic', 'mp3', 'ts', 'zip', 'exe', 'weird'].map(kindOfFile)).toEqual(['document', 'document', 'sheet', 'image', 'audio', 'code', 'archive', 'program', 'other']);
  });
});

describe('the Google services', () => {
  it('are each somewhere of Google\u2019s, and listed once', () => {
    expect(new Set(GOOGLE_SERVICES.map((one) => one.name)).size).toBe(GOOGLE_SERVICES.length);
    expect(new Set(GOOGLE_SERVICES.map((one) => one.url)).size).toBe(GOOGLE_SERVICES.length);
    for (const one of GOOGLE_SERVICES) {
      expect(one.url).toMatch(/^https:\/\//);
      expect(hostOf(one.url)).toMatch(/(?:^|\.)(?:google\.com|youtube\.com|blogger\.com)$/);
    }
  });
});

describe('where everything is', () => {
  const many = () => buildUniverse(all({ files: Array.from({ length: 900 }, (_, i) => file(`${DOCS}\\${['', 'School\\', 'School\\Maths\\', 'Work\\', 'Work\\Finch\\'][i % 5]}f${i}.pdf`, i)) }));

  it('nothing is on top of anything else', () => {
    const { placed, families, bounds } = arrange(many());
    const top = families.filter((one) => one.depth === 1);
    for (const a of top) for (const b of top) if (a !== b) expect(Math.hypot(a.mx - b.mx, a.my - b.my)).toBeGreaterThanOrEqual(a.reach + b.reach);
    const things = placed.filter((one) => one.reach === 0);
    let closest = Infinity;
    for (let i = 0; i < things.length; i += 1) for (let j = i + 1; j < things.length; j += 1) closest = Math.min(closest, Math.hypot(things[i]!.x - things[j]!.x, things[i]!.y - things[j]!.y) - things[i]!.r - things[j]!.r);
    expect(closest).toBeGreaterThan(0);
    for (const one of placed) expect(one.x >= bounds.minX && one.x <= bounds.maxX && one.y >= bounds.minY && one.y <= bounds.maxY).toBe(true);
  });

  it('everything in a folder is inside its ring', () => {
    const universe = many();
    const { at, families } = arrange(universe);
    for (const family of families) for (const star of universe.children.get(family.star.id) ?? []) {
      const one = at.get(star.id)!;
      expect(Math.hypot(one.mx - family.mx, one.my - family.my) + Math.max(one.r, one.reach)).toBeLessThanOrEqual(family.reach + 1);
    }
  });

  it('is the same every time, and Victor is near the middle of it', () => {
    const [first, again] = [arrange(many()), arrange(many())];
    expect(again.placed).toEqual(first.placed);
    const { minX, maxX, minY, maxY } = first.bounds;
    expect(Math.abs(minX + maxX) / (maxX - minX)).toBeLessThan(0.45);
    expect(Math.abs(minY + maxY) / (maxY - minY)).toBeLessThan(0.45);
  });

  it('what is under the pointer is what is nearest', () => {
    const { placed, at } = arrange(buildUniverse(all()));
    const nearby = new Nearby(placed);
    const gmail = [...at.values()].find((one) => one.star.title === 'Gmail')!;
    expect(nearby.at(gmail.x + 3, gmail.y, 5)?.star.title).toBe('Gmail');
    expect(nearby.at(1e6, 1e6, 5)).toBeNull();
  });
});

const quiet = () => new Logger('test', { level: 'ERROR', sinks: [] });

describe('reading Chrome', () => {
  function make(options: { library?: () => Promise<ChromeLibrary>; tabs?: () => Promise<readonly string[]>; store?: MemoryKeyValueStore } = {}) {
    let now = 0;
    let wanted = true;
    const library = vi.fn(options.library ?? (async () => CHROME));
    const galaxy = new Galaxy({ library, tabs: options.tabs ?? (async () => ['Inbox']), wanted: () => wanted, store: options.store ?? new MemoryKeyValueStore(), logger: quiet(), now: () => now });
    return { galaxy, library, later: (ms: number) => { now += ms; }, want: (is: boolean) => { wanted = is; } };
  }

  it('is done when it is looked at, and not again at once', async () => {
    const t = make();
    expect(t.library).not.toHaveBeenCalled();
    await Promise.all([t.galaxy.look(), t.galaxy.look()]);
    await t.galaxy.look();
    expect(t.library).toHaveBeenCalledTimes(1);
    expect(t.galaxy.state.tabs).toEqual(['Inbox']);
    await t.galaxy.look(true);
    t.later(120_000);
    await t.galaxy.look();
    expect(t.library).toHaveBeenCalledTimes(3);
  });

  it('is not done when it was turned off, and what was read is let go of', async () => {
    const t = make();
    await t.galaxy.look();
    t.want(false);
    await t.galaxy.look();
    expect(t.galaxy.state).toMatchObject({ chrome: null, tabs: [] });
    expect(t.library).toHaveBeenCalledTimes(1);
  });

  it('goes without what cannot be had', async () => {
    const t = make({ library: async () => { throw new Error('no'); }, tabs: async () => { throw new Error('closed'); } });
    await t.galaxy.look();
    expect(t.galaxy.state).toMatchObject({ chrome: null, tabs: [], reading: false });
  });

  it('remembers what was hidden, and nothing about Chrome', async () => {
    const store = new MemoryKeyValueStore();
    const t = make({ store });
    await t.galaxy.look();
    await t.galaxy.hide(['bookmark:https://news.example/']);
    const next = make({ store });
    await next.galaxy.look();
    expect([...next.galaxy.state.hidden]).toEqual(['bookmark:https://news.example/']);
    await next.galaxy.showAll();
    expect(await store.get('galaxy', 'hidden')).toBeUndefined();
    expect(await store.get('galaxy', 'chrome')).toBeUndefined();
  });

  it('gives a model what matches, and not the rest', async () => {
    const [action] = libraryActions(make().galaxy);
    const found = (await action!.run({ words: 'my maths bookmark' })).message;
    expect(found).toBe('Maths help (bookmark) - https://maths.example/x');
    expect((await action!.run({ words: 'zebra' })).message).toBe('Nothing in Chrome matches that.');
    expect((await action!.run({ words: 'google' })).message).toMatch(/^Gmail \(used\) - https:\/\/mail\.google\.com\/\nContacts - /);
  });
});

describe('deleting files', () => {
  async function make(options: { say?: boolean; left?: ReadonlyArray<readonly [string, string]>; quick?: boolean } = {}) {
    const catalogue = new FileCatalogueStore({ platform: { readFileCatalogue: async () => ({ files: [file(`${DOCS}\\a.txt`), file(`${DOCS}\\b.txt`)], truncated: false }) } as never, roots: () => [DOCS], ignoredDirectories: [] });
    await catalogue.ensure();
    const gone: string[][] = [];
    const asked: string[] = [];
    const registry = new ActionRegistry();
    registry.registerAll(fileActions({ catalogue, open: async () => undefined, recycle: async (paths) => { gone.push([...paths]); const left = options.left ?? []; return { done: paths.filter((path) => !left.some(([one]) => one === path)), left }; } }));
    const permissions = new PermissionManager({ store: new MemoryKeyValueStore(), logger: quiet(), prompter: async () => 'allow' });
    await permissions.load();
    const runner = new ActionRunner({ registry, permissions, logger: quiet(), confirmer: async ({ description }: { description: string }) => { asked.push(description); return options.say ?? true; }, ...(options.quick === true ? { quickActions: () => true } : {}) } as never);
    return { catalogue, gone, asked, remove: (...names: string[]) => runner.run('files.recycle', { paths: names.map((name) => `${DOCS}\\${name}`) }) };
  }

  it('asks first, by name and place, and then they are out of the list', async () => {
    const t = await make();
    const result = await t.remove('a.txt');
    expect(t.asked).toEqual([`Move a.txt, in ${DOCS} to the Recycle Bin.`]);
    expect(result).toMatchObject({ status: 'ok', message: 'a.txt is in the Recycle Bin.' });
    expect(t.catalogue.state.files.map((one) => one.fileName)).toEqual(['b.txt']);
  });

  it('asks every time, with quick actions on as well', async () => {
    const t = await make({ quick: true });
    await t.remove('a.txt');
    await t.remove('b.txt');
    expect(t.asked).toHaveLength(2);
  });

  it('does nothing on a no', async () => {
    const t = await make({ say: false });
    expect((await t.remove('a.txt')).status).not.toBe('ok');
    expect(t.gone).toEqual([]);
    expect(t.catalogue.state.files).toHaveLength(2);
  });

  it('says which stayed, and why, and never that they went', async () => {
    const left = [[`${DOCS}\\b.txt`, 'Another program has it open.']] as const;
    const t = await make({ left });
    expect((await t.remove('a.txt', 'b.txt')).message).toBe('a.txt is in the Recycle Bin. b.txt was not deleted. Another program has it open.');
    expect(t.asked[0]).toContain('Move 2 files to the Recycle Bin:');
    const none = await (await make({ left })).remove('b.txt');
    expect(none.status).not.toBe('ok');
    expect(none.message).toContain('Another program has it open.');
  });
});

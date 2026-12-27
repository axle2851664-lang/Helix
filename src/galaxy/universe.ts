import type { CatalogueFile } from '../platform/PlatformAdapter.js';
import { GOOGLE_SERVICES, hostOf, ownHost } from './google.js';
import { kindOfFile, type Realm, type Star } from './star.js';

/** What the shell reads from Chrome. See `src-tauri/src/chrome.rs`. */
export interface ChromeLibrary {
  readonly why: string;
  readonly profile: string;
  readonly bookmarks: ReadonlyArray<{ title: string; url: string; folder: readonly string[] }>;
  readonly sites: ReadonlyArray<{ host: string; url: string; visits: number; lastMs: number }>;
  readonly downloads: ReadonlyArray<{ path: string; fileName: string; sizeBytes: number; whenMs: number; from: string }>;
  readonly extensions: ReadonlyArray<{ id: string; name: string }>;
  readonly icons: Readonly<Record<string, string>>;
}

export interface Sources {
  readonly files: readonly CatalogueFile[];
  /** The folders he was given, which are what the files hang from. */
  readonly roots: readonly string[];
  readonly chrome: ChromeLibrary | null;
  readonly tabs: readonly string[];
  /** Put out of sight by the person. By id. */
  readonly hidden: ReadonlySet<string>;
  readonly realms: ReadonlySet<Realm>;
}

export interface Universe {
  readonly stars: readonly Star[];
  readonly byId: ReadonlyMap<string, Star>;
  readonly children: ReadonlyMap<string, readonly Star[]>;
  /** Files there are, and files drawn. */
  readonly files: { readonly total: number; readonly shown: number };
}

/** More than this and it is a fog, and slow. The latest are the ones shown. */
export const MOST_FILES = 6_000;
export const SUN = 'sun';

export const clean = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '');
const key = (path: string): string => clean(path).toLowerCase();
const nameOf = (path: string): string => clean(path).split('/').pop() ?? path;
const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1] ?? '';

/** The folder he was given that this is in, the closest where one is in another. */
export function rootOf(path: string, roots: readonly string[]): string | null {
  const at = key(path);
  return [...roots].sort((a, b) => b.length - a.length).find((root) => at.startsWith(`${key(root)}/`)) ?? null;
}

/**
 * Everything, as one tree: Victor in the middle, what belongs to him around
 * him, and what belongs to that around it.
 */
export function buildUniverse(sources: Sources): Universe {
  const byId = new Map<string, Star>();
  const children = new Map<string, Star[]>();
  const push = (star: Star): void => {
    if (byId.has(star.id) || sources.hidden.has(star.id) || star.parent === null || !byId.has(star.parent)) return;
    byId.set(star.id, star);
    const list = children.get(star.parent);
    if (list === undefined) children.set(star.parent, [star]);
    else list.push(star);
  };
  byId.set(SUN, { id: SUN, title: 'Victor', kind: 'sun', realm: 'files', parent: null });

  let shown = 0;
  const catalogued = new Set<string>();
  if (sources.realms.has('files')) {
    const chosen = [...sources.files].sort((a, b) => b.modifiedMs - a.modifiedMs || a.path.localeCompare(b.path)).slice(0, MOST_FILES);
    shown = chosen.length;
    const folder = (path: string, root: string): string => {
      const id = `folder:${key(path)}`;
      if (byId.has(id)) return id;
      const top = key(path) === key(root);
      push({ id, title: nameOf(path), kind: 'folder', realm: 'files', parent: top ? SUN : folder(clean(path).replace(/\/[^/]*$/, ''), root), path });
      return id;
    };
    for (const root of sources.roots) if (chosen.some((file) => rootOf(file.path, sources.roots) === root)) folder(clean(root), root);
    for (const file of chosen) {
      const root = rootOf(file.path, sources.roots);
      if (root === null) continue;
      catalogued.add(key(file.path));
      push({
        id: `file:${key(file.path)}`, title: file.fileName, kind: kindOfFile(file.extension), realm: 'files', path: file.path,
        parent: folder(clean(file.path).replace(/\/[^/]*$/, ''), root), sizeBytes: file.sizeBytes, whenMs: file.modifiedMs,
      });
    }
  }

  const { chrome } = sources;
  const visits = new Map((chrome?.sites ?? []).map((site) => [site.host, site.visits]));
  if (sources.realms.has('chrome')) {
    const hub = (id: string, title: string, note: string) => push({ id, title, kind: 'folder', realm: 'chrome', parent: SUN, note });
    if (sources.tabs.length > 0) {
      hub('chrome:tabs', 'Open tabs', 'Open in Chrome when this was last looked at.');
      sources.tabs.forEach((title, i) => push({ id: `tab:${i}:${title}`, title, kind: 'tab', realm: 'chrome', parent: 'chrome:tabs', tab: title }));
    }
    if (chrome !== null && chrome.bookmarks.length > 0) {
      hub('chrome:bookmarks', 'Bookmarks', 'Saved in Chrome.');
      for (const mark of chrome.bookmarks) {
        let parent = 'chrome:bookmarks';
        // The first is "Bookmarks bar", which is all of them for most people.
        mark.folder.slice(1).forEach((name, depth) => {
          const id = `marks:${mark.folder.slice(0, depth + 2).join('/')}`;
          push({ id, title: name, kind: 'folder', realm: 'chrome', parent });
          parent = id;
        });
        const host = hostOf(mark.url);
        push({ id: `bookmark:${mark.url}`, title: mark.title, kind: 'bookmark', realm: 'chrome', parent, url: mark.url, ...(host === null ? {} : { host }) });
      }
    }
    if (chrome !== null && chrome.sites.length > 0) {
      hub('chrome:sites', 'Sites you visit', 'The ones you go to most. Which pages, and what you searched for, are not read.');
      for (const site of chrome.sites) push({ id: `site:${site.host}`, title: site.host, kind: 'site', realm: 'chrome', parent: 'chrome:sites', url: site.url, host: site.host, visits: site.visits, whenMs: site.lastMs });
    }
    // One that is in his folders is there already, and once is enough.
    const elsewhere = (chrome?.downloads ?? []).filter((one) => !catalogued.has(key(one.path)));
    if (elsewhere.length > 0) {
      hub('chrome:downloads', 'Chrome downloads', 'Downloaded with Chrome, and still where it was put.');
      for (const one of elsewhere) {
        push({ id: `file:${key(one.path)}`, title: one.fileName, kind: kindOfFile(extensionOf(one.fileName)), realm: 'chrome', parent: 'chrome:downloads', path: one.path, sizeBytes: one.sizeBytes, whenMs: one.whenMs, ...(one.from === '' ? {} : { note: `From ${one.from}.` }) });
      }
    }
    if (chrome !== null && chrome.extensions.length > 0) {
      hub('chrome:extensions', 'Extensions', 'Added to Chrome.');
      for (const one of chrome.extensions) push({ id: `extension:${one.id}`, title: one.name, kind: 'extension', realm: 'chrome', parent: 'chrome:extensions', url: `https://chromewebstore.google.com/detail/${one.id}` });
    }
  }

  if (sources.realms.has('google')) {
    push({ id: 'google', title: 'Google', kind: 'folder', realm: 'google', parent: SUN, note: 'Each opens in your own Chrome, where you are signed in.' });
    for (const service of GOOGLE_SERVICES) {
      const group = `google:${service.group}`;
      push({ id: group, title: service.group, kind: 'folder', realm: 'google', parent: 'google' });
      const own = ownHost(service);
      const used = own === null ? undefined : visits.get(own);
      push({
        id: `google:${service.name}:${service.url}`, title: service.name, kind: 'google', realm: 'google', parent: group, url: service.url, note: service.what, colour: service.colour,
        ...(own === null ? {} : { host: own }), ...(used === undefined ? {} : { visits: used }),
      });
    }
  }

  // A folder with nothing left in it is only a word.
  for (const star of [...byId.values()].reverse()) {
    if (star.kind !== 'folder' || (children.get(star.id)?.length ?? 0) > 0) continue;
    byId.delete(star.id);
    const list = star.parent === null ? undefined : children.get(star.parent);
    list?.splice(list.indexOf(star), 1);
  }
  return { stars: [...byId.values()], byId, children, files: { total: sources.files.length, shown } };
}

/** What it is in, outermost first, without the sun. */
export function pathTo(universe: Universe, id: string): readonly Star[] {
  const path: Star[] = [];
  let at = universe.byId.get(id);
  while (at !== undefined && at.id !== SUN) {
    path.unshift(at);
    at = at.parent === null ? undefined : universe.byId.get(at.parent);
  }
  return path;
}

/** Everything that is really something, in it and in what is in it. */
export function countIn(universe: Universe, id: string): number {
  const under = universe.children.get(id) ?? [];
  return under.reduce((sum, star) => sum + (star.kind === 'folder' ? countIn(universe, star.id) : 1), 0);
}

export function search(universe: Universe, words: string, most = 60): readonly Star[] {
  const wanted = words.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
  if (wanted.length === 0) return [];
  const score = (star: Star): number => {
    const title = star.title.toLowerCase();
    if (!wanted.every((word) => title.includes(word) || (star.url?.toLowerCase().includes(word) ?? false))) return 0;
    return (title.startsWith(wanted[0] ?? '') ? 4 : 1) + (star.kind === 'folder' ? 1 : 0) + Math.min(2, (star.visits ?? 0) / 50);
  };
  return universe.stars
    .filter((star) => star.kind !== 'sun')
    .map((star) => ({ star, score: score(star) }))
    .filter((one) => one.score > 0)
    .sort((a, b) => b.score - a.score || (b.star.whenMs ?? 0) - (a.star.whenMs ?? 0) || a.star.title.localeCompare(b.star.title))
    .slice(0, most)
    .map((one) => one.star);
}

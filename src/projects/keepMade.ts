import { VictorError } from '../core/VictorError.js';

type Call = <T>(command: string, args?: unknown, options?: { headers: Record<string, string> }) => Promise<T>;
/** Put something that Victor made where they can get at it. Says where it went. */
export type ToComputer = (name: string, data: Blob) => Promise<string>;
/** Of the folders they gave him, the one that things of this kind are looked for in. */
export function folderFor(name: string, folders: readonly string[]): string | null {
  const last = (path: string) => path.replace(/[\\/]+$/, '').replace(/^.*[\\/]/, '').toLowerCase();
  const wanted = /\.(?:png|jpg|webp|svg)$/i.test(name) ? ['pictures', 'my pictures', 'documents', 'desktop', 'downloads'] : ['3d objects', 'documents', 'my documents', 'desktop', 'downloads'];
  for (const one of wanted) { const found = folders.find((path) => last(path) === one); if (found !== undefined) return found; }
  return folders[0] ?? null;
}
export function toComputer(call: Call | null, folders: () => readonly string[]): ToComputer {
  return async (name, data) => {
    if (call === null) {
      // In a browser, it is the browser that saves things.
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url; link.download = name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return 'your downloads';
    }
    const roots = folders();
    const folder = folderFor(name, roots);
    if (folder === null) throw new VictorError('VALIDATION_FAILED', 'Give me a folder first, in Settings under Folders, and I will save it there.', { technical: 'no vault folders' });
    return call<string>('files_save_made', new Uint8Array(await data.arrayBuffer()), { headers: { 'x-folder': encodeURIComponent(folder), 'x-name': encodeURIComponent(name), 'x-roots': encodeURIComponent(roots.join('\n')) } });
  };
}

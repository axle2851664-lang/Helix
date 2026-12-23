import type { CatalogueFile } from '../platform/PlatformAdapter.js';
import type { VaultEdge, VaultNode } from './VaultGraph.js';

/**
 * The catalogue, drawn as a galaxy.
 *
 * Vice asked for all their files to live in the galaxy. The note graph
 * gets its shape from wikilinks, and catalogued files have none - a PDF
 * does not link to anything. Drawn as they are, fifty thousand files
 * would be fifty thousand unconnected dots: not a galaxy, dust.
 *
 * So the structure comes from the folders, which is the real structure
 * those files already have. Each file joins its folder, each folder
 * joins its parent. Folders with many files become visible hubs, which
 * is exactly what you want to navigate by - "my Documents are over
 * there, and that dense cluster is Pictures".
 *
 * THE CAP IS NOT COSMETIC. Beyond a few thousand nodes the force
 * layout stops settling and the screen becomes a grey mass that is
 * slower to read than a list. Showing fewer, and saying so, is more
 * use than showing everything and rendering it unusable.
 */

export const DEFAULT_FILE_LIMIT = 1500;

export interface FileGraph {
  nodes: VaultNode[];
  edges: VaultEdge[];
  /** How many catalogue files there were in total. */
  total: number;
  /** How many were drawn. Lower than total when the cap applied. */
  shown: number;
}

function parentOf(path: string): string | null {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (cut <= 0) return null;
  return path.slice(0, cut);
}

function folderName(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut < 0 ? path : path.slice(cut + 1) || path;
}

/**
 * Build the graph.
 *
 * Files are taken most-recently-changed first when the cap bites,
 * because a cap that took them alphabetically would show you the
 * beginning of your Documents folder and nothing you have touched.
 */
export function buildFileGraph(
  files: readonly CatalogueFile[],
  limit: number = DEFAULT_FILE_LIMIT,
): FileGraph {
  const chosen = [...files]
    .sort((left, right) => right.modifiedMs - left.modifiedMs || left.path.localeCompare(right.path))
    .slice(0, Math.max(0, limit));

  const nodes = new Map<string, VaultNode>();
  const edges: VaultEdge[] = [];
  const degree = new Map<string, number>();

  const bump = (id: string) => degree.set(id, (degree.get(id) ?? 0) + 1);

  const addFolder = (path: string): void => {
    if (nodes.has(path)) return;
    nodes.set(path, {
      id: path,
      title: folderName(path),
      // Folders borrow the 'project' colour: they are containers, which
      // is the nearest thing the existing palette has. A new type would
      // mean touching every colour map for one shade.
      type: 'project',
      degree: 0,
      missing: false,
    });

    const parent = parentOf(path);
    // Only link to a parent that is itself part of this graph, so the
    // tree stops at the roots rather than climbing to C:\.
    if (parent !== null && nodes.has(parent)) {
      edges.push({ source: path, target: parent, weight: 1 });
      bump(path);
      bump(parent);
    }
  };

  // Folders first, shallowest first, so a parent always exists before
  // its child asks to link to it.
  const folders = new Set<string>();
  for (const file of chosen) {
    let folder = parentOf(file.path);
    while (folder !== null && !folders.has(folder)) {
      folders.add(folder);
      folder = parentOf(folder);
    }
  }
  for (const folder of [...folders].sort((a, b) => a.length - b.length)) {
    addFolder(folder);
  }

  for (const file of chosen) {
    nodes.set(file.path, {
      id: file.path,
      title: file.fileName,
      type: 'document',
      path: file.path,
      sizeBytes: file.sizeBytes,
      degree: 0,
      missing: false,
    });

    const folder = parentOf(file.path);
    if (folder !== null && nodes.has(folder)) {
      edges.push({ source: file.path, target: folder, weight: 1 });
      bump(file.path);
      bump(folder);
    }
  }

  for (const [id, count] of degree) {
    const node = nodes.get(id);
    if (node) node.degree = count;
  }

  return {
    nodes: [...nodes.values()],
    edges,
    total: files.length,
    shown: chosen.length,
  };
}

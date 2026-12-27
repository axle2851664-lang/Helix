/** Everything that can be in the galaxy, and what it looks like there. */

export type Realm = 'files' | 'chrome' | 'google';

export type StarKind =
  | 'sun' | 'folder'
  | 'document' | 'sheet' | 'slides' | 'image' | 'video' | 'audio' | 'code' | 'archive' | 'program' | 'other'
  | 'bookmark' | 'site' | 'tab' | 'extension' | 'google';

export interface Star {
  readonly id: string;
  readonly title: string;
  readonly kind: StarKind;
  readonly realm: Realm;
  /** What it belongs to. Null for the sun alone. */
  readonly parent: string | null;
  /** A file on this computer. */
  readonly path?: string;
  /** A place on the web. */
  readonly url?: string;
  /** Whose picture to draw on it. */
  readonly host?: string;
  /** An open tab, by its title, which is how it is found again. */
  readonly tab?: string;
  readonly sizeBytes?: number;
  readonly whenMs?: number;
  readonly visits?: number;
  /** A line about it, for something that needs one. */
  readonly note?: string;
  /** Its own colour, where it has one that everybody knows. */
  readonly colour?: string;
}

export const COLOURS: Readonly<Record<StarKind, string>> = {
  sun: '#ff3b55', folder: '#ffb0a0',
  document: '#ff5a6e', sheet: '#46d38a', slides: '#ffa03c', image: '#ffd166', video: '#b983ff', audio: '#ff7ad9',
  code: '#4fd6e8', archive: '#a9a2ad', program: '#7f9cff', other: '#d8cfd4',
  bookmark: '#6aa8ff', site: '#8fd0ff', tab: '#ffffff', extension: '#9be37a', google: '#ffffff',
};

export const KIND_NAMES: Readonly<Record<StarKind, string>> = {
  sun: 'Victor', folder: 'Folder', document: 'Document', sheet: 'Spreadsheet', slides: 'Slides', image: 'Picture', video: 'Video',
  audio: 'Sound', code: 'Code', archive: 'Zipped', program: 'Program', other: 'File',
  bookmark: 'Bookmark', site: 'Site you visit', tab: 'Open tab', extension: 'Extension', google: 'Google service',
};

const BY_EXTENSION: ReadonlyArray<readonly [StarKind, string]> = [
  ['document', 'pdf doc docx odt rtf txt md markdown pages epub'],
  ['sheet', 'xls xlsx csv tsv ods numbers'],
  ['slides', 'ppt pptx odp key'],
  ['image', 'png jpg jpeg gif webp heic bmp tif tiff svg raw cr2 nef psd ai ico'],
  ['video', 'mp4 mov mkv avi wmv webm m4v'],
  ['audio', 'mp3 wav flac m4a aac ogg wma opus'],
  ['code', 'js jsx ts tsx py rs go c h cpp cs java kt swift rb php html css scss json xml yml yaml toml sql sh ps1 bat ipynb lua'],
  ['archive', 'zip rar 7z tar gz iso'],
  ['program', 'exe msi apk dmg appx'],
];
const KIND_OF = new Map(BY_EXTENSION.flatMap(([kind, list]) => list.split(' ').map((extension) => [extension, kind] as const)));

export const kindOfFile = (extension: string): StarKind => KIND_OF.get(extension.toLowerCase().replace(/^\./, '')) ?? 'other';

const FOLDERS: Readonly<Record<Realm, string>> = { files: '#ff8f7e', chrome: '#8fb8ff', google: '#d7e3ff' };
export const colourOf = (star: Star): string => star.colour ?? (star.kind === 'folder' ? FOLDERS[star.realm] : COLOURS[star.kind]);

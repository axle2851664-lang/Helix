/**
 * When a picture was taken, and what says so.
 *
 * A camera writes it into the picture, and then it is known. When that is gone, which
 * is what sending a picture through most messengers does to it, what is left is the
 * name of the file, the folder and when the file was last written. Each of those says
 * less than the one before, so which of them it was goes with the answer.
 */
export interface Taken {
  /** As the clock on the wall had it, where it was taken: "2023-06-14T15:30:12". Shorter where less is known: "2023-06-14", "2023-06", "2023". */
  readonly at: string;
  readonly from: 'camera' | 'edited' | 'words' | 'name' | 'folder' | 'file';
  /** Sure, likely, or only a guess. */
  readonly sure: 'sure' | 'likely' | 'guess';
  /** What it goes by, to be said. */
  readonly says: string;
  /** Minutes from Greenwich, where the camera wrote that down too. */
  readonly zone?: number;
}
export interface Facts { readonly taken: Taken | null; readonly camera: string | null; readonly place: readonly [north: number, east: number] | null }
/** Bytes of it, from somewhere on. Fewer at its end. */
export type ReadAt = (from: number, many: number) => Promise<Uint8Array>;

const HEAD = 96 * 1024;
const text = (bytes: Uint8Array) => { let out = ''; for (const b of bytes) out += String.fromCharCode(b); return out; };
const pad = (n: number, to = 2) => String(n).padStart(to, '0');

/* ------------------------------------------------ what the camera wrote ---- */
interface Tags { original?: string; digitised?: string; changed?: string; zone?: string; make?: string; model?: string; place?: readonly [number, number]; gps?: string }

/** TIFF, which is what Exif is, and what the raw files of most cameras are. */
function tiff(b: Uint8Array): Tags {
  if (b.length < 8) return {};
  const little = b[0] === 0x49;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (at: number) => (at + 2 <= b.length ? view.getUint16(at, little) : 0);
  const u32 = (at: number) => (at + 4 <= b.length ? view.getUint32(at, little) : 0);
  const out: Tags = {};
  const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const gps: Record<number, { at: number; many: number }> = {};
  const read = (from: number, which: 'main' | 'exif' | 'gps', deep = 0) => {
    const many = u16(from);
    if (from === 0 || many === 0 || many > 600 || deep > 4) return;
    for (let i = 0; i < many; i += 1) {
      const e = from + 2 + i * 12;
      if (e + 12 > b.length) return;
      const [tag, type, count] = [u16(e), u16(e + 2), u32(e + 4)];
      const long = (size[type] ?? 0) * count;
      const at = long <= 4 ? e + 8 : u32(e + 8);
      const words = () => text(b.subarray(at, Math.min(b.length, at + long))).split('\0')[0]!.trim();
      if (which === 'gps') { gps[tag] = { at, many: count }; continue; }
      if (tag === 0x010f) out.make = words();
      else if (tag === 0x0110) out.model = words();
      else if (tag === 0x0132) out.changed = words();
      else if (tag === 0x8769) read(u32(e + 8), 'exif', deep + 1);
      else if (tag === 0x8825) read(u32(e + 8), 'gps', deep + 1);
      else if (tag === 0x9003) out.original = words();
      else if (tag === 0x9004) out.digitised = words();
      else if (tag === 0x9011 || (tag === 0x9010 && out.zone === undefined)) out.zone = words();
    }
  };
  read(u32(4), 'main');
  const share = (at: number) => { const under = u32(at + 4); return under === 0 ? Number.NaN : u32(at) / under; };
  const degrees = (tag: number, side: number, other: string) => {
    const it = gps[tag];
    if (it === undefined || it.many < 3) return Number.NaN;
    const way = gps[side] === undefined ? '' : String.fromCharCode(b[gps[side]!.at] ?? 0);
    return (share(it.at) + share(it.at + 8) / 60 + (share(it.at + 16) || 0) / 3600) * (way === other ? -1 : 1);
  };
  const [north, east] = [degrees(2, 1, 'S'), degrees(4, 3, 'W')];
  // Nought and nought is the sea off Africa, and what a phone writes that does not know.
  if (Number.isFinite(north) && Number.isFinite(east) && Math.abs(north) <= 90 && Math.abs(east) <= 180 && (north !== 0 || east !== 0)) out.place = [north, east];
  const day = gps[0x1d];
  if (day !== undefined) out.gps = text(b.subarray(day.at, day.at + 10));
  return out;
}
/** Adobe's way of writing the same things down. */
function xmp(words: string): Tags {
  const get = (...names: string[]) => { for (const name of names) { const found = new RegExp(`${name}(?:="([^"]+)"|>([^<]+)<)`).exec(words); const it = found?.[1] ?? found?.[2]; if (it !== undefined) return it; } return undefined; };
  const original = get('exif:DateTimeOriginal', 'photoshop:DateCreated');
  const changed = get('xmp:CreateDate', 'xap:CreateDate');
  return { ...(original === undefined ? {} : { original }), ...(changed === undefined ? {} : { changed }), ...(get('tiff:Model') === undefined ? {} : { model: get('tiff:Model')! }), ...(get('tiff:Make') === undefined ? {} : { make: get('tiff:Make')! }) };
}
const XAP = 'http://ns.adobe.com/xap/1.0/\0';

async function inside(read: ReadAt): Promise<Tags> {
  const head = await read(0, HEAD);
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const part = async (from: number, many: number) => (from + many <= head.length ? head.subarray(from, from + many) : read(from, Math.min(many, 4 * 1024 * 1024)));
  const mark = text(head.subarray(0, 12));
  if (head.length < 12) return {};
  /* ---- JPEG: one piece after another until the picture begins ---- */
  if (head[0] === 0xff && head[1] === 0xd8) {
    let at = 2;
    let all: Tags = {};
    for (let i = 0; i < 60; i += 1) {
      const piece = at + 4 <= head.length ? head.subarray(at, at + 4) : await read(at, 4);
      if (piece.length < 4 || piece[0] !== 0xff || piece[1] === 0xda || piece[1] === 0xd9) break;
      const long = (piece[2]! << 8) + piece[3]!;
      if (piece[1] === 0xe1) {
        const body = await part(at + 4, long - 2);
        const opens = text(body.subarray(0, 29));
        if (opens.startsWith('Exif\0\0')) all = { ...all, ...tiff(body.subarray(6)) };
        else if (opens === XAP) all = { ...xmp(text(body.subarray(29))), ...all };
      }
      at += 2 + long;
    }
    return all;
  }
  /* ---- raw files, and TIFF itself. What is wanted may be anywhere in them ---- */
  if (/^(?:II\*\0|MM\0\*|IIRO|IIU\0)/.test(mark)) return tiff(await read(0, 1024 * 1024));
  /* ---- PNG: a screenshot, more often than not ---- */
  if (mark.startsWith('\x89PNG')) {
    let at = 8;
    let all: Tags = {};
    for (let i = 0; i < 400; i += 1) {
      const piece = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, 8);
      if (piece.length < 8) break;
      const long = new DataView(piece.buffer, piece.byteOffset, 8).getUint32(0);
      const kind = text(piece.subarray(4, 8));
      if (kind === 'IEND') break;
      if (kind === 'eXIf') all = { ...all, ...tiff(await part(at + 8, long)) };
      else if (kind === 'tIME') { const t = await part(at + 8, 7); const v = new DataView(t.buffer, t.byteOffset, 7); all = { changed: `${v.getUint16(0)}:${pad(t[2]!)}:${pad(t[3]!)} ${pad(t[4]!)}:${pad(t[5]!)}:${pad(t[6]!)}`, ...all }; }
      else if (kind === 'tEXt' || kind === 'iTXt') {
        const words = text(await part(at + 8, Math.min(long, 256 * 1024)));
        if (/^Creation Time\0/i.test(words)) all = { changed: words.slice(words.lastIndexOf('\0') + 1), ...all };
        else if (words.startsWith('XML:com.adobe.xmp')) all = { ...xmp(words), ...all };
      }
      at += 12 + long;
    }
    return all;
  }
  /* ---- WebP ---- */
  if (mark.startsWith('RIFF') && mark.slice(8) === 'WEBP') {
    let at = 12;
    let all: Tags = {};
    for (let i = 0; i < 60; i += 1) {
      const piece = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, 8);
      if (piece.length < 8) break;
      const long = new DataView(piece.buffer, piece.byteOffset, 8).getUint32(4, true);
      const kind = text(piece.subarray(0, 4));
      if (kind === 'EXIF') { const body = await part(at + 8, long); all = { ...all, ...tiff(text(body.subarray(0, 6)) === 'Exif\0\0' ? body.subarray(6) : body) }; }
      else if (kind === 'XMP ') all = { ...xmp(text(await part(at + 8, long))), ...all };
      at += 8 + long + (long & 1);
    }
    return all;
  }
  /* ---- an iPhone's HEIC, and AVIF: boxes in boxes, with a list of where each thing is ---- */
  if (mark.slice(4, 8) === 'ftyp') {
    let at = 0;
    for (let i = 0; i < 12; i += 1) {
      const top = at + 16 <= head.length ? head.subarray(at, at + 16) : await read(at, 16);
      if (top.length < 8) break;
      const v = new DataView(top.buffer, top.byteOffset, top.length);
      let long = v.getUint32(0);
      if (long === 1 && top.length >= 16) long = v.getUint32(8) * 2 ** 32 + v.getUint32(12);
      if (text(top.subarray(4, 8)) === 'meta') { const where = exifIn(await part(at, Math.min(long, 1024 * 1024))); if (where === null) return {}; const body = await part(where.from, where.many); const skip = new DataView(body.buffer, body.byteOffset, body.length).getUint32(0) + 4; return tiff(body.subarray(skip)); }
      if (long < 8) break;
      at += long;
    }
    void view;
  }
  return {};
}
/** Where in the file the Exif of a HEIC is, out of its two lists. */
function exifIn(meta: Uint8Array): { from: number; many: number } | null {
  const v = new DataView(meta.buffer, meta.byteOffset, meta.byteLength);
  const boxes = function* (from: number, to: number): Generator<{ kind: string; at: number; end: number }> { let at = from; while (at + 8 <= to) { const long = v.getUint32(at); if (long < 8) return; yield { kind: text(meta.subarray(at + 4, at + 8)), at: at + 8, end: Math.min(to, at + long) }; at += long; } };
  let id: number | null = null;
  let places: { at: number; end: number } | null = null;
  for (const box of boxes(12, meta.length)) {
    if (box.kind === 'iloc') places = box;
    if (box.kind !== 'iinf') continue;
    const version = meta[box.at]!;
    for (const one of boxes(box.at + (version === 0 ? 6 : 8), box.end)) {
      if (one.kind !== 'infe') continue;
      const wide = meta[one.at]! >= 3;
      if (text(meta.subarray(one.at + (wide ? 10 : 8), one.at + (wide ? 14 : 12))) === 'Exif') id = wide ? v.getUint32(one.at + 4) : v.getUint16(one.at + 4);
    }
  }
  if (id === null || places === null) return null;
  const version = meta[places.at]!;
  const sizes = v.getUint16(places.at + 4);
  const [offsets, lengths, base, index] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, version > 0 ? sizes & 15 : 0];
  let at = places.at + 6;
  const num = (size: number) => { const it = size === 4 ? v.getUint32(at) : size === 8 ? v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4) : size === 2 ? v.getUint16(at) : 0; at += size; return it; };
  const many = num(version < 2 ? 2 : 4);
  for (let i = 0; i < many && at + 6 <= places.end; i += 1) {
    const mine = num(version < 2 ? 2 : 4);
    if (version > 0) at += 2;
    at += 2;
    const from = num(base);
    const pieces = num(2);
    for (let p = 0; p < pieces; p += 1) { if (index > 0) at += index; const [off, long] = [num(offsets), num(lengths)]; if (mine === id && p === 0) return { from: from + off, many: long }; }
  }
  return null;
}

/* ------------------------------------------------ and what can be made of it ---- */
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** A day and a time that there has been. Null for anything else. */
function real(now: number, y: number, mo?: number, d?: number, h?: number, mi?: number, s?: number): string | null {
  if (y < 1900 || (mo !== undefined && (mo < 1 || mo > 12)) || (d !== undefined && (d < 1 || d > DAYS[(mo ?? 1) - 1]!)) || (h !== undefined && h > 23) || (mi !== undefined && mi > 59) || (s !== undefined && s > 60)) return null;
  // A day of grace, for a camera on the far side of the world.
  if (Date.UTC(y, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0) > now + 86_400_000) return null;
  return `${pad(y, 4)}${mo === undefined ? '' : `-${pad(mo)}${d === undefined ? '' : `-${pad(d)}${h === undefined ? '' : `T${pad(h)}:${pad(mi ?? 0)}:${pad(Math.min(59, s ?? 0))}`}`}`}`;
}
/** "2023:06:14 15:30:12", and the other ways that it is written. */
function written(words: string | undefined, now: number): { at: string; zone?: number } | null {
  if (words === undefined) return null;
  const it = /^\s*(\d{4})[:/.-](\d{1,2})[:/.-](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?/.exec(words);
  if (it !== null) { const n = (i: number) => (it[i] === undefined ? undefined : Number(it[i])); const at = real(now, n(1)!, n(2), n(3), n(4), n(5), n(6)); const zone = zoneOf(it[7]); return at === null ? null : { at, ...(zone === undefined ? {} : { zone }) }; }
  // As some programs write it into a PNG: "Wed, 14 Jun 2023 15:30:12 +0000".
  const day = /(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/i.exec(words);
  if (day === null) return null;
  const at = real(now, Number(day[3]), MONTHS.indexOf(day[2]!.toLowerCase()) + 1, Number(day[1]), day[4] === undefined ? undefined : Number(day[4]), day[5] === undefined ? undefined : Number(day[5]), day[6] === undefined ? undefined : Number(day[6]));
  return at === null ? null : { at };
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const zoneOf = (words: string | undefined): number | undefined => { if (words === undefined) return undefined; if (words === 'Z') return 0; const it = /^([+-])(\d{2}):?(\d{2})$/.exec(words.trim()); return it === null ? undefined : (it[1] === '-' ? -1 : 1) * (Number(it[2]) * 60 + Number(it[3])); };

/** What the name of a file says, as phones and messengers name them. */
export function fromName(name: string, now = Date.now()): Taken | null {
  const stem = name.replace(/\.[a-z0-9]{2,5}$/i, '');
  const made = (at: string | null, sure: Taken['sure'], says: string): Taken | null => (at === null ? null : { at, from: 'name', sure, says });
  const n = (it: RegExpExecArray, i: number) => Number(it[i]);
  // WhatsApp keeps the day that it was sent, and throws the rest away.
  const wa = /^(?:IMG|VID|STK|AUD)-(\d{4})(\d{2})(\d{2})-WA\d+/i.exec(stem);
  if (wa !== null) return made(real(now, n(wa, 1), n(wa, 2), n(wa, 3)), 'likely', 'The name that WhatsApp gave it. That is the day it was sent, and it may have been taken before.');
  const sent = /^WhatsApp Image (\d{4})-(\d{2})-(\d{2}) at (\d{1,2})\.(\d{2})(?:\.(\d{2}))?(?: ?(AM|PM))?/i.exec(stem);
  if (sent !== null) { const hour = (n(sent, 4) % (sent[7] === undefined ? 24 : 12)) + (/pm/i.test(sent[7] ?? '') ? 12 : 0); return made(real(now, n(sent, 1), n(sent, 2), n(sent, 3), hour, n(sent, 5), Number(sent[6] ?? 0)), 'likely', 'The name that WhatsApp gave it. That is when it was sent, and it may have been taken before.'); }
  const screen = /screen[ _-]?shot|screen[ _-]?recording|^Captura|^Bildschirmfoto/i.test(stem);
  const full = /(?<!\d)(19\d{2}|20\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?:[-_ T.]|(?: at )|(?: um ))+([01]?\d|2[0-3])[-_.: ]?([0-5]\d)[-_.: ]?([0-5]\d)?\d{0,3}(?: ?(AM|PM))?(?!\d)/i.exec(stem);
  if (full !== null) {
    const hour = full[7] === undefined ? n(full, 4) : (n(full, 4) % 12) + (/pm/i.test(full[7]) ? 12 : 0);
    return made(real(now, n(full, 1), n(full, 2), n(full, 3), hour, n(full, 5), Number(full[6] ?? 0)), 'likely', screen ? 'The name that it was given when the screen was captured.' : /^PXL_/i.test(stem) ? 'The name that the phone gave it, which a Pixel writes in Greenwich time.' : 'The name that it was given when it was made.');
  }
  const epoch = /(?:^|[_-])(1[0-9]{9})(\d{3})?(?:$|[_-])/.exec(stem);
  if (epoch !== null) { const at = new Date(n(epoch, 1) * 1_000); return made(real(now, at.getFullYear(), at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes(), at.getSeconds()), 'guess', 'A number in its name that is a time. It is when it was saved, which may be later than when it was taken.'); }
  const day = /(?<!\d)(19\d{2}|20\d{2})([-_. ]?)(0[1-9]|1[0-2])\2(0[1-9]|[12]\d|3[01])(?!\d)/.exec(stem);
  return day === null ? null : made(real(now, n(day, 1), n(day, 3), n(day, 4)), 'likely', 'The day in its name.');
}
/** "2019/2019-07 Italy": as people put them away. */
export function fromFolder(path: string, now = Date.now()): Taken | null {
  for (const one of path.split(/[\\/]/).slice(0, -1).reverse()) {
    const it = /(?<!\d)(19[5-9]\d|20\d{2})(?:[-_. ](0[1-9]|1[0-2])(?:[-_. ](0[1-9]|[12]\d|3[01]))?)?(?!\d)/.exec(one);
    const word = it === null ? null : new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\b`, 'i').exec(one);
    const at = it === null ? null : real(now, Number(it[1]), it[2] !== undefined ? Number(it[2]) : word === null ? undefined : MONTHS.indexOf(word[1]!.toLowerCase()) + 1, it[3] === undefined ? undefined : Number(it[3]));
    if (at !== null) return { at, from: 'folder', sure: 'guess', says: `It is in a folder called \u201c${one}\u201d.` };
  }
  return null;
}
/** A camera that was never told the time begins at the same day as all the others. */
const NEVER_SET = /^(?:1970-01-01|1980-01-0[1-4]|2000-01-01|2001-01-01|2002-12-08|2004-01-01|2005-01-01|2008-01-01|2012-01-01|2015-01-01)T(?:0\d|12:00:0)/;

export async function factsOf(read: ReadAt, name: string, { path = name, modified = null, now = Date.now() }: { path?: string; modified?: number | null; now?: number } = {}): Promise<Facts> {
  const tags = await inside(read).catch((): Tags => ({}));
  const [make, model] = [(tags.make ?? '').replace(/\s+/g, ' '), (tags.model ?? '').replace(/\s+/g, ' ')];
  const camera = model === '' ? make || null : make !== '' && !model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]!) ? `${make} ${model}` : model;
  const original = written(tags.original, now) ?? written(tags.digitised, now);
  const zone = zoneOf(tags.zone) ?? original?.zone;
  const named = fromName(name, now);
  let taken: Taken | null = null;
  if (original !== null) {
    const unset = NEVER_SET.test(original.at);
    taken = { at: original.at, from: 'camera', sure: unset ? 'guess' : 'sure', says: unset ? 'The camera wrote it into the picture, but it is the day that a camera begins at when nobody has set its clock.' : 'The camera wrote it into the picture.', ...(zone === undefined ? {} : { zone }) };
    if (unset && named !== null) taken = named;
  }
  taken ??= named;
  const changed = written(tags.changed, now);
  if (taken === null && changed !== null) taken = { at: changed.at, from: 'edited', sure: 'likely', says: 'Written into the picture when it was made or last changed.' };
  taken ??= fromFolder(path, now);
  if (taken === null && modified !== null && modified > 0) {
    const at = new Date(modified);
    taken = { at: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`, from: 'file', sure: 'guess', says: 'Nothing in it says. This is when the file was last written, so it was taken on that day or before.' };
  }
  return { taken, camera, place: tags.place ?? null };
}
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "14 June 2023 at 15:30". */
export function sayWhen({ at }: Pick<Taken, 'at'>): string {
  const [, y = '', mo, d, h, mi] = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:T(\d{2}):(\d{2}))?/.exec(at) ?? [];
  return `${d === undefined ? '' : `${Number(d)} `}${mo === undefined ? '' : `${NAMES[Number(mo) - 1]} `}${y}${h === undefined ? '' : ` at ${h}:${mi}`}`;
}
export function sayTaken(taken: Taken | null): string {
  if (taken === null) return 'Nothing in it, its name or where it is says when it was taken.';
  const when = sayWhen(taken);
  return `${taken.from === 'file' ? `On or before ${when}` : `${taken.sure === 'sure' ? 'Taken' : taken.sure === 'likely' ? 'Most likely taken' : 'Perhaps taken'} ${/^\d/.test(taken.at) && taken.at.length >= 10 ? 'on' : 'in'} ${when}`}. ${taken.says}`;
}
export const readBlob = (blob: Blob): ReadAt => async (from, many) => new Uint8Array(await blob.slice(from, from + many).arrayBuffer());

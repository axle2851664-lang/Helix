/** A picture as its points: red, green, blue and how solid, one after another. */
export interface Points { readonly wide: number; readonly high: number; readonly data: Uint8ClampedArray<ArrayBuffer> }
/** What is done to it. Nought is nothing, and each goes from -100 to 100, or from 0. */
export interface Edit { readonly light: number; readonly contrast: number; readonly colour: number; readonly warm: number; readonly sharp: number; readonly blur: number; readonly grey: boolean; readonly sepia: boolean; readonly upside: boolean; /** Quarter turns to the right. */ readonly turns: number; readonly flip: boolean; /** How wide it is to be for how high. Null is as it is. */ readonly shape: number | null }
export const NOTHING: Edit = { light: 0, contrast: 0, colour: 0, warm: 0, sharp: 0, blur: 0, grey: false, sepia: false, upside: false, turns: 0, flip: false, shape: null };
export const SHAPED: ReadonlyArray<readonly [name: string, shape: number | null]> = [['As it is', null], ['Square', 1], ['Wide, 16:9', 16 / 9], ['Tall, 9:16', 9 / 16], ['4:3', 4 / 3], ['3:4', 3 / 4]];

/** Turned, flipped and cut to shape, from the middle. */
function placed(from: Points, { turns, flip, shape }: Edit): Points {
  const t = ((turns % 4) + 4) % 4;
  const [w, h] = t % 2 === 1 ? [from.high, from.wide] : [from.wide, from.high];
  const cut = shape === null ? [w, h] : w / h > shape ? [Math.max(1, Math.round(h * shape)), h] : [w, Math.max(1, Math.round(w / shape))];
  const [ox, oy] = [(w - cut[0]!) >> 1, (h - cut[1]!) >> 1];
  const out = new Uint8ClampedArray(cut[0]! * cut[1]! * 4);
  for (let y = 0; y < cut[1]!; y += 1) for (let x = 0; x < cut[0]!; x += 1) {
    let [u, v] = [x + ox, y + oy];
    if (flip) u = w - 1 - u;
    const [sx, sy] = t === 0 ? [u, v] : t === 1 ? [v, from.high - 1 - u] : t === 2 ? [from.wide - 1 - u, from.high - 1 - v] : [from.wide - 1 - v, u];
    const [a, b] = [(sy * from.wide + sx) * 4, (y * cut[0]! + x) * 4];
    out[b] = from.data[a]!; out[b + 1] = from.data[a + 1]!; out[b + 2] = from.data[a + 2]!; out[b + 3] = from.data[a + 3]!;
  }
  return { wide: cut[0]!, high: cut[1]!, data: out };
}
/** Each point the mean of those round it, done along and then down, which comes to the same. */
function softened({ wide, high, data }: Points, r: number): Points {
  const pass = (from: Uint8ClampedArray<ArrayBuffer>, along: boolean) => {
    const out = new Uint8ClampedArray(from.length);
    const [lines, long, step, next] = along ? [high, wide, 4, wide * 4] : [wide, high, wide * 4, 4];
    for (let l = 0; l < lines; l += 1) for (let c = 0; c < 4; c += 1) {
      let sum = 0;
      const at = (i: number) => from[l * next + Math.max(0, Math.min(long - 1, i)) * step + c]!;
      for (let i = -r; i <= r; i += 1) sum += at(i);
      for (let i = 0; i < long; i += 1) { out[l * next + i * step + c] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
    return out;
  };
  let now = data;
  // Three times over is as near to a soft round blur as anybody can see.
  for (let i = 0; i < 3; i += 1) now = pass(pass(now, true), false);
  return { wide, high, data: now };
}
export function edited(from: Points, edit: Edit): Points {
  let it = placed(from, edit);
  const { light, contrast, colour, warm, grey, sepia, upside } = edit;
  if (light !== 0 || contrast !== 0 || colour !== 0 || warm !== 0 || grey || sepia || upside) {
    const out = new Uint8ClampedArray(it.data);
    const [gain, lift, rich] = [contrast >= 0 ? 1 + contrast / 55 : 1 + contrast / 120, light * 1.15, colour >= 0 ? 1 + colour / 60 : 1 + colour / 100];
    for (let i = 0; i < out.length; i += 4) {
      let [r, g, b] = [out[i]!, out[i + 1]!, out[i + 2]!];
      r = (r - 128) * gain + 128 + lift + warm * 0.42; g = (g - 128) * gain + 128 + lift + warm * 0.06; b = (b - 128) * gain + 128 + lift - warm * 0.42;
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (grey || sepia) { r = y; g = y; b = y; if (sepia) { r = y * 1.07 + 18; g = y * 0.94 + 8; b = y * 0.74; } } else if (rich !== 1) { r = y + (r - y) * rich; g = y + (g - y) * rich; b = y + (b - y) * rich; }
      if (upside) { r = 255 - r; g = 255 - g; b = 255 - b; }
      out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
    it = { ...it, data: out };
  }
  if (edit.blur > 0) it = softened(it, Math.max(1, Math.round((edit.blur / 100) * Math.max(it.wide, it.high) * 0.02)));
  if (edit.sharp > 0) {
    const soft = softened(it, Math.max(1, Math.round(Math.max(it.wide, it.high) / 1_200)));
    const out = new Uint8ClampedArray(it.data);
    const by = (edit.sharp / 100) * 1.6;
    for (let i = 0; i < out.length; i += 1) if (i % 4 !== 3) out[i] = it.data[i]! + (it.data[i]! - soft.data[i]!) * by;
    it = { ...it, data: out };
  }
  return it;
}
/** What was asked to be done to a picture, on top of what has been. Null where it is for something else. */
export function askedEdit(text: string, now: Edit): { readonly edit: Edit; readonly said: string } | null {
  const said = text.trim().toLowerCase().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey )?victor[, ]+/, '').replace(/^(?:please |can you |could you |now |and )+/, '').replace(/ please$/, '');
  const IT = '(?:it|this|that|the (?:picture|image|photo|drawing|painting))';
  const is = (form: string) => new RegExp(`^${form}$`).test(said);
  const much = /\b(?:much|a lot|way|far|really|very)\b/.test(said) ? 40 : /\b(?:a bit|a little|slightly|a touch)\b/.test(said) ? 12 : 22;
  const HOW = '(?:(?:much|a lot|way|far|a bit|a little|slightly|a touch|really|very|more|less) )*';
  const set = (given: Partial<Edit>, words: string) => ({ edit: { ...now, ...given }, said: words });
  const up = (n: number, by: number, least = -100) => Math.max(least, Math.min(100, n + by));
  const MAKE = `(?:make|turn|have|get) ${IT} `;
  if (is(`${MAKE}${HOW}(?:brighter|lighter)|brighten ${IT}(?: up)?`)) return set({ light: up(now.light, much) }, 'Brighter.');
  if (is(`${MAKE}${HOW}darker|darken ${IT}`)) return set({ light: up(now.light, -much) }, 'Darker.');
  if (is(`${MAKE}${HOW}(?:warmer)`)) return set({ warm: up(now.warm, much) }, 'Warmer.');
  if (is(`${MAKE}${HOW}(?:cooler|colder)`)) return set({ warm: up(now.warm, -much) }, 'Cooler.');
  if (is(`(?:${MAKE}${HOW}(?:more colou?rful|colou?rful|vivid|vibrant)|(?:more|add) colou?r)`)) return set({ colour: up(now.colour, much) }, 'More colour.');
  if (is(`(?:${MAKE}${HOW}(?:less colou?rful|duller|muted)|less colou?r)`)) return set({ colour: up(now.colour, -much) }, 'Less colour.');
  if (is(`(?:${MAKE})?(?:more|higher|add) contrast(?: to ${IT})?`)) return set({ contrast: up(now.contrast, much) }, 'More contrast.');
  if (is(`(?:${MAKE})?(?:less|lower) contrast`)) return set({ contrast: up(now.contrast, -much) }, 'Less contrast.');
  if (is(`(?:${MAKE}${HOW}sharper|sharpen ${IT})`)) return set({ sharp: up(now.sharp, much * 1.5, 0), blur: 0 }, 'Sharper.');
  if (is(`(?:${MAKE}${HOW}(?:blurr(?:y|ier)|softer)|blur ${IT})`)) return set({ blur: up(now.blur, much * 1.5, 0), sharp: 0 }, 'Softer.');
  if (is(`(?:${MAKE})?(?:in |into )?(?:black and white|b ?& ?w|gr[ae]y ?scale|monochrome)`)) return set({ grey: true, sepia: false }, 'Black and white.');
  if (is(`(?:${MAKE})?(?:in |into )?(?:sepia|look old|old[- ]fashioned)`)) return set({ sepia: true, grey: false }, 'Sepia.');
  if (is(`invert ${IT}|(?:${MAKE})?(?:into )?a negative`)) return set({ upside: !now.upside }, 'Turned inside out.');
  if (is(`rotate ${IT}(?: (?:right|clockwise|90(?: degrees)?))?|turn ${IT} (?:right|clockwise|on its side|round)`)) return set({ turns: now.turns + 1 }, 'Turned.');
  if (is(`(?:rotate|turn) ${IT} (?:left|anti-?clockwise|counter-?clockwise)`)) return set({ turns: now.turns + 3 }, 'Turned.');
  if (is(`(?:rotate|turn) ${IT} (?:upside down|180(?: degrees)?)`)) return set({ turns: now.turns + 2 }, 'Turned over.');
  if (is(`(?:flip|mirror) ${IT}(?: (?:horizontally|over))?`)) return set({ flip: !now.flip }, 'Flipped.');
  const crop = new RegExp(`^(?:crop ${IT}(?: to)?(?: an?)?|${MAKE})(?: ?)(square|wide|widescreen|16:9|tall|portrait|9:16|4:3|3:4)$`).exec(said);
  if (crop !== null) return set({ shape: ({ square: 1, wide: 16 / 9, widescreen: 16 / 9, '16:9': 16 / 9, tall: 9 / 16, portrait: 3 / 4, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4 } as Record<string, number>)[crop[1]!]! }, 'Cut to shape, from the middle.');
  if (is(`(?:undo|reset|start again|put (?:it|everything) back|(?:back to )?(?:the )?original)(?: (?:it|that|everything|the (?:edits?|changes)))?`)) return set(NOTHING, 'As it was.');
  return null;
}

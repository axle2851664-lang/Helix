/**
 * A picture written out as shapes, by a model.
 *
 * It is words from outside, so only what is on these lists is kept, and everything else is
 * left out: nothing that runs, nothing that is fetched, and nothing that points anywhere
 * but to another part of the same picture.
 */
const SHAPES = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'filter', 'fegaussianblur', 'feoffset', 'femerge', 'femergenode', 'feblend', 'fecolormatrix', 'feturbulence', 'fedisplacementmap', 'feflood', 'fecomposite', 'fedropshadow', 'use', 'symbol', 'title']);
const SAYS = new Set(('id class x y x1 y1 x2 y2 cx cy r rx ry fx fy width height d points transform viewbox fill fill-opacity fill-rule clip-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-miterlimit opacity offset stop-color stop-opacity gradientunits gradienttransform spreadmethod patternunits patterncontentunits patterntransform clip-path clippathunits mask maskunits filter filterunits primitiveunits in in2 result stddeviation dx dy operator k1 k2 k3 k4 mode type values basefrequency numoctaves seed stitchtiles scale xchannelselector ychannelselector flood-color flood-opacity font-family font-size font-weight font-style text-anchor letter-spacing dominant-baseline alignment-baseline textlength href preserveaspectratio mix-blend-mode paint-order vector-effect').split(' '));
/** As SVG has them, where that is not all small letters. */
const CASED: Readonly<Record<string, string>> = Object.fromEntries('viewBox linearGradient radialGradient clipPath feGaussianBlur feOffset feMerge feMergeNode feBlend feColorMatrix feTurbulence feDisplacementMap feFlood feComposite feDropShadow gradientUnits gradientTransform spreadMethod patternUnits patternContentUnits patternTransform clipPathUnits maskUnits filterUnits primitiveUnits stdDeviation baseFrequency numOctaves stitchTiles xChannelSelector yChannelSelector textLength preserveAspectRatio'.split(' ').map((one) => [one.toLowerCase(), one]));
export const MOST_SHAPES = 4_000;
const safe = (value: string) => value.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
/** Only what is a picture, or words where there is none in it. */
export function cleanSvg(said: string): { readonly svg: string; readonly wide: number; readonly high: number; readonly title: string | null } | string {
  const from = said.search(/<svg[\s>]/i);
  const to = said.toLowerCase().lastIndexOf('</svg>');
  if (from < 0 || to < from) return 'There was no picture in what came back.';
  const text = said.slice(from, to + 6).replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<[!?][^>]*>/g, '');
  const out: string[] = [];
  const open: string[] = [];
  /** How deep in something that is not kept, with all that is in it. */
  let lost = 0;
  let lostIn = '';
  let [shapes, title]: [number, string | null] = [0, null];
  let box: readonly number[] | null = null;
  for (const hit of text.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g)) {
    const [, end, tag_ = '', rest = '', self, words] = hit;
    if (words !== undefined) { const inside = open.at(-1); if (lost === 0 && (inside === 'text' || inside === 'tspan' || inside === 'title') && words.trim() !== '') { out.push(safe(words)); if (inside === 'title') title ??= words.trim().slice(0, 60); } continue; }
    const tag = tag_.toLowerCase();
    if (lost > 0) { if (tag === lostIn) lost += end === '/' ? -1 : self === '/' ? 0 : 1; continue; }
    if (!SHAPES.has(tag)) { if (end !== '/' && self !== '/') { lost = 1; lostIn = tag; } continue; }
    if (end === '/') { const at = open.lastIndexOf(tag); if (at < 0) continue; while (open.length > at) out.push(`</${CASED[open.at(-1)!] ?? open.at(-1)!}>`), open.pop(); continue; }
    if (tag === 'svg' && open.length > 0) { if (self !== '/') { lost = 1; lostIn = tag; } continue; }
    if ((shapes += 1) > MOST_SHAPES) return 'It was in more pieces than I can draw.';
    const given: string[] = [];
    for (const one of rest.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const name = one[1]!.toLowerCase().replace(/^xlink:/, '');
      const value = (one[2] ?? one[3] ?? '').trim();
      if (!SAYS.has(name) || value.length > 60_000 || /javascript:|data:|expression\s*\(|@import/i.test(value)) continue;
      if (name === 'href' ? !/^#[\w-]+$/.test(value) : /url\s*\(/i.test(value) && !/^url\(\s*['"]?#[\w-]+['"]?\s*\)$/i.test(value)) continue;
      if (tag === 'svg' && name === 'viewbox') { const n = value.split(/[\s,]+/).map(Number); if (n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0) box = n; continue; }
      if (tag === 'svg' && (name === 'width' || name === 'height')) { if (box === null && name === 'width') box = [0, 0, parseFloat(value), parseFloat(/height\s*=\s*["']([\d.]+)/i.exec(rest)?.[1] ?? value)]; continue; }
      given.push(`${CASED[name] ?? name}="${safe(value)}"`);
    }
    if (tag === 'svg') { const b: readonly number[] = box !== null && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0 ? box : [0, 0, 1_024, 1_024]; box = b; given.unshift('xmlns="http://www.w3.org/2000/svg"', `viewBox="${b.join(' ')}"`); }
    out.push(`<${CASED[tag] ?? tag}${given.length > 0 ? ` ${given.join(' ')}` : ''}${self === '/' ? '/' : ''}>`);
    if (self !== '/') open.push(tag);
  }
  while (open.length > 0) out.push(`</${CASED[open.at(-1)!] ?? open.at(-1)!}>`), open.pop();
  if (shapes < 3) return 'There was nothing in the picture that came back.';
  const [, , w, h] = box ?? [0, 0, 1_024, 1_024];
  const by = 1_024 / Math.max(w!, h!);
  const [wide, high] = [Math.max(16, Math.round(w! * by)), Math.max(16, Math.round(h! * by))];
  return { svg: out.join('').replace('<svg ', `<svg width="${wide}" height="${high}" `), wide, high, title };
}
export const DRAW = `You are an illustrator who draws in SVG. Answer with one complete <svg> element and nothing else, no explanation and no code fence.
Use viewBox="0 0 1024 1024" unless another shape suits it better. Begin with <title> of a few words. Fill the whole picture: a background, light and shadow, and depth. Use gradients, layered shapes, curves and soft filters, and a considered set of colours. Group what belongs together. Draw everything from shapes: no scripts, no styles, no images, no links, no foreignObject. Use presentation attributes and not style or class. At most 400 shapes.
Draw nothing sexual, and no real person. If that is asked for, answer with one sentence that says you will not.`;

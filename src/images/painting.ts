/** What a picture from Mistral costs, as its price list had it in January 2027: a hundred dollars for a thousand. */
export const PRICE = 'about 10 US cents';
export const paintAsk = (model: string, what: string) => ({ model, messages: [{ role: 'user', content: `Generate one image, and nothing else: ${what}` }], tools: [{ type: 'image_generation' }] });
export type Painted = { readonly id: string } | { readonly url: string } | { readonly data: string };
/**
 * Where the picture is, in what came back. Mistral's pages show it in more than one place:
 * as a file with a number, or as an address, among one message or several. Whatever of
 * those is there is taken. Null where there is none.
 */
export function pictureIn(it: unknown, deep = 0): Painted | null {
  if (deep > 9 || it === null || typeof it !== 'object') return null;
  const one = it as Record<string, unknown>;
  const id = one['file_id'];
  if (typeof id === 'string' && /^[\w-]{6,80}$/.test(id)) return { id };
  const image = one['image_url'];
  const url = typeof image === 'string' ? image : typeof image === 'object' && image !== null ? (image as Record<string, unknown>)['url'] : undefined;
  if (typeof url === 'string') { if (/^https:\/\//.test(url)) return { url }; if (/^data:image\/(?:png|jpeg|webp);base64,/.test(url)) return { data: url }; }
  for (const each of Array.isArray(it) ? it : Object.values(one)) { const found = pictureIn(each, deep + 1); if (found !== null) return found; }
  return null;
}
/** What it said instead, where it would not. */
export function wordsIn(it: unknown, deep = 0): string | null {
  if (deep > 9 || it === null || typeof it !== 'object') return null;
  const { content, text } = it as { content?: unknown; text?: unknown };
  if (typeof content === 'string' && content.trim() !== '') return content.trim().slice(0, 400);
  if (typeof text === 'string' && text.trim() !== '') return text.trim().slice(0, 400);
  for (const each of Array.isArray(it) ? it : Object.values(it)) { const found = wordsIn(each, deep + 1); if (found !== null) return found; }
  return null;
}

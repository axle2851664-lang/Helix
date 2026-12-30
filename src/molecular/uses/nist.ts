import type { WebTransport } from '../../web/types.js';
import type { Fact } from '../pubchem.js';

/** Measured values from the NIST Chemistry WebBook, which has them with who measured each. */
const AT = 'https://webbook.nist.gov/cgi/cbook.cgi';
const plain = (html: string) => html.replace(/<sub>(.*?)<\/sub>/gi, '$1').replace(/<[^>]*>/g, ' ').replace(/&deg;/g, '\u00b0').replace(/&#177;|&plusmn;/g, '\u00b1').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
const KINDS: ReadonlyArray<readonly [string, string]> = [['Tboil', 'Boiling Point'], ['Tfus', 'Melting Point'], ['Tc', 'Critical temperature']];
export function readNist(html: string, url: string): Fact[] {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) => [...(row[1] ?? '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => plain(cell[1] ?? '')));
  const source = { origin: 'experiment' as const, name: 'NIST Chemistry WebBook', url };
  return KINDS.flatMap(([symbol, what]) => {
    const values = rows.filter((row) => row[0]?.replace(/ /g, '') === symbol).map((row) => ({ value: Number(/\d+(?:\.\d+)?/.exec(row[1] ?? '')?.[0]), unit: row[2] ?? '' })).filter((one) => Number.isFinite(one.value) && one.unit.startsWith('K')).map((one) => one.value).sort((a, b) => a - b);
    const middle = values[Math.floor(values.length / 2)];
    return middle === undefined ? [] : [{ what, value: `${(middle - 273.15).toFixed(1).replace('-', '\u2212')} \u00b0C (${middle} K${values.length > 1 ? `, the middle of ${values.length} measurements` : ''})`, source }];
  });
}
export async function nist(transport: WebTransport, by: { readonly inchikey?: string | null; readonly name: string }): Promise<Fact[]> {
  const url = `${AT}?${new URLSearchParams({ ...(by.inchikey == null ? { Name: by.name } : { InChI: by.inchikey }), Units: 'SI', Mask: '4' }).toString()}`;
  const { status, body } = await transport.fetch(url);
  return status !== 200 || /Name Not Found|not found in/i.test(body) ? [] : readNist(body, url);
}

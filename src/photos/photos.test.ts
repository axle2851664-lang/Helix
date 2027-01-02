import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { Logger } from '../core/Logger.js';
import { conversation } from '../core/talkHarness.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { VisionDesk } from '../vision/VisionDesk.js';
import { Album, readUnderstood, spanIn, whenOf, type Eyes } from './Album.js';
import { nearest, sayPlace } from './near.js';
import { askedPhotos, PhotoDesk } from './PhotoDesk.js';
import { factsOf, fromFolder, fromName, readBlob, sayTaken, sayWhen, type ReadAt } from './taken.js';

const NOW = Date.UTC(2027, 0, 2, 12);
const ascii = (text: string) => [...text].map((one) => one.charCodeAt(0));
const be = (n: number, many: number) => Array.from({ length: many }, (_, i) => Math.floor(n / 256 ** (many - 1 - i)) % 256);
const le = (n: number, many: number) => be(n, many).reverse();
/** As a camera writes it: a first list, and a second with the day in it, and one for where. */
function exif({ when, zone, make = 'Apple', model = 'iPhone 14 Pro', place, little = true, changed }: { when?: string; zone?: string; make?: string; model?: string; place?: readonly [number, number]; little?: boolean; changed?: string }): number[] {
  const num = little ? le : be;
  const lists: Array<Array<[tag: number, type: number, count: number, data: number[]]>> = [[[0x010f, 2, make.length + 1, [...ascii(make), 0]], [0x0110, 2, model.length + 1, [...ascii(model), 0]]], [], []];
  if (changed !== undefined) lists[0]!.push([0x0132, 2, 20, [...ascii(changed), 0]]);
  if (when !== undefined) lists[1]!.push([0x9003, 2, 20, [...ascii(when), 0]]);
  if (zone !== undefined) lists[1]!.push([0x9011, 2, 7, [...ascii(zone), 0]]);
  const sixty = (v: number) => [Math.floor(v), Math.floor((v * 60) % 60), Math.round(((v * 3600) % 60) * 100)].flatMap((n, i) => [...num(n, 4), ...num(i === 2 ? 100 : 1, 4)]);
  if (place !== undefined) lists[2]!.push([1, 2, 2, [...ascii(place[0] < 0 ? 'S' : 'N'), 0, 0, 0]], [2, 5, 3, sixty(Math.abs(place[0]))], [3, 2, 2, [...ascii(place[1] < 0 ? 'W' : 'E'), 0, 0, 0]], [4, 5, 3, sixty(Math.abs(place[1]))]);
  const sizes = lists.map((one, i) => 2 + (one.length + (i === 0 ? 2 : 0)) * 12 + 4);
  const starts = [8, 8 + sizes[0]!, 8 + sizes[0]! + sizes[1]!];
  let data = 8 + sizes.reduce((a, b) => a + b, 0);
  lists[0]!.push([0x8769, 4, 1, num(starts[1]!, 4)], [0x8825, 4, 1, num(starts[2]!, 4)]);
  const tail: number[] = [];
  const body = lists.flatMap((one) => [...num(one.length, 2), ...one.flatMap(([tag, type, count, bytes]) => { const head = [...num(tag, 2), ...num(type, 2), ...num(count, 4)]; if (bytes.length <= 4) return [...head, ...bytes, ...new Array<number>(4 - bytes.length).fill(0)]; tail.push(...bytes); const at = data; data += bytes.length; return [...head, ...num(at, 4)]; }), 0, 0, 0, 0]);
  return [...ascii(little ? 'II' : 'MM'), ...num(42, 2), ...num(8, 4), ...body, ...tail];
}
const jpeg = (tags: number[], before: number[] = []) => Uint8Array.from([0xff, 0xd8, ...before, 0xff, 0xe1, ...be(tags.length + 8, 2), ...ascii('Exif\0\0'), ...tags, 0xff, 0xda, 0, 2, 1, 2, 3]);
const box = (kind: string, ...body: number[][]) => { const all = body.flat(); return [...be(all.length + 8, 4), ...ascii(kind), ...all]; };
/** An iPhone's own kind, with what it knows at the far end of the file. */
function heic(tags: number[], far = 200_000): Uint8Array {
  const item = [...be(6, 4), ...ascii('Exif\0\0'), ...tags];
  const make = (at: number) => [...box('ftyp', ascii('heic'), [0, 0, 0, 0], ascii('mif1heic')), ...box('meta', [0, 0, 0, 0], box('hdlr', new Array<number>(24).fill(0)), box('iinf', [0, 0, 0, 0], be(2, 2), box('infe', [2, 0, 0, 0], be(1, 2), [0, 0], ascii('hvc1'), [0]), box('infe', [2, 0, 0, 0], be(2, 2), [0, 0], ascii('Exif'), [0])), box('iloc', [1, 0, 0, 0], [0x44, 0x00], be(2, 2), be(1, 2), be(0, 2), be(0, 2), be(1, 2), be(900, 4), be(5, 4), be(2, 2), be(0, 2), be(0, 2), be(1, 2), be(at, 4), be(item.length, 4)))];
  const head = make(0).length;
  return Uint8Array.from([...make(head + far), ...new Array<number>(far).fill(7), ...item]);
}
const from = (bytes: Uint8Array): ReadAt => async (at, many) => bytes.subarray(at, at + many);
const facts = (bytes: Uint8Array, name = 'IMG_0001.JPG', more = {}) => factsOf(from(bytes), name, { now: NOW, ...more });

describe('when a picture was taken', () => {
  it('is read from what the camera wrote, whichever way round it writes', async () => {
    for (const little of [true, false]) {
      const it_ = await facts(jpeg(exif({ when: '2023:06:14 15:30:12', zone: '+02:00', place: [41.39, 2.17], little }), [0xff, 0xe0, 0, 4, 1, 2]));
      expect(it_.taken).toMatchObject({ at: '2023-06-14T15:30:12', from: 'camera', sure: 'sure', zone: 120 });
      expect(it_.camera).toBe('Apple iPhone 14 Pro'); expect(it_.place![0]).toBeCloseTo(41.39, 3); expect(it_.place![1]).toBeCloseTo(2.17, 3);
      expect(sayTaken(it_.taken)).toBe('Taken on 14 June 2023 at 15:30. The camera wrote it into the picture.');
    }
  });
  it('is found in an iPhone\u2019s own kind, though it is at the far end', async () => { let asked = 0; const bytes = heic(exif({ when: '2024:08:01 19:02:03', place: [-33.86, 151.21] })); const read: ReadAt = async (at, many) => { asked += 1; return bytes.subarray(at, at + many); }; const it_ = await factsOf(read, 'IMG_2201.HEIC', { now: NOW }); expect(it_.taken).toMatchObject({ at: '2024-08-01T19:02:03', sure: 'sure' }); expect(it_.place![0]).toBeCloseTo(-33.86, 2); expect(asked).toBeLessThan(6); });
  it('is taken from the name where the camera\u2019s own words are gone', () => {
    const say = (name: string) => { const it_ = fromName(name, NOW); return it_ === null ? null : [it_.at, it_.sure]; };
    expect(say('IMG_20230614_153012.jpg')).toEqual(['2023-06-14T15:30:12', 'likely']); expect(say('PXL_20230614_153012345.jpg')).toEqual(['2023-06-14T15:30:12', 'likely']); expect(say('20230614_153012.jpg')).toEqual(['2023-06-14T15:30:12', 'likely']);
    expect(say('IMG-20220803-WA0007.jpg')).toEqual(['2022-08-03', 'likely']); expect(fromName('IMG-20220803-WA0007.jpg', NOW)!.says).toMatch(/day it was sent/); expect(say('WhatsApp Image 2022-08-03 at 7.15.09 PM.jpeg')).toEqual(['2022-08-03T19:15:09', 'likely']);
    expect(say('Screenshot 2024-02-09 181500.png')).toEqual(['2024-02-09T18:15:00', 'likely']); expect(say('Screenshot_20240209-181500_Chrome.jpg')).toEqual(['2024-02-09T18:15:00', 'likely']); expect(say('photo_2023-06-14_15-30-12.jpg')).toEqual(['2023-06-14T15:30:12', 'likely']); expect(say('2023-06-14 15.30.12.jpg')).toEqual(['2023-06-14T15:30:12', 'likely']); expect(say('Birthday 2016-05-21.jpg')).toEqual(['2016-05-21', 'likely']);
    for (const name of ['DSC_0099.JPG', 'IMG_0412.HEIC', '12345678.jpg', 'scan 1300 x 2000.jpg', 'IMG_20231314.jpg', '20291231_101010.jpg', 'order-20011999.png', 'image (3).png']) expect(say(name), name).toBeNull();
  });
  it('says which of the weaker things it goes by, and how little that is', async () => {
    const plain = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0, 0, 0, 0, 0]);
    expect((await facts(plain, 'a.jpg', { path: 'C:\\Pictures\\2019\\2019-07 Italy\\a.jpg' })).taken).toMatchObject({ at: '2019-07', from: 'folder', sure: 'guess' }); expect(fromFolder('D:/Photos/Summer August 2016/x.jpg', NOW)!.at).toBe('2016-08');
    const file = (await facts(plain, 'a.jpg', { path: 'C:\\Pictures\\a.jpg', modified: Date.UTC(2020, 4, 5, 12) })).taken; expect(file).toMatchObject({ at: '2020-05-05', from: 'file', sure: 'guess' }); expect(sayTaken(file)).toMatch(/^On or before 5 May 2020\./);
    expect((await facts(plain, 'a.jpg')).taken).toBeNull(); expect(sayTaken(null)).toMatch(/Nothing in it/);
  });
  it('does not believe a clock that nobody set, or a day to come', async () => { expect((await facts(jpeg(exif({ when: '2000:01:01 00:00:07' })))).taken).toMatchObject({ sure: 'guess', says: expect.stringMatching(/nobody has set its clock/) }); expect((await facts(jpeg(exif({ when: '2000:01:01 00:00:07' })), 'IMG_20180102_101112.jpg')).taken).toMatchObject({ at: '2018-01-02T10:11:12', from: 'name' }); expect((await facts(jpeg(exif({ when: '2031:01:01 10:00:00' })))).taken).toBeNull(); expect((await facts(jpeg(exif({ when: '0000:00:00 00:00:00' })))).taken).toBeNull(); });
  it('comes to no harm from what is cut short or is nonsense', async () => { const whole = jpeg(exif({ when: '2023:06:14 15:30:12', place: [1, 1] })); for (let i = 0; i < whole.length; i += 3) await expect(facts(whole.subarray(0, i))).resolves.toBeDefined(); let seed = 9; const any = Uint8Array.from({ length: 400 }, () => (seed = (seed * 75 + 74) % 65_537) & 255); for (const head of [[0xff, 0xd8], ascii('II*\0'), ascii('\x89PNG\r\n\x1a\n'), ascii('RIFF0000WEBP'), [0, 0, 0, 24, ...ascii('ftypheic')]]) await expect(facts(Uint8Array.from([...head, ...any]))).resolves.toBeDefined(); });
  it('says a time as it is said', () => { expect(['2023-06-14T15:30:12', '2023-06-14', '2023-06', '2023'].map((at) => sayWhen({ at }))).toEqual(['14 June 2023 at 15:30', '14 June 2023', 'June 2023', '2023']); });
  it('names the nearest large place without asking anybody', () => { expect(nearest([41.39, 2.17])!.name).toBe('Barcelona'); expect(sayPlace([41.39, 2.17])).toBe('in or by Barcelona (41.390\u00b0 N, 2.170\u00b0 E)'); expect(sayPlace([0, -30])).toMatch(/^at 0\.000/); expect(sayPlace([-33.86, 151.21])).toMatch(/Sydney/); });
});
describe('a time that is named', () => {
  const at = (text: string) => { const { span, rest } = spanIn(text, new Date(2027, 0, 2)); return span === null ? null : [span.from, span.to, rest.replace(/\s+/g, ' ').trim()]; };
  it.each([['beach june 2023', '2023-06-01', '2023-06-30', 'beach'], ['dogs last summer', '2026-06-01', '2026-08-31', 'dogs'], ['2019', '2019-01-01', '2019-12-31', ''], ['from 14 June 2023', '2023-06-14', '2023-06-14', ''], ['on june 14th, 2023', '2023-06-14', '2023-06-14', ''], ['christmas 2022', '2022-12-20', '2022-12-31', ''], ['yesterday', '2027-01-01', '2027-01-01', ''], ['the 1990s', '1990-01-01', '1999-12-31', 'the'], ['in december', '2026-12-01', '2026-12-31', ''], ['last year', '2026-01-01', '2026-12-31', ''], ['last month', '2026-12-01', '2026-12-31', ''], ['before 2010', '0000', '2009-12-31', ''], ['from 2015 to 2017', '2015-01-01', '2017-12-31', ''], ['winter 2024', '2024-12-01', '2025-02-28', ''], ['in the last 3 days', '2026-12-30', '2027-01-02', '']] as const)('%s', (text, a, b, rest) => expect(at(text)).toEqual([a, b, rest]));
  it('is not found where there is none', () => { for (const text of ['the beach', 'a march band', 'may be a dog', 'fall leaves']) expect(at(text), text).toBeNull(); });
});

const logger = new Logger('test', { level: 'ERROR', sinks: [] });
const ANSWER = '```json\n{"says":"Two dogs run on a beach.","tags":["dogs","Beach","sea"],"words":"NO SWIMMING","printed":null,"era":null}\n```';
function house({ answer = () => ANSWER, agree = true }: { answer?: (name: string) => string; agree?: boolean } = {}) {
  const files: Record<string, { bytes: Uint8Array; modified: number }> = {
    'C:/P/IMG_1.jpg': { bytes: jpeg(exif({ when: '2023:06:14 15:30:12', place: [41.39, 2.17] })), modified: 1 }, 'C:/P/IMG_2.heic': { bytes: heic(exif({ when: '2024:08:01 19:02:03' })), modified: 2 }, 'C:/P/IMG-20220803-WA0007.jpg': { bytes: Uint8Array.from([0xff, 0xd8, 0xff, 0xda]), modified: 3 }, 'C:/P/old/scan.jpg': { bytes: Uint8Array.from([0xff, 0xd8, 0xff, 0xda]), modified: Date.UTC(2015, 1, 3, 12) },
  };
  const store = new MemoryKeyValueStore();
  let read = 0;
  const sent: string[] = [];
  const asked: number[] = [];
  const eyes: Eyes = { heads: async (paths, each) => { read += paths.length; return paths.map((one) => files[one]!.bytes.subarray(0, each)); }, part: async (path, at, many) => files[path]!.bytes.subarray(at, at + many), small: async (path) => new Blob([path], { type: 'image/jpeg' }) };
  const vision = new VisionDesk({ prepare: async (file) => ({ address: `data:${await file.text()}`, width: 1, height: 1, bytes: 1 }), who: async () => ({ looker: { model: 'm', name: 'Mistral', provider: 'mistral', local: false } }), agree: async () => 'Not agreed to.', look: async (_, messages) => { const image = messages.at(-1)!.images![0]!; sent.push(image); return answer(image); }, still: async () => new Blob(), cameraOn: () => false });
  const album = () => new Album({ eyes, store, logger, vision: () => vision, now: () => NOW, files: async () => [...Object.entries(files).map(([path, one]) => ({ path, fileName: path.split('/').pop()!, extension: path.split('.').pop()!, sizeBytes: 50_000, modifiedMs: one.modified })), { path: 'C:/P/icon.png', fileName: 'icon.png', extension: 'png', sizeBytes: 900, modifiedMs: 1 }, { path: 'C:/P/a.pdf', fileName: 'a.pdf', extension: 'pdf', sizeBytes: 90_000, modifiedMs: 1 }] });
  const bus = new EventBus();
  const wanted: string[] = [];
  bus.on('PHOTOS_WANTED', ({ words }) => wanted.push(words));
  const desk = (of: Album) => new PhotoDesk(of, bus, async (many) => { asked.push(many); return agree ? true : 'All right. I have sent none of them, so I have not looked.'; });
  return { files, album, desk, vision, sent, asked, wanted, reads: () => read };
}
describe('all of their pictures', () => {
  it('are found, dated and kept, and only what changed is read again', async () => {
    const it_ = house(); const first = it_.album(); expect(await first.scan()).toBe(4); expect(first.state.photos.map((one) => one.name)).toEqual(['IMG_2.heic', 'IMG_1.jpg', 'IMG-20220803-WA0007.jpg', 'scan.jpg']); expect(it_.reads()).toBe(4); expect(it_.sent).toEqual([]);
    const next = it_.album(); await next.ready; expect(next.state.photos).toHaveLength(4); it_.files['C:/P/IMG_1.jpg']!.modified = 9; await next.scan(); expect(it_.reads()).toBe(5); delete it_.files['C:/P/old/scan.jpg']; await next.scan(); expect(next.state.photos).toHaveLength(3);
  });
  it('are looked at once it is agreed to, and can then be found by what is in them', async () => {
    const it_ = house({ answer: (name) => (name.includes('IMG_2') ? '{"says":"A birthday cake.","tags":["cake"],"words":"","printed":null,"era":null}' : name.includes('scan') ? '{"says":"A family by a car.","tags":["family","car"],"words":"AUG 78","printed":"1978-08","era":"1970s"}' : ANSWER) }); const album = it_.album(); await album.scan(); const desk = it_.desk(album);
    expect(await desk.answer('find my photos of dogs', false)).toMatch(/found no pictures of dog\. I have not looked at what is in 4 of them/);
    let after = ''; expect(await desk.answer('understand all my pictures', false, (text) => { after = text; })).toMatch(/looking at 4 of them now/); await new Promise((done) => { setTimeout(done, 20); }); expect(it_.asked).toEqual([4]); expect(it_.sent).toHaveLength(4); expect(after).toMatch(/looked at 4 of your pictures/);
    expect(await desk.answer('find my photos of dogs', false)).toMatch(/2 pictures of dog/); expect(await desk.answer('show me my pictures of the beach from june 2023', false)).toMatch(/One picture of beach from June 2023: \*\*IMG_1\.jpg\*\* Taken on 14 June 2023 at 15:30.*Barcelona.*Two dogs run/);
    const old = album.state.photos.find((one) => one.name === 'scan.jpg')!; expect(whenOf(old)).toMatchObject({ at: '1978-08', from: 'words' }); expect(album.state.photos.at(-1)).toBe(old); expect(await desk.answer('show my oldest photo', false)).toMatch(/scan\.jpg\*\* Most likely taken in August 1978\. It is printed in the picture/);
    const next = it_.album(); await next.ready; expect(next.find('cake').photos).toHaveLength(1);
  });
  it('are not sent where it is not agreed to', async () => { const it_ = house({ agree: false }); const album = it_.album(); await album.scan(); expect(await it_.desk(album).answer('understand my photos', false)).toMatch(/sent none of them/); expect(it_.sent).toEqual([]); });
  it('stops at three in a row that do not work, and says why', async () => { let many = 0; const it_ = house({ answer: () => { many += 1; throw new Error('The key was refused.'); } }); const album = it_.album(); await album.scan(); const { done, why } = await album.understand(album.state.photos); expect(done).toBe(0); expect(why).toMatch(/key was refused/); expect(many).toBeLessThanOrEqual(3); expect(album.state.trouble).toMatch(/could not look at them/); expect(album.state.looking).toBeNull(); });
  it('reads an answer however it is wrapped, and none that it cannot', () => { expect(readUnderstood(ANSWER, 'M', 1)).toMatchObject({ says: 'Two dogs run on a beach.', tags: ['dogs', 'beach', 'sea'], words: 'NO SWIMMING', printed: null }); expect(readUnderstood('A plain sentence.', 'M', 1)!.says).toBe('A plain sentence.'); expect(readUnderstood('{"says": ', 'M', 1)).toBeNull(); expect(readUnderstood('{"says":"x","printed":"tomorrow"}', 'M', 1)!.printed).toBeNull(); });
});
describe('asked for in words', () => {
  it.each([['scan my photos', { do: 'scan' }], ['Can you scan all my pictures and find what date they were taken', { do: 'scan' }], ['scan the images on my computer', { do: 'scan' }], ['when was IMG_0412.jpg taken', { do: 'when', name: 'IMG_0412.jpg' }], ['show me my photos from june 2023', { do: 'find', words: 'from june 2023', end: null }], ['find my pictures of the beach', { do: 'find', words: 'of the beach', end: null }], ['show my oldest photo', { do: 'find', words: '', end: 'oldest' }], ['what is the latest picture i took', { do: 'find', end: 'newest' }], ['understand my pictures from last month', { do: 'understand', words: 'from last month' }], ['describe all my photos', { do: 'understand' }], ['do i have any pictures of my dog', { do: 'find' }], ['which photos did i take in italy', null]] as const)('%s', (text, want) => { const it_ = askedPhotos(text); if (want === null) return; expect(it_).toMatchObject(want); });
  it.each(['find pictures of cats', 'search the web for pictures of spider silk', 'what is in this picture', 'generate an image of a dog', 'delete my photos', 'send my photos to Ann', 'show me a picture of Mars', 'open photoshop', 'scan for viruses', 'find a photo of the Eiffel tower online', 'describe the picture', 'look at this photo'])('%s is for others', (text) => expect(askedPhotos(text)).toBeNull());
  it('answers in a conversation, and for a picture that is shown', async () => {
    const it_ = house(); const album = it_.album(); const t = await conversation(() => ({ text: 'From the model.' }), { photos: it_.desk(album), vision: it_.vision });
    expect((await t.say('scan my photos')).text).toMatch(/I found \*\*4 pictures\*\*\. They go from 3 August 2022 to 1 August 2024[\s\S]*wrote down when it took 2 of them/); expect((await t.say('when was IMG_1.jpg taken?')).text).toMatch(/14 June 2023 at 15:30/); expect(it_.sent).toEqual([]);
    const picture = await it_.vision.add(new Blob([jpeg(exif({ when: '2023:06:14 15:30:12', place: [41.39, 2.17] })) as Uint8Array<ArrayBuffer>]), 'x.jpg'); const shown = await t.say('When was this taken?', false, picture.id); expect(shown.text).toMatch(/Taken on 14 June 2023 at 15:30.*iPhone 14 Pro/); expect((await t.say('where was it taken', false, picture.id)).text).toMatch(/Barcelona/); expect(it_.sent).toEqual([]);
  });
  it('is fine where a picture says nothing', async () => { const { vision } = house(); const one = await vision.add(new Blob(['x']), 'a.jpg'); expect((await vision.ask(one.id, 'what date was this picture taken')).text).toMatch(/Nothing in it, its name/); });
});
it('reads what another program wrote', async () => {
  const { existsSync, readFileSync } = await import('node:fs'); const at = process.env.PICS; if (at === undefined || !existsSync(at)) return;
  const say = async (name: string) => { const it_ = await factsOf(readBlob(new Blob([readFileSync(`${at}/${name}`)])), name, { now: NOW }); return [it_.taken?.at, it_.taken?.from, it_.camera, it_.place?.map((v) => Math.round(v * 100) / 100)]; };
  const all = await Promise.all(['IMG_0412.jpg', 'DSC_0099.jpg', 'edited.webp', 'p.png', 't.tiff', 'scan001.jpg', 'holiday.jpg'].map(say)); console.error(JSON.stringify(all));
  expect(all).toEqual([['2023-06-14T15:30:12', 'camera', 'Apple iPhone 14 Pro', [41.39, 2.17]], ['2019-12-25T09:05:00', 'camera', 'NIKON D750', undefined], ['2021-03-02T08:00:01', 'camera', 'Google Pixel 6', undefined], ['2020-07-07T07:07:07', 'camera', 'Apple iPhone 14 Pro', undefined], [undefined, undefined, 'Apple iPhone 14 Pro', undefined], ['2018-05-05T10:00:00', 'edited', 'EPSON Perfection V39', undefined], [undefined, undefined, null, undefined]]);
});

import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { askedEdit, edited, NOTHING, type Points } from './edit.js';
import { PaintDesk, type PaintOptions } from './PaintDesk.js';
import { paintAsk, pictureIn, wordsIn } from './painting.js';
import { cleanSvg } from './svg.js';

const DRAWN = '<svg viewBox="0 0 800 400"><title>A lighthouse</title><defs><linearGradient id="sky"><stop offset="0" stop-color="#102"/></linearGradient></defs><rect width="800" height="400" fill="url(#sky)"/><circle cx="40" cy="40" r="20" fill="#ffc"/></svg>';
describe('a drawing from a model', () => {
  it('is kept as it was, and made a good size', () => {
    const it_ = cleanSvg(`Here you are:\n\`\`\`svg\n${DRAWN}\n\`\`\``);
    if (typeof it_ === 'string') throw new Error(it_);
    expect(it_).toMatchObject({ wide: 1_024, high: 512, title: 'A lighthouse' });
    expect(it_.svg).toContain('<linearGradient id="sky">');
    expect(it_.svg).toContain('fill="url(#sky)"');
    expect(it_.svg).toMatch(/^<svg width="1024" height="512" xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 800 400">/);
  });
  it.each([
    '<script>alert(1)</script>', '<SCRIPT >alert(1)</SCRIPT >', '<circle r="5" onload="alert(1)"/>', '<a href="https://x.example"><circle r="4"/></a>', '<image href="https://x.example/a.png"/>', '<use href="https://x.example/a.svg#a"/>', '<foreignObject><body onload="x"></body></foreignObject>', '<style>@import url(https://x.example)</style>', '<rect fill="url(https://x.example/a)"/>', '<animate attributeName="href" values="javascript:alert(1)"/>', '<set attributeName="onmouseover" to="alert(1)"/>', '<rect style="background:url(https://x.example)"/>', '<rect fill=\'url("javascript:alert(1)")\'/>', '<!--<script>--><script>alert(1)</script>', '<svg onload="alert(1)"><rect/></svg>', '<text>&lt;script&gt;alert(1)</text>', '<use xlink:href="data:image/svg+xml,<svg onload=alert(1)>"/>',
  ])('loses %s', (bad) => { const it_ = cleanSvg(DRAWN.replace('<circle', `${bad}<circle`)); if (typeof it_ === 'string') throw new Error(it_); expect(it_.svg).not.toMatch(/<script|onload|onmouse|x\.example|javascript:|<style|style=|foreignObject|<image|<animate|<set|@import/i); expect(it_.svg).toContain('<circle cx="40"'); expect((it_.svg.match(/<[a-z]/gi) ?? []).length - (it_.svg.match(/\/>|<\//g) ?? []).length).toBe(0); });
  it('says when there is none in it', () => { expect(cleanSvg('I will not draw that.')).toMatch(/no picture/); expect(cleanSvg('<svg></svg>')).toMatch(/nothing in/); expect(cleanSvg(`<svg>${'<rect/>'.repeat(5_000)}</svg>`)).toMatch(/more pieces/); });
  it('closes what was left open', () => { const it_ = cleanSvg('<svg viewBox="0 0 10 10"><g><rect width="1" height="1"/><circle r="1"/></svg>'); expect(typeof it_ === 'string' ? it_ : it_.svg).toMatch(/<\/g><\/svg>$/); });
});

const two: Points = { wide: 2, high: 1, data: Uint8ClampedArray.from([200, 100, 50, 255, 10, 20, 30, 255]) };
describe('changing a picture', () => {
  it('leaves it alone where nothing was asked', () => { expect([...edited(two, NOTHING).data]).toEqual([...two.data]); });
  it('turns it to the right, and four times is none', () => { const once = edited(two, { ...NOTHING, turns: 1 }); expect([once.wide, once.high]).toEqual([1, 2]); expect([...once.data.slice(0, 3)]).toEqual([200, 100, 50]); const back = edited(two, { ...NOTHING, turns: 3 }); expect([...back.data.slice(0, 3)]).toEqual([10, 20, 30]); expect([...edited(two, { ...NOTHING, turns: 4 }).data]).toEqual([...two.data]); });
  it('flips, and takes the colour out', () => { expect([...edited(two, { ...NOTHING, flip: true }).data.slice(0, 3)]).toEqual([10, 20, 30]); const g = edited(two, { ...NOTHING, grey: true }).data; expect(g[0]).toBe(g[1]); expect(g[1]).toBe(g[2]); expect(g[0]).toBeCloseTo(0.2126 * 200 + 0.7152 * 100 + 0.0722 * 50, -0.5); });
  it('makes it lighter and darker, and never less solid', () => { expect(edited(two, { ...NOTHING, light: 20 }).data[4]).toBeGreaterThan(10); expect(edited(two, { ...NOTHING, light: -20 }).data[0]).toBeLessThan(200); for (const e of [{ light: 90 }, { blur: 80 }, { sharp: 80 }, { contrast: -80 }]) expect(edited(two, { ...NOTHING, ...e }).data[3]).toBe(255); });
  it('cuts it square from the middle', () => { const wide: Points = { wide: 4, high: 2, data: Uint8ClampedArray.from({ length: 32 }, (_, i) => ((i >> 2) % 4) * 10) }; const it_ = edited(wide, { ...NOTHING, shape: 1 }); expect([it_.wide, it_.high]).toEqual([2, 2]); expect(it_.data[0]).toBe(10); });
  it('softens and sharpens without moving its edges', () => { const line: Points = { wide: 40, high: 1, data: Uint8ClampedArray.from({ length: 160 }, (_, i) => (i % 4 === 3 ? 255 : i < 80 ? 50 : 200)) }; const soft = edited(line, { ...NOTHING, blur: 100 }).data; expect(soft[19 * 4]).toBeGreaterThan(50); expect(soft[0]).toBe(50); const sharp = edited(line, { ...NOTHING, sharp: 100 }).data; expect(sharp[19 * 4]).toBeLessThan(50); expect(sharp[20 * 4]).toBeGreaterThan(200); });
  it('hears it in words', () => {
    for (const [said, given] of [['make it brighter', { light: 22 }], ['make it a lot darker', { light: -40 }], ['black and white', { grey: true }], ['crop it square', { shape: 1 }], ['make it square', { shape: 1 }], ['rotate it', { turns: 1 }], ['turn it left', { turns: 3 }], ['flip it', { flip: true }], ['sharpen it', { sharp: 33 }], ['more contrast', { contrast: 22 }], ['make it a bit warmer', { warm: 12 }]] as const) expect(askedEdit(said, NOTHING)?.edit, said).toMatchObject(given);
    expect(askedEdit('undo', { ...NOTHING, grey: true })?.edit).toEqual(NOTHING);
    for (const said of ['make it rain', 'add a cat', 'what time is it', 'make a note', 'turn it off']) expect(askedEdit(said, NOTHING), said).toBeNull();
  });
});

describe('a painting, from what Mistral answers', () => {
  it('is found wherever its pages say that it might be', () => {
    expect(pictureIn({ choices: [{ messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Here' }, { type: 'image_url', image_url: 'https://files.mistral.ai/generated/abc' }] }] }] })).toEqual({ url: 'https://files.mistral.ai/generated/abc' });
    expect(pictureIn({ choices: [{ message: { content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] } }] })).toEqual({ data: 'data:image/png;base64,AAAA' });
    expect(pictureIn({ outputs: [{ type: 'tool.execution', name: 'image_generation' }, { type: 'message.output', content: [{ type: 'tool_file', tool: 'image_generation', file_id: '933c5b5a-1c47-4cdd-84f6-f32526bd161b', file_type: 'png' }] }] })).toEqual({ id: '933c5b5a-1c47-4cdd-84f6-f32526bd161b' });
    for (const none of [null, {}, { choices: [{ message: { content: 'No.' } }] }, { image_url: 'http://x.example/a' }, { file_id: '../../secret' }]) expect(pictureIn(none)).toBeNull();
    expect(wordsIn({ choices: [{ message: { content: 'I cannot paint that.' } }] })).toBe('I cannot paint that.');
    expect(paintAsk('m', 'a cat')).toMatchObject({ model: 'm', tools: [{ type: 'image_generation' }] });
  });
});

const look = { points: async () => two, png: async () => new Blob(['png'], { type: 'image/png' }) };
const desk = (given: Partial<PaintOptions> = {}, answers: readonly string[] = [DRAWN]) => {
  const kept: string[] = []; const opened: string[] = []; const asked: string[] = []; let n = 0;
  const bus = new EventBus(); bus.on('WORKSPACE_REQUESTED', ({ workspace }) => opened.push(workspace));
  const shelf = { keep: async ({ name }: { name: string }) => { kept.push(name); return { asset: { fileName: name }, project: { name: 'Pictures' } }; }, projects: async () => [], files: async () => [] };
  return { it: new PaintDesk({ bus, shelf: shelf as never, toComputer: async (name) => `C:\\Pictures\\${name}`, look, paint: null, think: async (_, words) => { asked.push(words); return answers[Math.min(n++, answers.length - 1)]!; }, ...given }), kept, opened, asked };
};
const painter = (given: Partial<NonNullable<PaintOptions['paint']>> = {}) => { const log: string[] = []; return { log, paint: { ready: () => null, models: () => ['flash', 'large'], agree: async () => { log.push('asked'); return true as const; }, ask: async (body: unknown) => { const { model } = body as { model: string }; log.push(model); if (model === 'flash') throw new Error('Mistral answered 400: tools not supported'); return { choices: [{ message: { content: [{ type: 'tool_file', file_id: 'abcdef123' }] } }] }; }, fetch: async () => { log.push('fetched'); return new Blob(['x'], { type: 'image/png' }); }, ...given } }; };
describe('making pictures', () => {
  it('draws one, keeps it, and says what it is and is not', async () => { const { it: one, kept, opened, asked } = desk(); const said = await one.answer('draw a picture of a lighthouse at night'); expect(said).toMatch(/\*\*Lighthouse at night\*\*. I drew it from shapes.*10 US cents.*I ask each time/); expect(kept).toEqual(['Lighthouse at night.svg']); expect(opened).toEqual(['image-generation']); expect(asked).toEqual(['Draw this: a lighthouse at night']); });
  it('asks once more where there was no picture, and passes on a refusal', async () => { expect(await desk({}, ['oh', DRAWN]).it.answer('draw a picture of a cat')).toMatch(/Cat/); const no = desk({}, ['I will not draw that.']); expect(await no.it.answer('draw a picture of a cat')).toBe('I will not draw that.'); expect(no.kept).toEqual([]); expect(no.it.now).toBeNull(); expect(no.it.busy).toBeNull(); });
  it('paints only after asking, and goes on to a model that can', async () => { const { log, paint } = painter(); const { it: one, kept } = desk({ paint }); expect(await one.answer('make a realistic photo of a fox')).toMatch(/\*\*Fox\*\*, painted by Mistral/); expect(log).toEqual(['asked', 'flash', 'large', 'fetched']); expect(kept).toEqual(['Fox.png']); });
  it('spends nothing where they said no', async () => { const { log, paint } = painter({ agree: async () => 'All right. Nothing was painted, and nothing was spent.' }); expect(await desk({ paint }).it.answer('paint a picture of a fox')).toMatch(/nothing was spent/); expect(log).toEqual([]); });
  it('does not go on to another model, and pay twice, where the first one made something', async () => { const { log, paint } = painter({ ask: async (body) => { log.push((body as { model: string }).model); return { choices: [{ message: { content: 'I cannot make that.' } }] }; } }); expect(await desk({ paint }).it.answer('paint a picture of a fox')).toBe('I cannot make that.'); expect(log).toEqual(['asked', 'flash']); });
  it('draws it instead while painting is off, and says so', async () => { const { log, paint } = painter({ ready: () => 'Painting costs money, so it is off.' }); expect(await desk({ paint }).it.answer('paint a picture of a fox')).toMatch(/drew it from shapes.*not like a photograph.*it is off/); expect(log).toEqual([]); });
  it('changes and saves the one that is open, and only then', async () => { const { it: one } = desk(); expect(one.matches('make it brighter')).toBe(false); await one.answer('draw a picture of a cat'); one.showing = true; expect(await one.answer('make it brighter')).toBe('Brighter.'); expect(await one.answer('save it to my computer')).toBe('Saved to C:\\Pictures\\Cat.png.'); });
  it('says what it cannot do to a picture', async () => { expect(await desk().it.answer('edit this photo')).toMatch(/cannot put things in it or take them out/); });
  it('leaves everything else alone', () => { for (const said of ['show me pictures of cats', 'create a note', 'draw up a plan', 'what is the weather']) expect(desk().it.matches(said), said).toBe(false); });
});

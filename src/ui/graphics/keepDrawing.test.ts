import { describe, expect, it } from 'vitest';
import { keepDrawing } from './keepDrawing.js';

/** A card that can be taken away, and a clock that goes when it is told to. */
function bench({ broken = () => false }: { broken?: (tries: number) => boolean } = {}) {
  let clock = 0;
  let waiting: Array<{ at: number; what: () => void }> = [];
  const canvases: Array<EventTarget & { gone: boolean; remove(): void }> = [];
  const log = { made: [] as boolean[], open: 0, ready: 0, gone: 0, failed: [] as string[] };
  const seen = { hidden: false };
  const stop = keepDrawing({
    canvas: () => { const one = Object.assign(new EventTarget(), { gone: false, remove() { one.gone = true; } }); canvases.push(one); return one as unknown as HTMLCanvasElement; },
    make: (_, light) => { log.made.push(light); if (broken(log.made.length)) throw new Error('No card.'); log.open += 1; return { dispose: () => { log.open -= 1; } }; },
    ready: () => { log.ready += 1; }, gone: () => { log.gone += 1; }, failed: (why) => log.failed.push(why),
    hidden: () => seen.hidden, now: () => clock, later: (what, ms) => { const one = { at: clock + ms, what }; waiting.push(one); return () => { waiting = waiting.filter((other) => other !== one); }; },
  });
  const pass = (ms: number) => { const end = clock + ms; for (;;) { const next = waiting.filter((one) => one.at <= end).sort((a, b) => a.at - b.at)[0]; if (next === undefined) break; waiting = waiting.filter((one) => one !== next); clock = next.at; next.what(); } clock = end; };
  const lose = () => canvases.at(-1)!.dispatchEvent(new Event('webglcontextlost'));
  return { log, canvases, stop, pass, lose, seen, waiting: () => waiting.length };
}

describe('a picture that the graphics card may drop', () => {
  it('comes back by itself on a new canvas', () => {
    const t = bench();
    t.lose();
    expect([t.log.gone, t.log.open, t.canvases[0]!.gone]).toEqual([1, 0, true]);
    t.pass(300);
    expect([t.log.ready, t.log.open, t.canvases.length]).toEqual([2, 1, 2]);
    expect(t.log.failed).toEqual([]);
  });
  it('asks for less when it is dropped again, and only then says that it cannot', () => {
    const t = bench();
    for (let i = 0; i < 4; i += 1) { t.lose(); t.pass(9_000); }
    expect(t.log.made).toEqual([false, false, true, true, true]);
    expect(t.log.failed).toEqual([]);
    t.lose();
    expect(t.log.failed).toHaveLength(1);
    expect(t.log.failed[0]).toContain('keeps dropping the picture');
    expect([t.log.open, t.waiting()]).toEqual([0, 0]);
  });
  it('does not hold an old loss against it', () => {
    const t = bench();
    for (let i = 0; i < 12; i += 1) { t.lose(); t.pass(3 * 60_000); }
    expect(t.log.failed).toEqual([]);
    expect(t.log.made.every((light) => !light)).toBe(true);
  });
  it('tries again when the driver is not back yet, but not where there never was a card', () => {
    const t = bench({ broken: (tries) => tries === 2 || tries === 3 });
    t.lose();
    t.pass(5_000);
    expect([t.log.open, t.log.failed.length]).toEqual([1, 0]);
    expect(bench({ broken: () => true }).log.failed).toEqual(['No card.']);
  });
  it('waits while nobody can see it', () => {
    const t = bench();
    t.seen.hidden = true;
    t.lose();
    t.pass(30 * 60_000);
    expect([t.log.open, t.log.failed.length]).toEqual([0, 0]);
    t.seen.hidden = false;
    t.pass(1_500);
    expect(t.log.open).toBe(1);
  });
  it('gives the card back when it is put away, and does not take that for a loss', () => {
    const t = bench();
    t.stop();
    t.lose();
    t.pass(60_000);
    expect([t.log.open, t.log.gone, t.canvases.length, t.canvases[0]!.gone]).toEqual([0, 0, 1, true]);
    const again = bench();
    again.lose();
    again.stop();
    again.pass(60_000);
    expect(again.canvases).toHaveLength(1);
  });
});

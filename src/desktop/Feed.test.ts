import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeWindow } from './describe.js';
import { drawn, Feed, QUICKEST, SLOWEST } from './Feed.js';
import type { DesktopPort, Element, OpenWindow, Shown } from './port.js';

const shot = (over: Partial<Shown> = {}): Shown => ({ image: 'aGk=', mark: 'a', changed: true, width: 1, height: 1, covered: 0, why: '', ...over });

describe('the live view', () => {
  let frame: ReturnType<typeof vi.fn>;
  let release: ReturnType<typeof vi.fn>;
  let waiting: { work: () => void; ms: number } | null;
  let easy: boolean;
  let feed: Feed;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const next = async () => { const due = waiting; waiting = null; due?.work(); await settle(); };

  beforeEach(() => {
    frame = vi.fn(async () => shot());
    release = vi.fn(async () => {});
    waiting = null;
    easy = false;
    feed = new Feed({
      port: { frame, release } as unknown as DesktopPort, hide: async () => ['bank.exe'], easy: () => easy,
      later: (work, ms) => (waiting = { work, ms }), cancel: () => (waiting = null),
    });
  });

  it('looks at nothing until it is opened', async () => {
    await settle();
    expect(frame).not.toHaveBeenCalled();
    expect(feed.state.open).toBe(false);
  });

  it('watches a part that was chosen, and then all of it again', async () => {
    feed.open({ kind: 'window', window: 7 });
    feed.choose();
    expect(feed.state.choosing).toBe(true);
    feed.part({ x: 10, y: 20, width: 300, height: 200 });
    await settle();
    expect(feed.state).toMatchObject({ choosing: false, target: { kind: 'region', x: 10, y: 20, width: 300, height: 200 }, from: { kind: 'window', window: 7 } });
    // The applications that are never looked at are left out of a part too.
    expect(frame).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'region', x: 10 }), expect.any(Number), '', ['bank.exe']);
    feed.choose();
    expect(feed.state).toMatchObject({ choosing: true, target: { kind: 'window', window: 7 }, from: null });
    feed.part({ x: 1, y: 2, width: 30, height: 20 });
    feed.whole();
    expect(feed.state).toMatchObject({ target: { kind: 'window', window: 7 }, from: null });
    feed.close();
    expect(feed.state).toMatchObject({ open: false, from: null, choosing: false });
  });

  it('knows where on the screen a box was drawn', () => {
    const picture = { x: 100, y: 50, width: 800, height: 450 };
    const second = { x: 1920, y: -200, width: 3200, height: 1800 };
    expect(drawn({ x: 300, y: 150 }, { x: 500, y: 250 }, picture, second)).toEqual({ x: 2720, y: 200, width: 800, height: 400 });
    // Drawn from the other corner, and over the edge.
    expect(drawn({ x: 500, y: 250 }, { x: 300, y: 150 }, picture, second)).toEqual({ x: 2720, y: 200, width: 800, height: 400 });
    expect(drawn({ x: 0, y: 0 }, { x: 2000, y: 2000 }, picture, second)).toEqual(second);
    expect(drawn({ x: 300, y: 150 }, { x: 301, y: 151 }, picture, second)).toBeNull();
    expect(drawn({ x: 0, y: 100 }, { x: 50, y: 300 }, picture, second)).toBeNull();
  });

  it('shows what changed, and slows down while nothing does', async () => {
    feed.open();
    await settle();
    expect(feed.state.picture).toBe('data:image/jpeg;base64,aGk=');
    expect(waiting?.ms).toBe(QUICKEST);
    frame.mockResolvedValue(shot({ changed: false, image: '' }));
    for (let i = 0; i < 12; i += 1) await next();
    expect(waiting?.ms).toBe(SLOWEST);
    // The picture stays; only the asking slows.
    expect(feed.state.picture).not.toBeNull();
    frame.mockResolvedValue(shot({ mark: 'b' }));
    await next();
    expect(waiting?.ms).toBe(QUICKEST);
  });

  it('eases right off during a game', async () => {
    easy = true;
    feed.open();
    await settle();
    expect(waiting?.ms).toBeGreaterThan(SLOWEST);
  });

  it('stops, lets go, and keeps no picture', async () => {
    feed.open();
    await settle();
    feed.close();
    expect(feed.state).toMatchObject({ open: false, picture: null });
    expect(waiting).toBeNull();
    expect(release).toHaveBeenCalledOnce();
    const looks = frame.mock.calls.length;
    await next();
    expect(frame.mock.calls.length).toBe(looks);
  });

  it('throws away a picture that arrives after it was closed', async () => {
    let arrive: (shown: Shown) => void = () => {};
    frame.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    feed.open();
    await settle();
    feed.close();
    arrive(shot());
    await settle();
    expect(feed.state.picture).toBeNull();
    expect(waiting).toBeNull();
  });

  it('pauses without closing, and passes on what may never be shown', async () => {
    feed.open({ kind: 'window', window: 7 });
    await settle();
    expect(frame).toHaveBeenCalledWith({ kind: 'window', window: 7 }, 1280, '', ['bank.exe']);
    feed.pause();
    expect(feed.state).toMatchObject({ open: true, paused: true });
    expect(waiting).toBeNull();
    feed.resume();
    await settle();
    expect(waiting).not.toBeNull();
  });

  it('says why there is nothing to see', async () => {
    frame.mockResolvedValue(shot({ image: '', why: 'That is one of the applications I never look at.' }));
    feed.open();
    await settle();
    expect(feed.state).toMatchObject({ picture: null, why: expect.stringContaining('never look') });
  });
});

describe('describing the screen', () => {
  const win = (over: Partial<OpenWindow>): OpenWindow => ({
    id: 1, title: 'YouTube - Google Chrome', app: 'chrome.exe', pid: 1, x: 0, y: 0, width: 9, height: 9, state: 'restored', monitor: 1, responding: true, ...over,
  });
  const heading = { role: 'heading', name: 'Recommended' } as Element;

  it('says what it is, where, and what is over it', () => {
    expect(describeWindow(win({}), { elements: [heading], more: false, dialogs: ['Save As'] }, 'https://www.youtube.com/', 6, [win({ app: 'discord.exe', title: 'x' }), win({ app: 'spotify.exe', state: 'minimised' })])).toBe(
      'You are using Google Chrome, showing "YouTube" at youtube.com, with 6 tabs open. A box is open over it: "Save As". It is headed "Recommended". Also open: Discord',
    );
  });

  it('says when an application has stopped, and invents nothing about it', () => {
    expect(describeWindow(win({ app: 'photoshop.exe', title: 'poster.psd', responding: false }), null, null, 0, [])).toBe(
      'You are using Photoshop, showing "poster.psd". Photoshop has stopped responding',
    );
  });
});

import { GroundWork, type Ask } from './groundWork.js';

/** Hills, houses and streets are worked out here, so that the window never waits for them. One at a time and in the order they were asked for. */
const work = new GroundWork();
let last: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Ask>) => { last = last.then(async () => { const [told, given] = await work.do(data); (self as unknown as { postMessage(told: unknown, given: Transferable[]): void }).postMessage(told, given); }); };

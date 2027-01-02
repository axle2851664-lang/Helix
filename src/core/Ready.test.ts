import { describe, expect, it } from 'vitest';
import { Ready } from './Ready.js';

const made = (more: Partial<ConstructorParameters<typeof Ready>[0]> = {}) => { const done: string[] = []; let now = 0; const it2 = new Ready({ invoke: async (command, args) => { done.push(args === undefined ? command : `${command} ${String(args['provider'])}`); return null; }, service: () => 'mistral', searches: () => true, now: () => now, ...more }); return { it: it2, done, later: (ms: number) => { now += ms; } }; };
describe('getting ready while it is typed', () => {
  it('opens the line at the first letter, and not again at each', () => { const t = made(); t.it.for('h'); t.it.for('he'); t.it.for('hello'); expect(t.done).toEqual(['inference_warm mistral']); t.later(80_000); t.it.for('hello again'); expect(t.done).toHaveLength(2); });
  it('makes a window to search in only for what may have to be looked up', () => { const t = made(); t.it.for('hello there'); expect(t.done).not.toContain('browser_warm'); t.it.for('who won the'); t.it.for('who won the match'); expect(t.done.filter((one) => one === 'browser_warm')).toHaveLength(1); });
  it('on a call anything may be asked', () => { const t = made(); t.it.for(null); expect(t.done).toEqual(['inference_warm mistral', 'browser_warm']); });
  it('asks nobody for a model on this computer, and makes no window when another service searches', () => { const t = made({ service: () => null, searches: () => false }); t.it.for('who won the match'); expect(t.done).toEqual([]); });
  it('does nothing for nothing, in a browser, or while a game is played', () => { const empty = made(); empty.it.for('  '); expect(empty.done).toEqual([]); made({ invoke: null }).it.for('who won'); const game = made({ still: () => true }); game.it.for('who won the match'); expect(game.done).toEqual([]); });
  it('a shell that cannot is no trouble', () => { const t = new Ready({ invoke: async () => { throw new Error('no such command'); }, service: () => 'mistral', searches: () => true }); expect(() => t.for('who won the match')).not.toThrow(); });
});

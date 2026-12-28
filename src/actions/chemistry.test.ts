import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { Lab } from '../molecular/Lab.js';
import { chemistryActions } from './chemistry.js';

const off = { unavailableReason: () => 'no internet here', fetch: () => Promise.reject(new Error('no')) };
function made() {
  const bus = new EventBus();
  const opened: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => opened.push(workspace));
  const lab = new Lab(off);
  const all = new Map(chemistryActions({ lab, bus }).map((one) => [one.id, one]));
  return { lab, opened, run: (id: string, name: string) => all.get(id)?.run({ name }) };
}
describe('chemistry, asked for', () => {
  it('is shown, and explained from facts that say where they are from', async () => {
    const { lab, opened, run } = made();
    const got = await run('chemistry.show', 'water');
    expect(opened).toEqual(['molecular']);
    expect(lab.state.subject?.title).toBe('Water');
    expect(got?.message).toContain('bent, 2 lone pairs');
    expect(got?.message).toContain('Polar');
    expect(got?.message).toContain('Never give a procedure');
  });
  it('is looked up without opening anything', async () => {
    const { lab, opened, run } = made();
    expect((await run('chemistry.facts', 'neon'))?.message).toContain('outer shell is full');
    expect(opened).toEqual([]);
    expect(lab.state.subject).toBeNull();
  });
  it('opens nothing for what it could not find', async () => {
    const { opened, run } = made();
    await expect(run('chemistry.show', 'unobtainium')).rejects.toThrow();
    expect(opened).toEqual([]);
  });
});

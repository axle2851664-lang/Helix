import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { conversation } from '../../core/talkHarness.js';
import { ChemistryDesk, electronsOf } from '../ask.js';
import { Lab } from '../Lab.js';
import type { Answer } from './describe.js';
import { Electrons } from './Electrons.js';
import type { FromQuantum, ToQuantum } from './quantum.worker.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const SKIN = { corners: new Float32Array(9), faces: new Uint32Array(3) };
const ANSWER: Answer = { levels: [-20, -13, -10, 16].map((energy, i) => ({ energy, filled: i < 3, where: 'on the oxygen' })), filled: 3, charges: [-0.33, 0.165, 0.165], dipole: 1.71, energy: -74.96, electrons: 10, orbitals: 7, range: [-0.06, 0.07], most: 0.06, by: [0, 1], seconds: 0.1 };
function machine() {
  const sent: ToQuantum[] = [];
  const it = { sent, ended: false, onmessage: null as ((event: { data: FromQuantum }) => void) | null, onerror: null, postMessage: (to: ToQuantum) => { sent.push(to); }, terminate() { it.ended = true; }, say: (data: FromQuantum) => it.onmessage?.({ data }) };
  return it;
}
async function talk(quick = true) {
  const bus = new EventBus();
  const screens: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => screens.push(workspace));
  const machines: Array<ReturnType<typeof machine>> = [];
  const lab = new Lab(off, { solve: (molecule) => { const one = machine(); machines.push(one); const run = new Electrons(molecule, () => one); if (quick) setTimeout(() => one.say({ is: 'solved', answer: ANSWER, skin: SKIN }), 5); return run; } });
  return { ...(await conversation(() => ({ text: 'From the model.' }), { chemistry: new ChemistryDesk(lab, bus) })), lab, machines, screens };
}

describe('asking for the electrons', () => {
  it.each([
    ['show me the electrons in water', 'water', 'charge'], ['show me the electron cloud of benzene', 'benzene', 'charge'], ['where are the electrons in water?', 'water', 'charge'], ['show the HOMO of ethylene', 'ethylene', 'highest'], ['LUMO of benzene', 'benzene', 'lowest'],
    ['what do the molecular orbitals of water look like', 'water', 'highest'], ['show me its electrons', null, 'charge'], ['show me the electron density of caffeine', 'caffeine', 'charge'], ['show me the electrons of it', null, 'charge'],
  ])('%s', (text, name, which) => expect(electronsOf(text)).toEqual({ name, which }));
  it.each(['how many electrons are in oxygen', 'what is an electron', 'show me the electron app folder', 'show me my files', 'homo sapiens of africa'])('%s is something else, or not known', async (text) => {
    const t = await talk();
    await t.say(text);
    expect(t.machines).toHaveLength(0);
  });
  it('answers at once when it is quick, with no model asked', async () => {
    const t = await talk();
    const { text } = await t.say('show me the electrons in water');
    expect(text).toContain('richest round the oxygen and thinnest round its hydrogens');
    expect(text).toContain('dipole of 1.7 debye');
    expect(text).toContain('real quantum calculation');
    expect(t.asked).toHaveLength(0);
    expect(t.screens).toContain('molecular');
    expect(t.lab.state.electrons?.phase).toBe('ready');
  });
  it('writes it afterwards when it is not', async () => {
    const t = await talk(false);
    expect((await t.say('show me the electron cloud of caffeine')).text).toContain('solving for caffeine');
    t.machines[0]?.say({ is: 'solved', answer: ANSWER, skin: SKIN });
    await new Promise((done) => { setTimeout(done, 20); });
    expect((await t.conversations.get(t.id))?.messages.at(-1)?.text).toContain('Caffeine\u2019s electrons');
  });
  it('goes to the orbital that was asked for', async () => {
    const t = await talk();
    await t.say('show the homo of water');
    await new Promise((done) => { setTimeout(done, 10); });
    expect(t.lab.state.electrons?.showing).toBe(2);
    expect(t.machines[0]?.sent.at(-1)).toEqual({ do: 'orbital', at: 2 });
  });
  it('says why it will not, for what it would get wrong', async () => {
    const t = await talk();
    expect((await t.say('show me the electron cloud of salt')).text).toContain('crystal');
    expect(t.machines).toHaveLength(0);
  });
  it('does not leave one molecule\u2019s electrons round another', async () => {
    const t = await talk();
    await t.say('show me the electrons in water');
    t.lab.change(0, 'S');
    expect(t.lab.state.electrons).toBeNull();
    expect(t.machines[0]?.ended).toBe(true);
    await t.lab.electrons();
    expect(t.machines).toHaveLength(2);
    await t.lab.open('caffeine');
    expect(t.lab.state.electrons).toBeNull();
    expect(t.machines[1]?.ended).toBe(true);
  });
});

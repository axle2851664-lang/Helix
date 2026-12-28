import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { asked, ChemistryDesk } from './ask.js';
import { Lab } from './Lab.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const of = (text: string) => { const it = asked(text); return it === null ? null : 'show' in it ? `show ${it.show}` : `${it.left.map((one) => one.formula).join('+')}${it.right.length > 0 ? `>${it.right.map((one) => one.formula).join('+')}` : ''}${it.deep ? ' deep' : ''}`; };
async function talk() {
  const bus = new EventBus();
  const opened: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => opened.push(workspace));
  const lab = new Lab(off);
  return { ...(await conversation(() => ({ text: 'Because of its outer electron.' }), { chemistry: new ChemistryDesk(lab, bus) })), screens: opened, lab };
}

describe('chemistry in conversation', () => {
  it.each([
    ['what happens when sodium and water react?', 'Na+H2O'], ['Victor, what happens when I mix vinegar and baking soda', 'CH3COOH+NaHCO3'], ['what happens if you put zinc in hydrochloric acid', 'Zn+HCl'],
    ['what do hydrogen and oxygen make', 'H2+O2'], ['what happens when sodium reacts with chlorine', 'Na+Cl2'], ['combine iron and sulfur', 'Fe+S'], ['sodium + chlorine', 'Na+Cl2'], ['balance H2 + O2 -> H2O', 'H2+O2>H2O'],
    ['what happens when you burn methane', 'CH4+O2'], ['what happens when propane burns', 'C3H8+O2'], ['explain the reaction between sodium and water', 'Na+H2O deep'], ['why does sodium react with chlorine', 'Na+Cl2 deep'],
    ['what happens when salt meets water', 'NaCl+H2O'], ['show me the structure of caffeine', 'show caffeine'], ['show me a 3d model of aspirin', 'show aspirin'],
  ])('%j is about %s', (text, meant) => expect(of(text)).toBe(meant));
  it.each(['what happens when I mix business and pleasure', 'combine these two files', 'what happens if I add a meeting to my calendar', 'show me my notes', 'open youtube and search for cats', 'add milk and eggs', 'what is 2 + 2', 'x = 5', 'show me the structure of my project', 'gold', 'a + b', 'c++ and rust'])('%j is not', (text) => expect(of(text)).toBeNull());

  it('is answered at once, with no model asked, and is on the screen', async () => {
    const t = await talk();
    const from = performance.now();
    const reply = await t.say('what happens when sodium and water react?');
    expect(performance.now() - from).toBeLessThan(500);
    expect(t.asked).toHaveLength(0);
    expect(reply.text).toContain('sodium hydroxide');
    expect(reply.text).toContain('2 Na(s) + 2 H2O(l) \u2192 2 NaOH(aq) + H2(g)');
    expect(t.screens).toEqual(['molecular']);
    expect(t.lab.state.reaction?.of.kind).toBe('single displacement');
  });
  it('is said aloud without symbols', async () => {
    const reply = await (await talk()).say('what happens when vinegar and baking soda mix', true);
    expect(reply.text).toContain('carbon dioxide');
    expect(reply.text).not.toMatch(/[\u2192\u21cc*\u2080-\u2089]|\(aq\)/);
  });
  it('goes to the model once to be explained, with the facts in its hand', async () => {
    const t = await talk();
    const reply = await t.say('explain why sodium reacts with chlorine');
    expect(reply.text).toContain('outer electron');
    expect(t.asked).toHaveLength(1);
    const sent = JSON.stringify(t.asked[0]);
    expect(sent).toContain('2 NaCl(s)');
    expect(sent).toContain('Never give a procedure');
  });
  it('does not make an answer up', async () => {
    expect((await (await talk()).say('what happens when copper and nitric acid mix')).text).toMatch(/can\u2019t say for certain/);
  });
});

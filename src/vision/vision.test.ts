import { beforeEach, describe, expect, it } from 'vitest';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import { ActionRunner } from '../actions/ActionRunner.js';
import { visionActions } from '../actions/vision.js';
import { toGeminiBody } from '../ai/GeminiProvider.js';
import { MistralProvider } from '../ai/MistralProvider.js';
import { OllamaProvider } from '../ai/OllamaProvider.js';
import type { ChatMessage, InferenceTransport } from '../ai/types.js';
import { Logger } from '../core/Logger.js';
import { conversation } from '../core/talkHarness.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { fitted } from './prepare.js';
import type { Looker } from './types.js';
import { askedOfCamera, leansOnPicture, LOOKING, VisionDesk, WHAT, type VisionOptions } from './VisionDesk.js';

const ADDRESS = 'data:image/jpeg;base64,QUJD';
const FLASH: Looker = { model: 'mistral-5-flash', name: 'Mistral 5 Flash, at Mistral', provider: 'mistral', local: false };
const quiet = new Logger('test', { level: 'ERROR', sinks: [] });
function desk(over: Partial<VisionOptions> = {}) {
  const sent: Array<{ to: Looker; messages: readonly ChatMessage[] }> = [];
  const asked: string[] = [];
  const it_ = new VisionDesk({
    prepare: () => Promise.resolve({ address: ADDRESS, width: 800, height: 600, bytes: 90_000 }),
    who: () => Promise.resolve({ looker: FLASH }),
    agree: (picture, to) => { asked.push(`${picture.name} to ${to.name}`); return Promise.resolve(true); },
    look: (to, messages) => { sent.push({ to, messages }); return Promise.resolve(`Answer ${sent.length}`); },
    still: () => Promise.resolve(new Blob(['x'])), cameraOn: () => false, ...over,
  });
  return { it: it_, sent, asked };
}
const file = new Blob(['x'], { type: 'image/png' });

describe('before it goes anywhere', () => {
  it('goes nowhere by being given', async () => { const d = desk(); await d.it.add(file, 'cat.png'); expect([d.sent, d.asked]).toEqual([[], []]); });
  it('is asked about once for each picture, and for each that it would go to', async () => {
    let to = FLASH;
    const d = desk({ who: () => Promise.resolve({ looker: to }) });
    const cat = await d.it.add(file, 'cat.png');
    await d.it.ask(cat.id, 'what is it'); await d.it.ask(cat.id, 'what colour');
    const dog = await d.it.add(file, 'dog.png');
    await d.it.ask(dog.id, '');
    to = { ...FLASH, provider: 'gemini', model: 'g', name: 'Gemini, at Google' };
    await d.it.ask(cat.id, 'again');
    expect(d.asked).toEqual(['cat.png to Mistral 5 Flash, at Mistral', 'dog.png to Mistral 5 Flash, at Mistral', 'cat.png to Gemini, at Google']);
  });
  it('is not sent after a no, and is asked about again the next time', async () => {
    const answers: Array<true | string> = ['No.', true];
    const d = desk({ agree: () => Promise.resolve(answers.shift()!) });
    const cat = await d.it.add(file, 'cat.png');
    await expect(d.it.ask(cat.id, 'what is it')).rejects.toMatchObject({ code: 'PERMISSION_DENIED', userMessage: 'No.' });
    expect(d.sent).toEqual([]);
    expect((await d.it.ask(cat.id, 'what is it')).text).toBe('Answer 1');
  });
  it('is not asked about when it stays on this computer', async () => { const d = desk({ who: () => Promise.resolve({ looker: { ...FLASH, local: true } }) }); const cat = await d.it.add(file, 'cat.png'); await d.it.ask(cat.id, 'x'); expect(d.asked).toEqual([]); expect(d.sent).toHaveLength(1); });
  it('is given to nobody else when the one that was agreed to cannot answer', async () => { let tried = 0; const d = desk({ look: () => { tried += 1; return Promise.reject(new Error('busy')); } }); const cat = await d.it.add(file, 'cat.png'); await expect(d.it.ask(cat.id, 'x')).rejects.toThrow('busy'); expect(tried).toBe(1); });
  it('says why when nobody can look', async () => { const d = desk({ who: () => Promise.resolve({ reason: 'Nobody can.' }) }); const cat = await d.it.add(file, 'cat.png'); await expect(d.it.ask(cat.id, 'x')).rejects.toMatchObject({ userMessage: 'Nobody can.' }); expect(d.asked).toEqual([]); });
  it('is no larger than it need be', () => { expect(fitted(6000, 4000)).toEqual({ width: 1540, height: 1027 }); expect(fitted(300, 200)).toEqual({ width: 300, height: 200 }); expect(fitted(9000, 2)).toEqual({ width: 1540, height: 1 }); });
});

describe('the question itself', () => {
  async function runner(answer: boolean) {
    const store = new MemoryKeyValueStore();
    const settings = new SettingsManager({ store, logger: quiet });
    await settings.load();
    const registry = new ActionRegistry();
    const shown: Array<{ description: string; picture?: string }> = [];
    const it_ = new ActionRunner({ registry, logger: quiet, permissions: new PermissionManager({ store, logger: quiet }), quickActions: () => true, confirmer: ({ description, picture }) => { shown.push({ description, ...(picture === undefined ? {} : { picture }) }); return Promise.resolve(answer); } });
    const d = desk();
    registry.registerAll(visionActions({ vision: () => d.it, settings }));
    const { id } = await d.it.add(file, 'cat.png');
    return { run: () => it_.run('picture.send', { id, to: 'Mistral 5 Flash, at Mistral' }), shown, settings, registry };
  }
  it('shows the very picture, and who it is for', async () => {
    const r = await runner(true);
    expect((await r.run()).status).toBe('ok');
    expect(r.shown).toEqual([{ description: expect.stringMatching(/^To Mistral 5 Flash, at Mistral.*800 by 600, about 88 KB.*Where and when it was taken is not in it\.$/), picture: ADDRESS }]);
  });
  it('is not skipped by quick actions, and a no is a no', async () => { const r = await runner(false); expect(await r.run()).toMatchObject({ status: 'refused', reason: 'not-confirmed' }); expect(r.shown).toHaveLength(1); });
  it('is left out once they said to stop asking, and never means never', async () => {
    const r = await runner(false);
    await r.registry.get('picture.send')!.standing!.remember();
    expect((await r.run()).status).toBe('ok');
    await r.settings.set('pictureSharing', 'never');
    expect(await r.run()).toMatchObject({ status: 'failed', message: 'Sending pictures is switched off in Settings, under Privacy.' });
    expect(r.shown).toEqual([]);
  });
});

describe('what is sent', () => {
  it('is the picture once, with what was said about it since', async () => {
    const d = desk();
    const { id } = await d.it.add(file, 'cat.png');
    await d.it.ask(id, ''); await d.it.ask(id, 'what colour is it');
    expect(d.sent[1]!.messages).toEqual([{ role: 'system', content: LOOKING }, { role: 'user', content: WHAT, images: [ADDRESS] }, { role: 'assistant', content: 'Answer 1' }, { role: 'user', content: 'what colour is it' }]);
  });
  const asking: ChatMessage[] = [{ role: 'user', content: 'what is it', images: [ADDRESS] }];
  function carrying(reply: unknown = { choices: [{ message: { content: 'A cat.' } }], message: { content: 'A cat.' } }) {
    const bodies: Array<{ path: string; body: Record<string, unknown> }> = [];
    const transport = { id: 'test', unavailableReason: () => null, hasCredential: () => true, request: (one: { path: string; body: Record<string, unknown> }) => { bodies.push(one); return Promise.resolve(typeof reply === 'function' ? (reply as (one: unknown) => unknown)(one) : reply); } } as unknown as InferenceTransport;
    return { bodies, transport };
  }
  it('is as Mistral has it: the address by itself', async () => {
    const { bodies, transport } = carrying();
    expect((await new MistralProvider({ transport }).generate({ model: 'mistral-5-flash', messages: asking })).text).toBe('A cat.');
    expect(bodies[0]!.body['messages']).toEqual([{ role: 'user', content: [{ type: 'text', text: 'what is it' }, { type: 'image_url', image_url: ADDRESS }] }]);
  });
  it('is as Ollama and Gemini have it', async () => {
    const { bodies, transport } = carrying();
    await new OllamaProvider({ transport }).generate({ model: 'llava', messages: asking });
    expect(bodies[0]!.body['messages']).toEqual([{ role: 'user', content: 'what is it', images: ['QUJD'] }]);
    expect(toGeminiBody({ model: 'g', messages: asking }).contents[0]!.parts).toEqual([{ text: 'what is it' }, { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } }]);
  });
  it('goes only to one that says it can see', async () => {
    const mistral = carrying({ data: [{ id: 'mistral-5-flash', capabilities: { vision: true } }, { id: 'mistral-5-nano', capabilities: { vision: false } }, { id: 'new-one', capabilities: { vision: true } }, { id: 'silent' }] });
    const models = await new MistralProvider({ transport: mistral.transport }).getAvailableModels();
    expect(models.map((one) => [one.id, one.capabilities.includes('vision')])).toEqual([['mistral-5-flash', true], ['mistral-5-nano', false], ['new-one', true], ['silent', false]]);
    const ollama = carrying((one: { path: string; body: { model: string } | null }) => (one.path === '/api/tags' ? { models: [{ name: 'llama3' }, { name: 'llava' }] } : { capabilities: one.body?.model === 'llava' ? ['completion', 'vision'] : ['completion'] }));
    const local = new OllamaProvider({ transport: ollama.transport });
    expect((await local.thatSee()).map((one) => one.id)).toEqual(['llava']);
    await local.thatSee();
    expect(ollama.bodies.filter((one) => one.path === '/api/show')).toHaveLength(2);
  });
});

describe('in the chat', () => {
  let camera = false;
  beforeEach(() => { camera = false; });
  const talk = async () => { const d = desk({ cameraOn: () => camera, look: (_, messages) => { const { content } = messages.at(-1)!; return Promise.resolve(`Seen: ${content}`); } }); const t = await conversation(() => ({ text: 'From the model.' }), { vision: d.it }); return { ...t, d }; };
  it('answers about the one that was given, and goes on about it', async () => {
    const t = await talk();
    const { id } = await t.d.it.add(file, 'cat.png');
    expect((await t.say('', false, id)).text).toMatch(/^Seen: What is in this picture/);
    expect((await t.say('what colour is it?')).text).toMatch(/^Seen: what colour is it/);
    expect(t.d.asked).toHaveLength(1);
    const saved = (await t.conversations.get(t.id))!.messages;
    expect(saved[0]).toMatchObject({ role: 'user', text: WHAT, picture: { id, name: 'cat.png' } });
    // Not the picture itself, anywhere in what is written down.
    expect(JSON.stringify(saved)).not.toContain('base64');
    expect(t.asked).toEqual([]);
  });
  it('leaves everything else to everybody else', async () => {
    const t = await talk();
    const { id } = await t.d.it.add(file, 'cat.png');
    await t.say('what is it', false, id);
    expect((await t.say('set a timer for 5 minutes')).text).not.toMatch(/^Seen/);
    expect((await t.say('tell me a joke about bananas')).text).not.toMatch(/^Seen/);
    expect((await t.say('Paris in spring sounds lovely, tell me more')).text).not.toMatch(/^Seen/);
    expect((await t.say('and what about it?')).text).not.toMatch(/^Seen/);
  });
  it('looks through the camera when it is on, and does not turn it on', async () => {
    const t = await talk();
    expect((await t.say('what am I holding?')).text).toMatch(/camera is off/);
    expect((await t.say('what do you see?')).text).not.toMatch(/^Seen/);
    camera = true;
    expect((await t.say('what do you see?')).text).toMatch(/^Seen: what do you see/);
    expect(t.d.asked).toEqual(['From the camera to Mistral 5 Flash, at Mistral']);
  });
  it('says it was not sent, when they say no, and does not call that a failure', async () => {
    const d = desk({ agree: () => Promise.resolve('All right. I have not sent it, so I have not looked at it.') });
    const t = await conversation(() => ({ text: 'From the model.' }), { vision: d.it });
    const { id } = await d.it.add(file, 'cat.png');
    const said = await t.say('what is it', false, id);
    expect(said).toMatchObject({ handled: true });
    expect(said.text).toMatch(/I have not sent it/);
    expect(t.asked).toEqual([]);
  });
  it('knows what is asked of the camera', () => {
    for (const one of ['what am I holding?', 'Victor, what can you see through the camera', 'look at what I\u2019m holding', 'what is this thing in my hand']) expect(askedOfCamera(one)?.plainly, one).toBe(true);
    for (const one of ['what do you see', 'can you see me', 'look at this']) expect(askedOfCamera(one)?.plainly, one).toBe(false);
    for (const one of ['what do you see on my screen', 'what am I doing today', 'look at this file', 'open the camera', 'what is this', 'do you see the point of it']) expect(askedOfCamera(one), one).toBeNull();
    expect(leansOnPicture('and the one on the left?')).toBe(true);
    expect(leansOnPicture('Paris in spring')).toBe(false);
  });
});

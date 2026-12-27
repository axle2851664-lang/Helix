import { describe, expect, it } from 'vitest';
import { conversation } from '../core/talkHarness.js';
import { SpatialScene } from '../spatial/SpatialScene.js';
import { Stage } from '../spatial/stage.js';
import { asksWhatHeRunsOn, type Running } from './running.js';

const KEYS = [
  { name: 'ELEVENLABS_API_KEY', label: 'ElevenLabs (voice)', set: true },
  { name: 'MISTRAL_API_KEY', label: 'Mistral', set: true },
  { name: 'GEMINI_API_KEY', label: 'Google Gemini', set: false },
  { name: 'TAVILY_API_KEY', label: 'Tavily (web search, 1,000 a month free)', set: false },
];
const running = (elevenLabs = true): Running => ({
  keys: async () => KEYS,
  voice: async () => ({ elevenLabs, text: elevenLabs ? 'My voice is ElevenLabs, the one you chose.' : 'My voice is Microsoft George, on this computer.' }),
});
const talk = (also: Parameters<typeof conversation>[1] = {}) => conversation(() => ({ text: 'From the model.' }), { running: running(), ...also });

describe('asked what he is running on', () => {
  it.each([
    ['are you using mistral', /^Yes\. Mistral 5 Flash is what thinks for me, through Mistral, which is a service off this computer/],
    ['Are you using a Mistral brain?', /^Yes\. Mistral 5 Flash/],
    ['are you mistral?', /^Yes\. Mistral/], ['are you on gemini right now', /^No\. Mistral 5 Flash.*The Google Gemini key is not filled in/],
    ['are you still running on ollama', /^No\. Mistral 5 Flash/], ['is mistral working', /^Yes\. Mistral/], ['do you use mistral', /^Yes\. Mistral/],
    ['what brain are you using', /^Mistral 5 Flash/], ['which AI is this', /^Mistral 5 Flash/], ['what model are you', /^Mistral 5 Flash/],
    ['which api keys are filled in', /^Filled in: ElevenLabs \(voice\) and Mistral\. Empty: Google Gemini and Tavily \(web search\)\./],
    ['what api keys do i have', /^Filled in:/], ['what keys are missing', /^Filled in:/], ['are all my keys filled in?', /^Filled in:/], ['do I have any API keys', /^Filled in:/],
    ['is my elevenlabs key set', /^The ElevenLabs key is filled in/], ['do you have my gemini key?', /^The Google Gemini key is not filled in\. It goes in Settings, under Keys/],
    ['what voice are you using', /^My voice is ElevenLabs/], ['are you on elevenlabs right now', /^Yes\. My voice is ElevenLabs/], ['did elevenlabs run out', /^My voice is ElevenLabs/],
    ['are you using mistral and which api keys are filled in', /^Yes\. Mistral 5 Flash.*Filled in:/],
  ])('%s', async (text, answer) => {
    const t = await talk();
    expect((await t.say(text)).text).toMatch(answer);
    expect(t.asked).toHaveLength(0);
  });

  it('says no when he is not on the ElevenLabs voice', async () => {
    const t = await talk({ running: running(false) });
    expect((await t.say('are you on elevenlabs')).text).toMatch(/^No\. My voice is Microsoft George/);
  });

  it('says a brain here is here', async () => {
    const t = await talk({ local: true });
    expect((await t.say('are you using a local brain')).text).toMatch(/^Yes\. .*running on this computer\. Nothing you say to it is sent anywhere/);
  });

  it.each([
    'is mistral a good model', 'are you better than mistral', 'what is mistral', 'where are my keys', 'what are the keys to success', 'what key is this song in',
    'how do i get a mistral key', 'add my mistral key', 'delete my elevenlabs key', 'which keys are missing on my keyboard', 'what AI model do you recommend',
    'which model of car should i buy', 'what do you think of claude', 'search for elevenlabs pricing', 'what is an api key',
  ])('leaves alone: %s', (text) => {
    expect(asksWhatHeRunsOn(text)).toEqual([]);
  });

  it('knows it in passing as well, and never sees a key', async () => {
    const t = await talk();
    await t.say('tell me something about yourself');
    const system = String(t.asked[0]?.[0]?.content);
    expect(system).toContain('Thinking: Mistral 5 Flash, through Mistral, off this computer.');
    expect(system).toContain('API keys filled in: ElevenLabs and Mistral. Not filled in: Google Gemini and Tavily.');
    expect(system).toContain('Speaking, on calls only: My voice is ElevenLabs');
  });

  it('says he cannot see them where he cannot', async () => {
    const t = await talk({ running: { keys: async () => null, voice: async () => null } });
    expect((await t.say('which api keys are filled in')).text).toMatch(/only see which keys are filled in from the Victor desktop app/);
  });
});

describe('what is on the spatial stage', () => {
  async function onStage(...objects: Array<{ label: string; test?: boolean; src?: string; sourceUrl?: string }>) {
    const stage = new Stage();
    const scene = new SpatialScene();
    const away = stage.show(scene);
    for (const object of objects) scene.add({ x: 0.5, y: 0.5, scale: 1, rotation: 0, ...object });
    return { ...(await talk({ stage })), scene, away };
  }
  const practice = [{ label: 'Test object 1', test: true }, { label: 'Test object 2', test: true }];

  it.each([
    'what are these objects', 'what are those things?', 'what are the objects on the stage', "what's on the stage", 'how many objects are there', 'are these test objects?',
  ])('knows they are only for practice: %s', async (text) => {
    const t = await onStage(...practice);
    const { text: said } = await t.say(text);
    expect(said).toMatch(/^Two objects, and all of them are test objects: blank squares for practising/);
    expect(t.asked).toHaveLength(0);
  });

  it('knows one by its name, as the pinch asks it, or by being picked', async () => {
    const t = await onStage(...practice);
    expect((await t.say('Tell me about Test object 1.')).text).toMatch(/^Test object 1 is a test object: a blank square.*nothing behind it/);
    t.scene.select(t.scene.objects[1]?.id ?? '');
    expect((await t.say("what's this?")).text).toMatch(/^Test object 2 is a test object/);
  });

  it('a real picture is answered by the model, which is told what is there', async () => {
    const t = await onStage(...practice, { label: 'Red panda', src: 'x', sourceUrl: 'https://a.example' });
    await t.say('Tell me about Red panda.');
    const sent = t.asked[0]?.map((message) => message.content).join('\n') ?? '';
    expect(sent).toMatch(/"Red panda" \(obj_[^)]+\): a picture from an image search\./);
    expect(sent).toMatch(/"Test object 1" \(obj_[^)]+\): a test object: a blank square/);
    expect((await t.say('what are these objects')).text).toMatch(/There is a picture on the stage: Red panda\. Two of them are test objects/);
  });

  it('still knows, once the screen has been left to ask in the chat', async () => {
    const t = await onStage(...practice);
    t.away();
    expect((await t.say('what are those test objects')).text).toMatch(/^Test objects are blank squares on the Spatial screen/);
    await t.say('what are these objects');
    expect(t.asked.at(-1)?.map((message) => message.content).join('\n')).toMatch(/was open a little while ago and is closed now[^]*"Test object 1": a test object/);
  });

  it('says nothing of it when it was never open, or long ago', async () => {
    let now = 0;
    const stage = new Stage(() => now);
    const t = await talk({ stage });
    await t.say('what are these objects');
    const scene = new SpatialScene();
    scene.add({ label: 'Test object 1', test: true, x: 0.5, y: 0.5, scale: 1, rotation: 0 });
    stage.show(scene)();
    now = 3_600_000;
    await t.say('what are these objects then');
    for (const sent of t.asked) expect(sent.map((message) => message.content).join('\n')).not.toMatch(/Spatial screen/);
  });

  it.each(['what are the best things to do in Rome', 'what is the object of this game', 'tell me about these shoes'])('leaves alone: %s', async (text) => {
    const t = await onStage(...practice);
    expect((await t.say(text)).text).toMatch(/^From the model/);
  });
});

describe('ordinary words near the ones for the sidebar', () => {
  it.each(['panda', 'pants', 'navy', 'control', 'pane', 'mend'])('%s does not bring it out', async (word) => {
    const t = await talk();
    for (const text of [`tell me about the ${word}`, `show me a picture of a ${word}`, `I like the ${word}`]) {
      const reply = await t.say(text);
      expect(reply.ui?.sidebar).toBeUndefined();
      expect(reply.text).not.toMatch(/sidebar/i);
    }
  });
  it.each(['show the sidebar', 'open the menu', 'show me the panel', 'show the sidbar'])('%s still does', async (text) => {
    expect((await (await talk()).say(text)).ui?.sidebar).toBe('show');
  });
});

describe('how much he can keep in mind', () => {
  it('has what was said forty messages ago, whole', async () => {
    const t = await talk();
    const plan = `The venue is the Alder Hall. ${'Every detail matters. '.repeat(60)}The caterer is Finch and Sons.`;
    await t.say(plan);
    for (let i = 0; i < 20; i += 1) await t.say(`Another thought, number ${i}, about nothing in particular.`);
    await t.say('Summarise everything for me so far.');
    const sent = t.asked.at(-1)?.map((message) => message.content) ?? [];
    expect(sent.some((content) => content === plan)).toBe(true);
  });

  it('looks further back in the same conversation for what bears on it', async () => {
    const t = await talk({ recalls: true });
    await t.say('The caterer for the wedding is Finch and Sons.');
    for (let i = 0; i < 50; i += 1) await t.say(`Another thought, number ${i}, about nothing in particular.`);
    await t.say('who was the caterer for the wedding again');
    const sent = t.asked.at(-1) ?? [];
    expect(sent.filter((message) => message.content.includes('Finch and Sons'))).toHaveLength(1);
    expect(sent.find((message) => message.content.includes('Finch and Sons'))?.content).toMatch(/^For reference, from earlier in this same conversation/);
  });

  it('still has the pages he read, for the question after', async () => {
    const t = await talk();
    await t.say('search for the Example 14 laptop');
    await t.say('and how long does its battery last');
    const sent = t.asked.at(-1)?.map((message) => message.content).join('\n') ?? '';
    expect(sent).toContain('what you read on the web a little while ago');
    expect(sent).toContain('About the Example 14 laptop.');
  });

  it('is kept short for a brain on this computer, which reads slowly', async () => {
    const t = await talk({ local: true });
    for (let i = 0; i < 12; i += 1) await t.say(`Another thought, number ${i}, about nothing in particular.`);
    expect(t.asked.at(-1)?.length).toBeLessThanOrEqual(8);
  });
});

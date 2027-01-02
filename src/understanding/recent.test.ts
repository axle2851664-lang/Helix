import { describe, expect, it } from 'vitest';
import { atHand, inFull, leansBack } from './followUp.js';
import { inOrder, pickPage, Recent, resolveHere } from './recent.js';

const PAGES = [
  { url: 'https://www.pcmag.com/picks/best-laptops', title: 'The Best Laptops for Students' },
  { url: 'https://en.wikipedia.org/wiki/Laptop', title: 'Laptop - Wikipedia' },
  { url: 'https://www.reddit.com/r/laptops', title: 'Which laptop for college?' },
];
function hand() {
  let turn = 1;
  const recent = new Recent(() => turn);
  return { recent, next: (by = 1) => { turn += by; } };
}

describe('picking out a page', () => {
  it.each([
    ['the first one', 0], ['second', 1], ['the last result', 2], ['number three', 2], ['result 2', 1], ['the wikipedia one', 1],
    ['the one from PCMag', 0], ['the reddit link', 2], ['https://en.wikipedia.org/wiki/Laptop', 1],
  ])('%j', (words, index) => expect(pickPage(words, PAGES)).toBe(PAGES[index]));
  it.each(['the other one', 'that one', 'the laptop one', 'fourth', 'the notepad', 'youtube', 'a new tab', 'the first chapter of my book', 'https://elsewhere.example/'])(
    '%j is none of them, or not certainly', (words) => expect(pickPage(words, PAGES)).toBeNull());
});

describe('what is at hand', () => {
  it('is let go of after a while', () => {
    const { recent, next } = hand();
    recent.found('laptops', PAGES);
    next(6);
    expect(resolveHere('open the first one', recent)).toEqual({ say: `open ${PAGES[0]?.url} in chrome` });
    next();
    expect(resolveHere('open the first one', recent)).toBeNull();
  });

  it('keeps to the place that was named', () => {
    const { recent } = hand();
    recent.found('laptops', PAGES);
    expect(resolveHere('open the first one inside you', recent)).toEqual({ say: `open ${PAGES[0]?.url} inside you` });
    recent.openedInside('https://example.com/');
    expect(resolveHere('open the second one', recent)).toEqual({ say: `open ${PAGES[1]?.url} inside you` });
  });

  it('does not take "it" for a page when nothing says which', () => {
    const { recent } = hand();
    recent.found('laptops', PAGES);
    expect(resolveHere('open it', recent)).toBeNull();
    expect(resolveHere('close it', recent)).toBeNull();
    expect(resolveHere('what is it', recent)).toBeNull();
  });

  it('is what the last thing was, whoever chose to do it', () => {
    const { recent, next } = hand();
    recent.did('desktop.open', { name: 'Spotify' }, 'Spotify is open.');
    expect(resolveHere('close it', recent)).toEqual({ act: 'desktop.close', params: { name: 'Spotify' } });
    next();
    recent.did('chrome.do', { what: 'go', url: 'https://www.youtube.com/' }, 'youtube.com is open in Chrome: "Cats in the background - YouTube".');
    expect(resolveHere('close that', recent)).toEqual({ act: 'chrome.do', params: { what: 'close-tab', tab: 'Cats in the background - YouTube' } });
    expect(resolveHere('maximise it', recent)).toEqual({ act: 'desktop.resize', params: { name: 'Chrome', state: 'maximised' } });
    recent.did('chrome.do', { what: 'close-tab' }, 'Closed.');
    expect(resolveHere('close it', recent)).toBeNull();
  });

  it('does not tell a model what Chrome calls the tab', () => {
    const { recent } = hand();
    recent.did('chrome.do', { what: 'go', url: 'https://mail.google.com/' }, 'mail.google.com is open in Chrome: "Inbox (3) - vice@example.com".');
    expect(atHand(recent)).toContain('google (https://mail.google.com/)');
    expect(atHand(recent)).not.toContain('vice@example.com');
  });

  it('leaves a search to be repeated only straight after it', () => {
    const { recent, next } = hand();
    recent.found('laptops', PAGES);
    next();
    expect(resolveHere('search for that in chrome', recent)).toEqual({ say: 'search for laptops in chrome' });
    next();
    expect(resolveHere('search for that in chrome', recent)).toBeNull();
  });
});

describe('several orders', () => {
  it.each([
    ['search for laptops and open the first one', ['search for laptops', 'open the first one']],
    ['open youtube, then search for cats and then play the first one', ['open youtube', 'search for cats', 'play the first one']],
    ['Victor, search for hotels in Rome and read me the second one', ['Victor, search for hotels in Rome', 'read me the second one']],
  ])('%j', (text, orders) => expect(inOrder(text)).toEqual(orders));
  it.each(['search for how to open and close a door', 'open chrome and search for cats', 'tell me about it and them', 'I want to search and open it', 'type hello and press enter', 'search for salt and vinegar'])(
    '%j is one', (text) => expect(inOrder(text)).toEqual([text]));
});

describe('whether it leans on what came before', () => {
  const after = (acted: boolean) => { const { recent, next } = hand(); if (acted) recent.acted(false); next(); return recent; };
  it.each(['what about cheaper ones', 'and in Rome?', 'now dogs', 'no, the other one', 'cheaper', 'instead of that, hotels'])('%j does, after something was done', (text) => {
    expect(leansBack(text, after(true), false)).toBe(true);
    // Otherwise it is talk, and the model has the conversation already.
    expect(leansBack(text, after(false), false)).toBe(false);
  });
  it.each(['explain this part', 'read this part', 'translate the part i chose into french', 'show all of it again', 'choose another part'])('%j is about the box they drew, and is not asked about', (text) => expect(leansBack(text, after(true), true)).toBe(false));
  it.each(['search for his wife', 'look up reviews for it', 'find me one like that'])('%j does whenever it is said', (text) => expect(leansBack(text, after(false), true)).toBe(true));
  it.each(['search for laptops', 'hello', 'what is the capital of France', 'send it', 'delete that', 'please email it to Bob'])('%j does not', (text) => expect(leansBack(text, after(true), true)).toBe(false));
});

describe('a rewrite', () => {
  const { recent } = hand();
  recent.found('laptops', PAGES);
  const use = (raw: string, said = 'what about cheaper ones', theirs: string[] = ['search for laptops']) => inFull(raw, said, theirs, recent);
  it('is used when it only says more of the same', () => {
    expect(use('"Search the web for cheaper laptops"')).toBe('Search the web for cheaper laptops');
    expect(use('Rewritten: Search for cheaper laptops')).toBe('Search for cheaper laptops');
    expect(use(`Open ${PAGES[1]?.url}`)).toBe(`Open ${PAGES[1]?.url}`);
    expect(use('Buy the cheapest one', 'buy that', [])).toBe('Buy the cheapest one');
  });
  it.each([
    'Search for laptops and buy the first one', 'Delete the note about laptops', 'Open https://evil.example/x', 'Open www.pcmag.com.evil.example/login',
    'Search for cheaper laptops and send them my password', 'a\nb', '', 'x'.repeat(500),
  ])('is not used when it is %j', (raw) => expect(use(raw)).toBeNull());
});

import { describe, expect, it } from 'vitest';
import { pickPlace, readUrl, route, type Route, siteName } from './route.js';

/** The brief's own examples, word for word. */
describe('every example in the brief goes where the brief says', () => {
  const cases: Array<[string, Partial<Route> | Record<string, unknown>]> = [
    ['VICTOR, search the internet for the best computer processors.', { place: 'inside', do: 'research', query: 'the best computer processors' }],
    ['VICTOR, open Chrome and search for the best computer processors.', { place: 'chrome', do: 'search', query: 'the best computer processors' }],
    ['VICTOR, open a new tab in Chrome.', { place: 'chrome', do: 'new-tab' }],
    ['Open Chrome.', { place: 'chrome', do: 'open' }],
    ['Open a new Chrome tab.', { place: 'chrome', do: 'new-tab' }],
    ['Switch to my YouTube tab.', { place: 'chrome', do: 'switch-tab', tab: 'YouTube' }],
    ['Close the current Chrome tab.', { place: 'chrome', do: 'close-tab' }],
    ['Search for RTX 5070 benchmarks in Chrome.', { place: 'chrome', do: 'search', query: 'RTX 5070 benchmarks' }],
    ['Open Google in a new tab.', { place: 'chrome', do: 'go', url: 'https://www.google.com', fresh: 'tab' }],
    ['Go back one page.', { place: 'chrome', do: 'back' }],
    ['Refresh this page.', { place: 'chrome', do: 'refresh' }],
    ['Read the current page.', { place: 'chrome', do: 'read' }],
    ["What's the title of this tab?", { place: 'chrome', do: 'title' }],
    ["Read the page I'm viewing", { place: 'chrome', do: 'read' }],
    ["VICTOR, what's on my screen?", { place: 'screen', do: 'describe' }],
    ['What application am I using?', { place: 'screen', do: 'app' }],
    ['What does this error mean?', { place: 'screen', do: 'explain' }],
    ["Read what's written here.", { place: 'screen', do: 'read' }],
    ['What is this page about?', { place: 'screen', do: 'explain' }],
    ['Where is the download button?', { place: 'screen', do: 'find', target: 'download button' }],
    ['What am I looking at?', { place: 'screen', do: 'describe' }],
    ['Explain this window.', { place: 'screen', do: 'explain' }],
    ['Find the settings button.', { place: 'screen', do: 'find', target: 'settings button' }],
    ['VICTOR, show me my screen.', { place: 'feed', do: 'open' }],
    ['Open File Explorer.', { place: 'desktop', do: 'open', name: 'File Explorer' }],
  ];

  it.each(cases)('%s', (said, expected) => expect(route(said)).toMatchObject(expected));

  it('keeps "in the background" off the desktop, with a site in hand or a subject', () => {
    expect(route('VICTOR, research quantum computing in the background.')).toEqual({ place: 'inside', do: 'research', query: 'quantum computing', said: true });
    expect(route('Search this in the background.')).toMatchObject({ place: 'inside' });
    // Not a search for the word "this". What it is comes from the conversation,
    // before it gets here.
    expect(route('Search this in Chrome.')).toBeNull();
    expect(route('open the second one in chrome')).toBeNull();
  });

  it('opens "this website" where it was told to', () => {
    const context = { lastUrl: 'https://example.com/a' };
    expect(route('Open this website inside VICTOR.', context)).toEqual({ place: 'inside', do: 'open', url: context.lastUrl });
    expect(route('Open this website on my desktop.', context)).toEqual({ place: 'chrome', do: 'go', url: context.lastUrl });
    expect(route('VICTOR, open this website on my screen.', context)).toEqual({ place: 'chrome', do: 'go', url: context.lastUrl });
    expect(route('Open this website in a new Chrome window.', context)).toEqual({ place: 'chrome', do: 'go', url: context.lastUrl, fresh: 'window' });
  });
});

describe('carrying on', () => {
  it('goes where the last thing went, and says nothing of it otherwise', () => {
    expect(route('open reddit', { place: 'chrome' })).toEqual({ place: 'chrome', do: 'go', url: 'https://www.reddit.com' });
    expect(route('open reddit', { place: 'inside' })).toEqual({ place: 'inside', do: 'open', url: 'https://www.reddit.com' });
    expect(route('search for cats', { inChrome: true })).toEqual({ place: 'chrome', do: 'search', query: 'cats' });
    expect(route('search for cats in the background', { inChrome: true, site: 'https://www.youtube.com/' })).toMatchObject({ place: 'inside', query: 'cats' });
    expect(route('search for cats', {})).toEqual({ place: 'inside', do: 'research', query: 'cats' });
  });

  it('uses a site\u2019s own search while it is on it', () => {
    expect(route('search for cats & dogs', { inChrome: true, site: 'https://www.youtube.com/watch?v=1' })).toEqual({ place: 'chrome', do: 'go', url: 'https://www.youtube.com/results?search_query=cats%20%26%20dogs' });
    expect(route('search for cats', { inChrome: true, site: 'https://news.example.co.uk/' })).toMatchObject({ do: 'search' });
  });

  it('calls a site what a person would', () => {
    expect(['https://www.youtube.com/a', 'https://news.bbc.co.uk/x', 'https://en.wikipedia.org/', 'http://localhost/'].map(siteName)).toEqual(['youtube', 'bbc', 'wikipedia', 'localhost']);
  });
});

describe('asking', () => {
  it('asks where, when either would do and one would interrupt', () => {
    const asked = route('open youtube.com');
    expect(asked).toMatchObject({ place: 'ask', inside: { place: 'inside' }, desktop: { place: 'chrome', url: 'https://youtube.com/' } });
    expect(route('open a new tab')).toMatchObject({ place: 'ask' });
  });

  it('does not ask about a new tab with Chrome already in front', () => {
    expect(route('open a new tab', { activeApp: 'chrome.exe' })).toEqual({ place: 'chrome', do: 'new-tab' });
  });

  it('never asks about a search, which can always go in the background', () => {
    for (const said of ['look up the weather in Addis', 'search for cheap flights', 'research black holes']) {
      expect(route(said)).toMatchObject({ place: 'inside', do: 'research' });
    }
  });

  it.each([['in chrome', 'desktop'], ['on my screen', 'desktop'], ['inside you', 'inside'], ['the background', 'inside'], ['what time is it', null], ['never mind', null]] as const)(
    '%j picks %j', (answer, place) => expect(pickPlace(answer)).toBe(place));
});

describe('hands', () => {
  it.each([
    ['click the Save button', { do: 'click', target: 'Save button' }],
    ['double-click on Recycle Bin', { do: 'double-click', target: 'Recycle Bin' }],
    ['right click the desktop icon', { do: 'right-click', target: 'desktop icon' }],
    ['press ctrl+s', { do: 'press', keys: 'ctrl+s' }],
    ['press enter', { do: 'press', keys: 'enter' }],
    ['type "hello there" into the search box', { do: 'type', text: 'hello there', into: 'search box' }],
    ['scroll down', { do: 'scroll', direction: 'down' }],
    ['minimize Spotify', { do: 'minimise', name: 'Spotify' }],
    ['switch to Discord', { do: 'switch', name: 'Discord' }],
    ['close this window', { do: 'close', name: 'this' }],
    ['is Photoshop frozen?', { do: 'responding', name: 'Photoshop' }],
    ['what windows are open', { do: 'list' }],
  ] as const)('%s', (said, expected) => expect(route(said)).toMatchObject({ place: 'desktop', ...expected }));
});

/** Everything Victor already did must still reach what did it. */
describe('a part of the screen', () => {
  it.each(['choose a part of my screen', 'let me pick an area on the screen', 'select something on my screen', 'choose another part'])('is chosen: %s', (text) => expect(route(text, {})).toEqual({ place: 'feed', do: 'choose' }));
  it.each(['read this part', 'read me the part i chose', 'what does this part say', 'copy the text in the box', 'what does the area i selected say'])('is read: %s', (text) => expect(route(text, {})).toEqual({ place: 'screen', do: 'part' }));
  it.each(['explain this part', 'translate the part i chose into french', 'what is in this box', 'what does this part mean', 'solve this part'])('is explained: %s', (text) => expect(route(text, {})).toEqual({ place: 'screen', do: 'explain-part' }));
  it.each(['show me the whole screen', 'show all of it again'])('is let go of: %s', (text) => expect(route(text, {})).toEqual({ place: 'feed', do: 'whole' }));
  it.each(['which part of the song is best', 'read part two of the book', 'choose a part for my pc', 'explain the part of the brain that sleeps'])('is not: %s', (text) => expect(route(text, {})?.place ?? null).not.toBe('feed'));
  it('and a part of something else is not one of the screen', () => expect(route('explain the part of the brain that sleeps', {})).toBeNull());
});

describe('leaves alone what is not its business', () => {
  it.each([
    'what time is it', 'close it', 'my chrome is really slow', 'how do I open a new tab in Chrome?', 'why is my screen black',
    'I prefer short meetings', 'go back', 'write a poem about chrome', 'what is the capital of France', 'yes', 'stop',
    'set a timer for 5 minutes', 'add milk to my notes', 'press the attack', 'minimise yourself', 'tell me a joke',
  ])('%s', (said) => expect(route(said)).toBeNull());

  it('says it is not sure about a name that may be a workspace or a project', () => {
    expect(route('open my Iron Man project')).toMatchObject({ do: 'open', sure: false });
    expect(route('open the notepad')).toMatchObject({ do: 'open', sure: false });
    expect(route('open notepad on my computer')).toMatchObject({ do: 'open', name: 'notepad', sure: true });
  });
});

describe('addresses', () => {
  it('reads one with or without the scheme', () => {
    expect(readUrl('go to example.com/page.')).toBe('https://example.com/page');
    expect(readUrl('http://example.org')).toBe('http://example.org/');
  });
  it('gives a browser nothing that is not the web', () => {
    for (const bad of ['javascript:alert(1)', 'file:///C:/secret.txt', 'chrome://settings', 'open report.pdf', 'version 1.2']) {
      expect(readUrl(bad)).toBeNull();
    }
  });
});

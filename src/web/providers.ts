import { messageFrom } from '../ai/transport.js';
import type { SearchResult, WebSearchProvider, WebTransport } from './types.js';

/**
 * The search providers, and what each one is honestly good for.
 *
 * Chosen by testing them rather than by reading about them, which changed the
 * design. DuckDuckGo's Instant Answer API is official, keyless and documented
 * as a search API - and returns entirely empty fields for most queries. Asked
 * for "capital of australia" it answers with every field blank. It works for
 * some well-known entities and not at all for the rest, so it is included as a
 * supplement and described as one, rather than sold as general web search.
 *
 * Wikipedia's search and summary endpoints are keyless, reliable and were
 * verified returning real content. They are the default that works with no
 * setup at all.
 *
 * Neither knows what happened this morning. For genuinely current results
 * there is Brave, which needs a free key, and which is described as needing
 * one rather than quietly returning nothing.
 */

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words that say how something was asked and not what about. */
const ASKING = new Set(
  ('a an the is are was were be do does did can could will would should what whats which who whos when where why how of in on at to for from with about and or '
    + 'me my i you your it this that there tell find search look up show give get some any best good top latest recent new news headlines today now current happening going')
    .split(' '),
);

/** The words of a question that say what it is about. */
export function tellingWords(query: string): string[] {
  return [...new Set(query.toLowerCase().replace(/['\u2019]s?\b/g, '').split(/[^\p{L}\p{N}]+/u))].filter((word) => word.length > 1 && !ASKING.has(word));
}

/**
 * Whether a result is about the question, and not merely touching a word of it.
 *
 * At least half the telling words, matched from their beginning so that
 * "laptops" answers "laptop". Used on the narrow sources, which return
 * something for everything.
 */
export function isAbout(result: Pick<SearchResult, 'title' | 'snippet'>, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const said = `${result.title} ${result.snippet}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const stem = (word: string) => (word.length > 4 ? word.slice(0, Math.max(4, word.length - 2)) : word);
  const met = words.filter((word) => said.some((other) => other === word || (word.length > 4 && other.startsWith(stem(word)))));
  return met.length * 2 >= words.length;
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Wikipedia. Keyless, reliable, and no use for this morning's news.
 */
export class WikipediaProvider implements WebSearchProvider {
  readonly id = 'wikipedia';
  readonly name = 'Wikipedia';
  readonly covers =
    'Encyclopaedic subjects - people, places, events, science. Current within days for major topics, but not a news source.';

  readonly #transport: WebTransport;

  constructor(transport: WebTransport) {
    this.#transport = transport;
  }

  unavailableReason(): string | null {
    return this.#transport.unavailableReason();
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    const url =
      'https://en.wikipedia.org/w/api.php?action=query&list=search&format=json' +
      `&srlimit=${Math.min(limit, 10)}&srsearch=${encode(query)}`;

    const response = await this.#transport.fetch(url);
    const parsed = JSON.parse(response.body) as {
      query?: { search?: Array<{ title?: unknown; snippet?: unknown }> };
    };

    return (parsed.query?.search ?? [])
      .map((entry): SearchResult | null => {
        if (typeof entry.title !== 'string') return null;
        return {
          title: entry.title,
          // Built from the title rather than returned by the API. Wikipedia's
          // URLs are a documented function of the title, so this is derivation
          // rather than invention - and the alternative is a second request
          // per result.
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(entry.title.replace(/ /g, '_'))}`,
          snippet: typeof entry.snippet === 'string' ? stripTags(entry.snippet) : '',
          provider: this.id,
        };
      })
      .filter((result): result is SearchResult => result !== null);
  }
}

/**
 * DuckDuckGo's Instant Answer API.
 *
 * Included with its limits stated, because measured behaviour is that most
 * queries return nothing at all. When it does answer it is good - a clean
 * abstract with a source - so it is worth asking, as long as an empty result
 * is understood as normal rather than as a failure.
 */
export class DuckDuckGoProvider implements WebSearchProvider {
  readonly id = 'duckduckgo';
  readonly name = 'DuckDuckGo Instant Answer';
  readonly covers =
    'Short definitions for well-known things. Measured: it returns nothing for most queries, which is normal rather than broken.';

  readonly #transport: WebTransport;

  constructor(transport: WebTransport) {
    this.#transport = transport;
  }

  unavailableReason(): string | null {
    return this.#transport.unavailableReason();
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    const url = `https://api.duckduckgo.com/?format=json&no_html=1&t=victor&q=${encode(query)}`;
    const response = await this.#transport.fetch(url);

    const parsed = JSON.parse(response.body) as {
      AbstractText?: unknown;
      AbstractURL?: unknown;
      Heading?: unknown;
      RelatedTopics?: Array<{ Text?: unknown; FirstURL?: unknown }>;
    };

    const results: SearchResult[] = [];

    if (typeof parsed.AbstractText === 'string' && parsed.AbstractText.trim() !== '') {
      results.push({
        title: typeof parsed.Heading === 'string' ? parsed.Heading : query,
        url: typeof parsed.AbstractURL === 'string' ? parsed.AbstractURL : '',
        snippet: parsed.AbstractText,
        provider: this.id,
      });
    }

    for (const topic of parsed.RelatedTopics ?? []) {
      if (results.length >= limit) break;
      if (typeof topic.Text !== 'string' || typeof topic.FirstURL !== 'string') continue;
      results.push({
        title: topic.Text.split(' - ')[0] ?? topic.Text,
        url: topic.FirstURL,
        snippet: topic.Text,
        provider: this.id,
      });
    }

    // An unattributed result is a rumour; drop rather than show one.
    return results.filter((result) => result.url !== '');
  }
}

/**
 * News, from the feeds newspapers publish for exactly this purpose.
 *
 * The answer to "what is happening" that costs nothing and needs no account.
 * RSS is not a search index - it cannot answer an arbitrary question - but it
 * is genuinely live, which Wikipedia is not, and it is the honest replacement
 * for a paid search API when the question is about today.
 *
 * Matching is done here rather than by the server, because a feed has no query
 * parameter. That is a real limitation: this searches the last few dozen
 * headlines, not the web, and `covers` says so.
 */
export class NewsProvider implements WebSearchProvider {
  readonly id = 'news';
  readonly name = 'News feeds';
  readonly covers =
    "Today's headlines from public news feeds. Live and free, but it only sees recent headlines - it cannot search the whole web.";

  readonly #transport: WebTransport;
  readonly #feeds: readonly string[];

  constructor(transport: WebTransport, feeds?: readonly string[]) {
    this.#transport = transport;
    this.#feeds = feeds ?? [
      'https://feeds.bbci.co.uk/news/world/rss.xml',
      'https://feeds.bbci.co.uk/news/technology/rss.xml',
    ];
  }

  unavailableReason(): string | null {
    return this.#transport.unavailableReason();
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    const words = tellingWords(query);

    const fetched = await Promise.allSettled(
      this.#feeds.map(async (feed) => parseRss(await this.#transport.fetch(feed), this.id)),
    );

    const items = fetched.flatMap((outcome) =>
      outcome.status === 'fulfilled' ? outcome.value : [],
    );

    // Every headline when the question is simply "what is the news". Asked
    // about something, only what is about it, and nothing if nothing is: this
    // used to hand back whatever headlines there were, and a question about
    // laptops came back with an election.
    return (words.length === 0 ? items : items.filter((item) => isAbout(item, words))).slice(0, limit);
  }
}

/**
 * Hacker News, through the search index it publishes openly.
 *
 * Keyless, live, and good for technology and anything being discussed right
 * now. Verified returning real results before being built on.
 */
export class HackerNewsProvider implements WebSearchProvider {
  readonly id = 'hackernews';
  readonly name = 'Hacker News';
  readonly covers =
    'Technology, software and what is being discussed today. Live and free, but it is one community rather than the web.';

  readonly #transport: WebTransport;

  constructor(transport: WebTransport) {
    this.#transport = transport;
  }

  unavailableReason(): string | null {
    return this.#transport.unavailableReason();
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    const url = `https://hn.algolia.com/api/v1/search?hitsPerPage=${Math.min(limit, 20)}&query=${encode(query)}`;
    const response = await this.#transport.fetch(url);

    const parsed = JSON.parse(response.body) as {
      hits?: Array<{ title?: unknown; url?: unknown; objectID?: unknown; story_text?: unknown }>;
    };

    return (parsed.hits ?? [])
      .map((hit): SearchResult | null => {
        if (typeof hit.title !== 'string' || hit.title === '') return null;
        // A discussion with no linked article still has its own page, and the
        // comments are often the substance.
        const url =
          typeof hit.url === 'string' && hit.url !== ''
            ? hit.url
            : typeof hit.objectID === 'string'
              ? `https://news.ycombinator.com/item?id=${hit.objectID}`
              : '';
        if (url === '') return null;

        return {
          title: hit.title,
          url,
          snippet: typeof hit.story_text === 'string' ? stripTags(hit.story_text).slice(0, 300) : '',
          provider: this.id,
        };
      })
      .filter((result): result is SearchResult => result !== null);
  }
}

/** Pull items out of an RSS feed. Titles and links are CDATA-wrapped. */
function parseRss(
  response: { body: string },
  provider: string,
): SearchResult[] {
  const results: SearchResult[] = [];

  for (const block of response.body.split('<item>').slice(1)) {
    const field = (name: string): string => {
      const match = new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`).exec(
        block,
      );
      return match?.[1] === undefined ? '' : stripTags(match[1]);
    };

    const title = field('title');
    const link = field('link');
    if (title === '' || link === '') continue;

    results.push({ title, url: link, snippet: field('description'), provider });
  }

  return results;
}

export interface BraveProviderOptions {
  transport: WebTransport;
  /**
   * Whether the shell holds a key for Brave. Not the key itself.
   *
   * This briefly took the key as a string, read from settings - which the
   * settings schema's own header forbids in as many words, and which would
   * have put a credential in the web view's storage where everything in the
   * page can read it. The key lives in the shell's environment and is attached
   * to the request there; all this side needs to know is whether there is one.
   */
  hasKey?: boolean;
  /**
   * Whether the user has accepted that this one bills them.
   *
   * Separate from `hasKey` on purpose. Holding a key is not consent to be
   * charged, and Brave's card-on-file arrangement means a key that exists can
   * start costing money the moment it is used.
   */
  allowBilling?: boolean;
}

/**
 * Brave Search, which now costs money.
 *
 * This shipped described as "free tier, 2,000 searches a month", which was
 * true when written and is not true now: Brave withdrew the free tier in
 * February 2026. Every plan requires a card on file, and that card - which the
 * FAQ used to describe as an anti-fraud measure that would never be charged -
 * bills once past about a thousand queries.
 *
 * That runs directly into the standing rule that Victor never spends. So this
 * provider is off unless deliberately switched on, and `BILLS` is what the
 * interface reads to say so. It is not removed, because it is genuinely the
 * best general web search here and the decision belongs to the user - but it
 * is not something that can quietly start costing them money.
 */
export class BraveProvider implements WebSearchProvider {
  readonly id = 'brave';
  readonly name = 'Brave Search';
  readonly covers =
    'General web search, including today. Costs money: a card is required and it bills beyond roughly 1,000 queries a month.';

  /** True where using this provider can result in a charge. */
  static readonly BILLS = true;

  readonly general = true as const;

  /** Not turned on is not broken. Without this it was reported as failing on every search. */
  wanted(): boolean {
    return this.#allowed;
  }

  readonly #transport: WebTransport;
  readonly #configured: boolean;
  readonly #allowed: boolean;

  constructor(options: BraveProviderOptions) {
    this.#transport = options.transport;
    this.#configured = options.hasKey === true;
    this.#allowed = options.allowBilling === true;
  }

  unavailableReason(): string | null {
    const host = this.#transport.unavailableReason();
    if (host !== null) return host;

    // Checked before the key, because the answer differs: one is "you have not
    // set this up", the other is "I will not spend your money without being
    // told to". Reporting the first when the second applies would invite the
    // user to fix the wrong thing.
    if (!this.#allowed) {
      return 'Brave Search is not free any more - it needs a card on file and bills past about 1,000 queries a month. I will not use it unless you turn it on deliberately in Settings.';
    }
    if (!this.#configured) {
      return 'Brave Search is enabled but has no API key. Set BRAVE_API_KEY in the environment and restart.';
    }
    return null;
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    const reason = this.unavailableReason();
    if (reason !== null) throw new Error(reason);

    const url = `https://api.search.brave.com/res/v1/web/search?count=${Math.min(limit, 20)}&q=${encode(query)}`;
    const response = await this.#transport.fetch(url);

    const parsed = JSON.parse(response.body) as {
      web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown }> };
    };

    return (parsed.web?.results ?? [])
      .map((entry): SearchResult | null => {
        if (typeof entry.title !== 'string' || typeof entry.url !== 'string') return null;
        return {
          title: stripTags(entry.title),
          url: entry.url,
          snippet: typeof entry.description === 'string' ? stripTags(entry.description) : '',
          provider: this.id,
        };
      })
      .filter((result): result is SearchResult => result !== null);
  }
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * An ordinary web search, in a window of Victor's own that nobody sees.
 *
 * Free, needs nothing set up, and goes nowhere near the person's Chrome. The
 * shell opens the search page and reads the results off it; see `browser.rs`.
 * A search site may ask it to prove there is a person, and then this says so
 * and has no answer. It does not try to get past that.
 */
export class OwnBrowserProvider implements WebSearchProvider {
  readonly id = 'web';
  readonly name = 'Web search';
  readonly general = true as const;
  readonly covers = 'The whole web, through a search page opened in the background. Free, and needs no key.';
  readonly #invoke: Invoke;

  constructor(invoke: Invoke) {
    this.#invoke = invoke;
  }

  unavailableReason(): null {
    return null;
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    let found: { engine?: unknown; hits?: unknown };
    try {
      found = await this.#invoke('browser_search', { query });
    } catch (error) {
      throw new Error(messageFrom(error));
    }
    return readHits(found.hits, typeof found.engine === 'string' ? found.engine : this.name).slice(0, limit);
  }
}

/**
 * Tavily: a search service made for assistants.
 *
 * 1,000 searches a month without a card, so it cannot come to cost anything by
 * itself. Sturdier than reading a search page, and used first when there is a
 * key for it. With no key it is not mentioned.
 */
export class TavilyProvider implements WebSearchProvider {
  readonly id = 'tavily';
  readonly name = 'Tavily';
  readonly general = true as const;
  readonly covers = 'The whole web. Needs a free key from tavily.com: 1,000 searches a month, no card.';
  readonly #invoke: Invoke;
  readonly #hasKey: () => boolean;

  constructor(options: { invoke: Invoke; hasKey: () => boolean }) {
    this.#invoke = options.invoke;
    this.#hasKey = options.hasKey;
  }

  wanted(): boolean {
    return this.#hasKey();
  }

  unavailableReason(): string | null {
    return this.#hasKey() ? null : 'There is no Tavily key.';
  }

  async search(query: string, limit: number): Promise<readonly SearchResult[]> {
    let response: { status: number; body: string };
    try {
      response = await this.#invoke('web_search_tavily', { query });
    } catch (error) {
      throw new Error(messageFrom(error));
    }
    if (response.status === 401 || response.status === 403) throw new Error('Tavily did not accept the key in Settings.');
    if (response.status === 429 || response.status === 432 || response.status === 433) throw new Error('The free Tavily searches for this month are used up.');
    if (response.status >= 400) throw new Error(`Tavily answered with an error (${response.status}).`);
    const parsed = JSON.parse(response.body) as { results?: unknown };
    const entries = Array.isArray(parsed.results) ? parsed.results : [];
    return readHits(entries.map((entry: Record<string, unknown>) => ({ ...entry, snippet: entry['content'] })), this.name).slice(0, limit);
  }
}

function readHits(raw: unknown, provider: string): SearchResult[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: { title?: unknown; url?: unknown; snippet?: unknown } | null) =>
    typeof entry?.title === 'string' && typeof entry.url === 'string' && /^https?:\/\//.test(entry.url)
      ? [{ title: stripTags(entry.title), url: entry.url, snippet: typeof entry.snippet === 'string' ? stripTags(entry.snippet).slice(0, 600) : '', provider }]
      : []);
}

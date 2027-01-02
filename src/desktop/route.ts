import { isStatement } from '../understanding/understand.js';

/**
 * Inside Victor, or on the real desktop?
 *
 * Victor has two places to work. Inside, he searches and reads in the
 * background and nothing on the person's screen moves. On the desktop he uses
 * the real Chrome, the real windows, the real mouse. Doing the second when the
 * first was meant takes the screen away from somebody in the middle of
 * something, so this decision is made here, once, by rules that can be read
 * and tested, and never by a model.
 *
 * THE INSTRUCTION DECIDES, NOT THE TASK. "Search for processors" and "search
 * for processors in Chrome" want the same information in different places.
 *
 * WHEN IT IS NOT CLEAR, IT ASKS. Only where the wrong guess would interrupt:
 * "open youtube.com" could be either. A search with no place named is not
 * unclear, because doing it in the background is never in the way.
 *
 * Null means none of this applies, and whatever would have handled the
 * sentence before still does. That is most sentences.
 */

export type ChromeOp =
  | 'open' | 'new-tab' | 'close-tab' | 'switch-tab' | 'search' | 'go' | 'back' | 'forward'
  | 'refresh' | 'read' | 'title' | 'tabs' | 'new-window';

export type AppOp = 'open' | 'switch' | 'close' | 'minimise' | 'maximise' | 'restore' | 'list' | 'responding';

export type ScreenOp = 'describe' | 'app' | 'read' | 'explain' | 'find' | 'part' | 'explain-part';

export type Route =
  /** Background: never touches the desktop. */
  /** `said` when the place was named: "in the background", "inside you". */
  | { place: 'inside'; do: 'research'; query: string; said?: true }
  | { place: 'inside'; do: 'open'; url: string }
  /** The real Chrome. `query` is a search, `url` an address, `tab` words from a tab's title. */
  | { place: 'chrome'; do: ChromeOp; query?: string; url?: string; tab?: string; fresh?: 'tab' | 'window' }
  /** Real windows. `sure` is false when the name still has to turn out to be an application. */
  | { place: 'desktop'; do: AppOp; name: string; sure: boolean }
  | { place: 'desktop'; do: 'click' | 'double-click' | 'right-click'; target: string }
  | { place: 'desktop'; do: 'type'; text: string; into?: string }
  | { place: 'desktop'; do: 'press'; keys: string }
  | { place: 'desktop'; do: 'scroll'; direction: 'up' | 'down' }
  | { place: 'screen'; do: ScreenOp; target?: string }
  | { place: 'feed'; do: 'open' | 'close' | 'pause' | 'resume' | 'choose' | 'whole'; of?: string }
  /** Both places fit and the wrong one would interrupt. */
  | { place: 'ask'; question: string; inside: Route; desktop: Route };

export interface RouteContext {
  /** The application in front, not counting Victor. `chrome.exe`, or empty. */
  activeApp?: string;
  /** The last address talked about, which is what "this website" means. */
  lastUrl?: string;
  /** Where pages have been opened in this conversation, so as not to ask twice. */
  place?: 'chrome' | 'inside';
  /** The last thing or two happened in Chrome, so a search carries on there. */
  inChrome?: boolean;
  /** The page he has just put up in Chrome. */
  site?: string;
}

const CHROME = /\b(?:google chrome|chrome)\b/i;
/** "On my screen", "on my desktop": said outright, so nothing to ask. */
const ON_DESKTOP = /\b(?:on|to) (?:my|the) (?:screen|desktop|computer|pc|monitor)\b|\bin my (?:real |actual )?browser\b/i;
const INSIDE =
  /\bin (?:the )?background\b|\b(?:inside|in|within) (?:victor|yourself|your (?:own )?browser|the internal browser)\b|\bwithout (?:interrupting|opening chrome)\b/i;

/** Only points at something, and names nothing. */
const POINTS = /^(?:it|that|this|them|those|these|(?:the |that |this )?(?:(?:first|second|third|fourth|fifth|last|other|next|same|top) )?(?:one|ones|result|results|link|page|thing))$/i;

/** Sites people name rather than spell. Anything else is searched for. */
const SITES: Readonly<Record<string, string>> = {
  youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com',
  github: 'https://github.com', reddit: 'https://www.reddit.com', wikipedia: 'https://www.wikipedia.org',
  amazon: 'https://www.amazon.com', netflix: 'https://www.netflix.com', twitch: 'https://www.twitch.tv',
  facebook: 'https://www.facebook.com', instagram: 'https://www.instagram.com', twitter: 'https://x.com',
  linkedin: 'https://www.linkedin.com', 'google maps': 'https://maps.google.com',
  'google drive': 'https://drive.google.com', 'google docs': 'https://docs.google.com',
};

/** Only addresses a browser may be sent to: nothing local, nothing scripted. */
export function readUrl(text: string): string | null {
  const found = /\bhttps?:\/\/[^\s<>"']+|\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|co|gov|edu|app|tv|ai|me|info|uk|us|ca|de|fr|et)\b(?:\/[^\s<>"']*)?/i.exec(text);
  if (found === null) return null;
  const raw = found[0].replace(/[.,!?)]+$/, '');
  try {
    const url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** What a person would call a site: "youtube", "bbc", "wikipedia". */
export function siteName(url: string): string {
  const parts = new URL(url).hostname.replace(/^www\./, '').split('.');
  const end = parts.length > 2 && /^(?:co|com|org|gov|ac|net)$/.test(parts[parts.length - 2] ?? '') ? 3 : 2;
  return parts[Math.max(0, parts.length - end)] ?? parts[0] ?? url;
}

/** Sites with a search of their own, which is the one that is meant on them. */
const OWN_SEARCH: Readonly<Record<string, string>> = {
  youtube: 'https://www.youtube.com/results?search_query=', amazon: 'https://www.amazon.com/s?k=', reddit: 'https://www.reddit.com/search/?q=',
  wikipedia: 'https://en.wikipedia.org/w/index.php?search=', github: 'https://github.com/search?q=', twitch: 'https://www.twitch.tv/search?term=',
  ebay: 'https://www.ebay.com/sch/i.html?_nkw=',
};

function siteOrUrl(text: string): string | null {
  const name = text.toLowerCase().replace(/^(?:the|my)\s+/, '').replace(/\s+(?:website|site|page)$/, '').trim();
  return readUrl(text) ?? SITES[name] ?? null;
}

/** Politeness and his own name, which carry nothing. The rest is left as typed. */
function bare(text: string): string {
  let rest = text.trim().replace(/[.!?]+$/, '');
  for (let before = ''; before !== rest; ) {
    before = rest;
    rest = rest
      .replace(/^(?:(?:hey|ok|okay|so|and|now|then)[,\s]+)?victor[,:]?\s+/i, '')
      .replace(/^(?:please|can you|could you|would you|will you|i want you to|i need you to|i'?d like you to|go ahead and|just|now)\s+/i, '')
      .replace(/\s+(?:please|for me|now|right now|thanks|thank you)$/i, '');
  }
  return rest.trim();
}

/** Take the words that named the place out of what is being asked for. */
function withoutPlace(text: string): string {
  return text
    .replace(/\s*\b(?:in|on|using|with|through) (?:a new |my |the )?(?:google chrome|chrome)(?: (?:browser|tab|window))?\b/gi, ' ')
    .replace(/\s*\bin a new (?:chrome )?(?:tab|window)\b/gi, ' ')
    .replace(ON_DESKTOP, ' ')
    .replace(INSIDE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEARCH =
  /^(?:search(?: (?:the )?(?:web|internet|google|online))?(?: for)?|google|look up|look for|find(?: me)? (?:information|info|articles|something) (?:about|on)|find out about|research|do (?:some )?research (?:on|about|into))\s+(.+)$/i;

/** "This", with nothing after it: the subject is somewhere other than the sentence. */
const THIS = /^(?:this|that|it|this one|that one)$/i;
const THIS_SITE = /^(?:(?:open|show|visit|go to|load|pull up|bring up)\s+)?(?:this|that|the) (?:website|site|page|link|url)$/i;

function chrome(text: string, context: RouteContext): Route | null {
  const said = CHROME.test(text);
  const inFront = context.activeApp === 'chrome.exe';
  const tabbed = /\btabs?\b/i.test(text);
  const fresh = /\bnew (?:chrome )?window\b/i.test(text) ? 'window' : /\bnew (?:chrome )?tab\b/i.test(text) ? 'tab' : undefined;
  const lower = text.toLowerCase();

  // "Open Chrome and search for X", "open Chrome and go to X": the second half
  // is the errand and the first only says where.
  const errand = /^(?:open|launch|start|go to|switch to)(?: up)? (?:google )?chrome(?:,| and| then| and then)+ (.+)$/i.exec(text);
  if (errand?.[1] !== undefined) {
    const inner = chrome(`${errand[1]} in chrome`, context);
    if (inner !== null) return inner;
  }

  if (/^(?:close|shut)\b.*\btab\b/i.test(text)) {
    if (!said && !inFront) return null;
    const tab = /^(?:close|shut) (?:my |the )?(.+?) (?:chrome )?tab\b/i.exec(text)?.[1];
    return tab === undefined || /^(?:current|this|active|chrome|current chrome|this chrome)$/i.test(tab)
      ? { place: 'chrome', do: 'close-tab' }
      : { place: 'chrome', do: 'close-tab', tab };
  }

  const switching = /^(?:switch|go|change|jump|move)(?: back)? to (?:my |the )?(.+?) (?:chrome )?tab\b/i.exec(text)
    ?? /^(?:show|bring up|open) (?:my|the) (.+?) (?:chrome )?tab\b/i.exec(text);
  if (switching?.[1] !== undefined && !/^(?:a )?new$/i.test(switching[1])) {
    return { place: 'chrome', do: 'switch-tab', tab: switching[1] };
  }

  if (/^(?:what|which|list|show)\b.*\btabs\b/i.test(text)) return { place: 'chrome', do: 'tabs' };

  if (/^(?:open|create|make|launch|start)?\s*(?:me )?a? ?new (?:google )?chrome window(?: in chrome)?$/i.test(text)) {
    return { place: 'chrome', do: 'new-window' };
  }
  if (/^(?:open|create|make|add|start)?\s*(?:me )?(?:up )?(?:a |another )?(?:new )?(?:google )?(?:chrome )?tab(?: in (?:google )?chrome)?$/i.test(text)) {
    if (said || inFront) return { place: 'chrome', do: 'new-tab' };
    return null;
  }

  // Navigation words mean the page only with Chrome named or in front.
  // Otherwise "go back" is about Victor himself.
  if (said || inFront || /\bpage\b/i.test(text)) {
    const core = withoutPlace(lower);
    if (/^(?:go )?back(?: (?:one|a) page)?$|^(?:go to )?(?:the )?previous page$/.test(core)) return { place: 'chrome', do: 'back' };
    if (/^(?:go )?forward(?: (?:one|a) page)?$|^(?:go to )?(?:the )?next page$/.test(core)) return { place: 'chrome', do: 'forward' };
    if (/^(?:refresh|reload)(?: (?:this|the|that|my))?(?: (?:page|tab|website|site))?$/.test(core)) return { place: 'chrome', do: 'refresh' };
  }

  if (/^(?:read|summari[sz]e|explain|tell me about)\b.*\b(?:page|website|site|article)\b.*\b(?:i'?m|i am) (?:on|viewing|looking at|reading)\b/i.test(text)
    || /^read (?:me )?(?:this|the|the current|my current|the active) (?:web ?)?(?:page|website|article)$/i.test(withoutPlace(text))) {
    return { place: 'chrome', do: 'read' };
  }
  if (/\b(?:title|name) of (?:this|the|my)(?: (?:current|active|open))? (?:chrome )?(?:tab|page)\b/i.test(text)
    || /^(?:what|which)(?:'?s| is)? (?:the )?(?:tab|page|website|site) (?:am i|is (?:open|active)|i'?m)\b/i.test(text)) {
    return { place: 'chrome', do: 'title' };
  }

  const onScreen = ON_DESKTOP.test(text);
  if (!said && !onScreen && fresh === undefined) return null;
  const core = withoutPlace(text);

  if (said && /^(?:open|launch|start|run|bring up|switch to|go to|show(?: me)?|activate)(?: up)?(?: (?:google )?chrome)?$/i.test(text.replace(ON_DESKTOP, '').trim())) {
    return { place: 'chrome', do: 'open' };
  }

  const search = SEARCH.exec(core)?.[1];
  if (search !== undefined && POINTS.test(search)) return null;
  if (search !== undefined) return { place: 'chrome', do: 'search', query: search, ...(fresh ? { fresh } : {}) };

  if (THIS_SITE.test(core)) {
    return { place: 'chrome', do: 'go', ...(context.lastUrl ? { url: context.lastUrl } : {}), ...(fresh ? { fresh } : {}) };
  }
  const where = /^(?:open|go to|visit|load|show(?: me)?|navigate to|bring up|pull up|take me to)\s+(.+)$/i.exec(core)?.[1];
  if (where !== undefined) {
    const url = siteOrUrl(where);
    if (url !== null) return { place: 'chrome', do: 'go', url, ...(fresh ? { fresh } : {}) };
    // "Open X in Chrome" where X is no address: what a person would type.
    // "The second one" is not. It means something he does not have.
    if (POINTS.test(where)) return null;
    if (said) return { place: 'chrome', do: 'search', query: where, ...(fresh ? { fresh } : {}) };
  }
  if (tabbed && fresh === 'tab' && said) return { place: 'chrome', do: 'new-tab' };
  return null;
}

function screen(text: string): Route | null {
  const t = text.toLowerCase().replace(/’/g, "'");

  if (/^(?:stop|close|end|hide|turn off|shut)\b.*\b(?:screen|live) ?(?:feed|view|preview|share)\b|^stop (?:showing|watching) (?:me )?my screen$/.test(t)) return { place: 'feed', do: 'close' };
  if (/^(?:pause|freeze)\b.*\b(?:screen|live|feed)\b/.test(t)) return { place: 'feed', do: 'pause' };
  if (/^(?:resume|unpause|continue)\b.*\b(?:screen|live|feed)\b/.test(t)) return { place: 'feed', do: 'resume' };
  const part = '(?:(?:this|that|the) (?:chosen |selected )?(?:part|bit|area|region|section|box)|(?:what|the (?:part|bit|area)|the box) i (?:chose|picked|selected|marked|drew|circled))(?: of (?:my|the) screen)?';
  if (/^(?:let me |i want to |can i )?(?:choose|select|pick|mark|circle|draw a box (?:on|around)|crop) (?:a |an |some |one |another )?(?:part|bit|area|region|section|piece|something)?(?: ?(?:of|on|from) )?(?:my|the) screen$|^(?:let me )?(?:choose|select|pick) (?:a|another) (?:part|area|region)(?: of it)?$/.test(t)) return { place: 'feed', do: 'choose' };
  if (/^(?:show (?:me )?|watch |go back to )(?:all of (?:it|my screen)|the whole (?:screen|thing))(?: again)?$/.test(t)) return { place: 'feed', do: 'whole' };
  if (new RegExp(`^(?:read|copy)(?: me| out)? (?:the (?:words|text) in )?${part}(?: to me| out)?$|^what does ${part} say$`).test(t)) return { place: 'screen', do: 'part' };
  if (new RegExp(`^(?:explain|translate|summari[sz]e|help me with|solve|answer) (?:what(?:'s| is) in )?${part}(?! of\\b)(?: .*)?$|^what(?:'s| is| does) (?:in )?${part}(?: mean| about)?$`).test(t)) return { place: 'screen', do: 'explain-part' };
  const feed = /^(?:show|give|bring up|open|start|display|let me see)(?: me)?(?: up)? (?:a |the |my )?(?:live )?(?:(?:screen|desktop|monitor)(?: (?:live )?(?:feed|view|preview))?|live (?:screen )?(?:feed|view|preview))(?: (?:of|for) (.+))?(?: live)?$/.exec(t);
  if (feed) return { place: 'feed', do: 'open', ...(feed[1] ? { of: feed[1] } : {}) };
  const monitor = /^(?:show|give|bring up)(?: me)? (?:my |the )?(second|third|first|other|left|right|main) (?:screen|monitor)$/.exec(t);
  if (monitor?.[1]) return { place: 'feed', do: 'open', of: `${monitor[1]} monitor` };

  if (/^(?:what|which) (?:app|application|program|window)(?:'s| is)? (?:am i (?:using|in|on)|is (?:open|active|this|in front)|i'm (?:using|in))/.test(t)) return { place: 'screen', do: 'app' };
  if (/^(?:tell me |describe )?(?:what(?:'s| is)|what do you see) (?:currently )?(?:on|open on) (?:my|the) (?:screen|monitor|desktop)(?: right now)?$|^what (?:am i|are you) (?:looking at|seeing)$|^(?:look at|check|describe|see|inspect) my (?:screen|desktop)$|^what do you see(?: on my screen)?$/.test(t)) return { place: 'screen', do: 'describe' };
  if (/^read (?:me )?(?:what(?:'s| is) (?:written|on (?:the|my) screen|here)(?: here)?|(?:this|the|my) (?:screen|window|text|message|error|dialog)(?: to me)?|this(?: to me)?)$/.test(t)) return { place: 'screen', do: 'read' };
  if (/^(?:what does (?:this|that|the) (?:error|message|warning|window|dialog|popup|pop-up)(?: message)? mean|explain (?:this|that|the) (?:window|error|message|screen|dialog|page|popup|warning)|what is this (?:page|window|website|article|error)(?: about)?|what(?:'s| is) (?:this|that) (?:page|website|window|article) about)$/.test(t)) return { place: 'screen', do: 'explain' };
  const find = /^(?:where(?:'s| is)|find|locate|point (?:to|out)|show me) (?:the |a )?(.+?) (button|icon|menu|link|tab|field|box|checkbox)(?: (?:on|in) (?:my|the|this) (?:screen|page|window))?$/.exec(t);
  if (find?.[1]) return { place: 'screen', do: 'find', target: `${find[1]} ${find[2]}` };
  return null;
}

const KEYS = /^(?:(?:ctrl|control|alt|shift|win|windows)\s*[+\s-]\s*)*(?:[a-z0-9]|f[1-9]|f1[0-2]|enter|return|escape|esc|tab|space|spacebar|backspace|delete|home|end|page ?up|page ?down|(?:up|down|left|right)(?: arrow)?)$/i;

function hands(text: string): Route | null {
  const click = /^(double[- ]?click|right[- ]?click|click|tap|press)(?: on)? (?:the |my )?(.+?)(?: (?:on|in) (?:my|the|this) (?:screen|page|window))?$/i.exec(text);
  if (click?.[1] !== undefined && click[2] !== undefined) {
    const verb = click[1].toLowerCase().replace(/[- ]/g, '');
    const target = click[2].trim();
    if (verb === 'press') {
      const keys = target.replace(/\s+(?:key|keys)$/i, '');
      if (KEYS.test(keys)) return { place: 'desktop', do: 'press', keys: keys.toLowerCase() };
      if (!/\bbutton\b/i.test(target)) return null;
    }
    if (verb === 'tap' && /\bsphere\b/i.test(target)) return null;
    if (THIS.test(target)) return null;
    return { place: 'desktop', do: verb === 'doubleclick' ? 'double-click' : verb === 'rightclick' ? 'right-click' : 'click', target };
  }
  const typed = /^(?:type|enter|write) (?:in )?["“](.+?)["”](?: (?:in|into|on|to) (?:the |my )?(.+))?$/i.exec(text) ?? /^type (?:in |out )?(.+?)(?: (?:in|into) (?:the |my )?(.+))?$/i.exec(text);
  if (typed?.[1] !== undefined) return { place: 'desktop', do: 'type', text: typed[1], ...(typed[2] ? { into: typed[2] } : {}) };
  const scroll = /^scroll (?:the page |the window |my screen )?(up|down)(?: (?:a (?:bit|little)|more|again))?$/i.exec(text)?.[1];
  if (scroll) return { place: 'desktop', do: 'scroll', direction: scroll.toLowerCase() as 'up' | 'down' };
  return null;
}

function windows(text: string): Route | null {
  const here = ON_DESKTOP.test(text);
  const core = text.replace(ON_DESKTOP, ' ').replace(/\s+/g, ' ').trim();

  if (/^(?:what|which|list|show(?: me)?)\b.*\b(?:apps?|applications?|programs?|windows)\b.*\b(?:open|running)\b|^(?:list|show(?: me)?) (?:my |the )?open (?:apps?|applications?|programs?|windows)$/i.test(core)) return { place: 'desktop', do: 'list', name: '', sure: true };
  const stuck = /^(?:is|has|did) (?:the |my )?(.+?) (?:responding|frozen|stuck|hung|crashed|stopped responding|hanging|freez(?:e|ing))$/i.exec(core);
  if (stuck?.[1]) return { place: 'desktop', do: 'responding', name: stuck[1], sure: false };

  const verb = /^(open|launch|start|run|switch to|go to|bring up|activate|close|quit|exit|minimi[sz]e|maximi[sz]e|restore)(?: up)? (?:the |my )?(.+?)(?: (?:app|application|program|window))?$/i.exec(core);
  if (verb?.[1] === undefined || verb[2] === undefined) return null;
  const name = verb[2].trim();
  if (/^(?:victor|yourself|you|it|that|them)$/i.test(name)) return null;
  // "The second one" is not the name of an application.
  if (!/^this(?: one)?$/i.test(name) && POINTS.test(withoutPlace(name))) return null;
  const said = /\b(?:app|application|program)$/i.test(core);
  const word = verb[1].toLowerCase();
  const op: AppOp =
    /^(?:open|launch|start|run)$/.test(word) ? 'open'
      : /^(?:switch to|go to|bring up|activate)$/.test(word) ? 'switch'
        : /^(?:close|quit|exit)$/.test(word) ? 'close'
          : word.startsWith('mini') ? 'minimise' : word.startsWith('maxi') ? 'maximise' : 'restore';
  return { place: 'desktop', do: op, name: /^(?:this|current|active|this one)$/i.test(name) ? 'this' : name, sure: here || said };
}

export function route(sentence: string, context: RouteContext = {}): Route | null {
  const text = bare(sentence);
  // "My Chrome is slow" mentions Chrome and asks for nothing.
  if (text === '' || isStatement(text)) return null;
  // How to do something is a question for a model, not a request to do it.
  if (/^(?:how|why|should|when|does|do i|who)\b/i.test(text)) return null;

  const inside = INSIDE.test(text);

  if (inside) {
    const core = withoutPlace(text);
    const query = SEARCH.exec(core)?.[1] ?? /^(?:search|research|look up)$/i.exec(core)?.[0];
    if (query !== undefined) return { place: 'inside', do: 'research', query: SEARCH.test(core) ? query : '', said: true };
    const target = /^(?:open|go to|visit|load|show(?: me)?)\s+(.+)$/i.exec(core)?.[1];
    if (target !== undefined) {
      const url = THIS_SITE.test(core) ? (context.lastUrl ?? null) : siteOrUrl(target);
      return url === null ? null : { place: 'inside', do: 'open', url };
    }
    return null;
  }

  const seen = screen(text);
  if (seen !== null) return seen;
  const browser = chrome(text, context);
  if (browser !== null) return browser;

  const query = SEARCH.exec(text)?.[1];
  if (query !== undefined) {
    // "Find information about this" with no subject: what is on the screen is
    // the likeliest "this", and it has to be looked at to know.
    if (THIS.test(query)) return { place: 'screen', do: 'explain', target: 'research' };
    // "Search this in Chrome", with nothing for "this" to be.
    if (POINTS.test(withoutPlace(query))) return null;
    // On YouTube, "search for cats" is YouTube's search. On a page he has just
    // opened in Chrome, it carries on in Chrome.
    const own = context.site === undefined ? undefined : OWN_SEARCH[siteName(context.site)];
    if (own !== undefined) return { place: 'chrome', do: 'go', url: own + encodeURIComponent(query) };
    if (context.inChrome === true) return { place: 'chrome', do: 'search', query };
    return { place: 'inside', do: 'research', query };
  }

  if (/^(?:open|create|make|add)?\s*(?:me )?(?:a |another )?new tab$|^open (?:a|another) tab$/i.test(text)) {
    if (context.place === 'chrome') return { place: 'chrome', do: 'new-tab' };
    return {
      place: 'ask',
      question: 'A new tab in Chrome on your screen, or in my own browser in the background',
      inside: { place: 'inside', do: 'open', url: 'about:blank' },
      desktop: { place: 'chrome', do: 'new-tab' },
    };
  }

  const target = /^(?:open|go to|visit|load|show me|navigate to|pull up|take me to)\s+(.+)$/i.exec(text)?.[1];
  if (target !== undefined) {
    const url = THIS_SITE.test(text) ? (context.lastUrl ?? null) : readUrl(target) ?? SITES[target.toLowerCase()] ?? null;
    if (url !== null) {
      if (context.place === 'chrome') return { place: 'chrome', do: 'go', url };
      if (context.place === 'inside') return { place: 'inside', do: 'open', url };
      return {
        place: 'ask',
        question: `Open ${new URL(url).hostname.replace(/^www\./, '')} in Chrome on your screen, or inside me`,
        inside: { place: 'inside', do: 'open', url },
        desktop: { place: 'chrome', do: 'go', url },
      };
    }
  }

  return hands(text) ?? windows(text);
}

/** Which of the two the person picked, or null when they moved on. */
export function pickPlace(answer: string): 'inside' | 'desktop' | null {
  const text = bare(answer).toLowerCase();
  if (text.split(/\s+/).length > 8) return null;
  const inside = /\b(?:inside|internal|background|victor|yours|your (?:own )?browser|in you|you)\b/.test(text);
  const desktop = /\b(?:chrome|screen|desktop|real|my (?:browser|computer|pc))\b/.test(text);
  return inside === desktop ? null : inside ? 'inside' : 'desktop';
}

import type { ActionResult } from '../actions/ActionRunner.js';
import { asSeen } from '../actions/desktop.js';
import type { VictorResponse, VictorTool } from '../core/VictorOrchestrator.js';
import { messageFrom } from '../ai/transport.js';
import type { Desktop } from './Desktop.js';
import { appName, findNamed, findWindow, subject } from './find.js';
import { pickPlace, route, type Route, type RouteContext } from './route.js';

/**
 * An instruction about the screen or the desktop, carried out.
 *
 * `route` says where it belongs and this does it, through the same actions a
 * model would use, so permission, approval and the record of what was done are
 * the same whoever asked. No model is involved in opening a tab.
 *
 * It declines whatever turns out not to be its own. "Open the notepad" has the
 * shape of opening an application and means Victor's own; what Victor already
 * does keeps coming first.
 */
export interface DesktopToolOptions {
  /** Null where there is no shell, and so no desktop to act on. */
  readonly desktop: Desktop | null;
  readonly run: (id: string, params: Record<string, unknown>, conversationId: string) => Promise<ActionResult>;
  /** Search in the background and answer from what was found. */
  readonly research: (query: string, conversationId: string) => Promise<VictorResponse>;
  /** Open a page in Victor's own browser. */
  readonly openInside: (url: string, conversationId: string) => Promise<string>;
  /** Who would answer a question about the screen. */
  readonly model: () => { readonly name: string; readonly local: boolean } | null;
  readonly answer: (question: string, evidence: string, conversationId: string) => Promise<VictorResponse>;
  /** Whether something Victor already does wants this sentence. */
  readonly claimed: (text: string, name: string) => Promise<boolean>;
  readonly lastUrl: (conversationId: string) => Promise<string | undefined>;
  /** What he has been doing in this conversation, that this may carry on from. */
  readonly recent?: (conversationId: string) => Pick<RouteContext, 'place' | 'inChrome' | 'site'>;
}

const NO_DESKTOP = 'I can only see and use your screen from the desktop app.';

export function desktopTool(options: DesktopToolOptions): VictorTool {
  const { desktop } = options;
  /** Asked which of the two places, and not answered yet. One reply long. */
  const asked = new Map<string, { inside: Route; desktop: Route }>();

  const reply = (result: ActionResult): VictorResponse =>
    result.status === 'ok'
      ? { text: result.message, handled: true }
      : { text: result.message, handled: false, failure: result.status === 'refused' ? 'NOT_ALLOWED' : 'ACTION_FAILED' };

  const isOpen = async (name: string) => desktop !== null && findWindow(await desktop.windows(), name).among.length > 0;

  /** A window's words, agreed to, and a model's answer about them. */
  const explain = async (question: string, talk: string, part = false): Promise<VictorResponse> => {
    if (desktop === null) return refusal(NO_DESKTOP);
    const seen = await options.run(part ? 'screen.part' : 'screen.read', {}, talk);
    if (seen.status !== 'ok') return reply(seen);
    const had = seen.data as { words: string; app?: string; title?: string } | undefined;
    // Nothing was chosen yet, and he has just asked for it.
    if (part && had === undefined) return { text: seen.message, handled: true };
    const found = had === undefined ? undefined : { words: had.words, title: had.title ?? 'the part you chose', app: had.app ?? 'your screen' };
    if (found === undefined || found.words === '') return { text: seen.message, handled: false, failure: 'NOT_FOUND' };
    const model = options.model();
    if (model === null) return refusal('There is no model to explain it with. Add a key in Settings.');
    if (!model.local) {
      const agreed = await options.run('screen.share', { what: `the words in "${found.title}" (${found.app})`, to: model.name }, talk);
      if (agreed.status !== 'ok') return reply(agreed);
    }
    return options.answer(question, asSeen(`the text of "${found.title}" in ${found.app}`, found.words), talk);
  };

  const doIt = async (to: Route, text: string, talk: string): Promise<VictorResponse | null> => {
    const run = async (id: string, params: Record<string, unknown> = {}) => reply(await options.run(id, params, talk));
    switch (to.place) {
      case 'inside':
        if (to.do === 'research') {
          // "Search my notes for X" has this shape too. With no place named it
          // waits its turn behind whatever searches those: `researchTool`.
          if (to.said !== true) return null;
          if (/^(?:this|that|it)?$/i.test(to.query)) return { text: 'What should I search for?', handled: true };
          return options.research(to.query, talk);
        }
        return { text: await options.openInside(to.url, talk), handled: true };

      case 'chrome': {
        if (desktop === null) return refusal(NO_DESKTOP);
        if (to.do === 'read') return run('screen.read', { where: 'chrome' }).then(plainWords);
        if (to.do === 'tabs') return run('chrome.tabs');
        if (to.do === 'title') {
          const window = await desktop.chromeWindow();
          return window === null ? refusal('Chrome is not open.') : { text: `It is "${subject(window)}".`, handled: true };
        }
        if (to.do === 'go' && to.url === undefined) return refusal('Which website? I do not have one in mind from what we have said.');
        const { place: _place, do: what, ...rest } = to;
        return run('chrome.do', { what, ...rest });
      }

      case 'screen':
        if (desktop === null) return refusal(NO_DESKTOP);
        if (to.do === 'app') {
          const window = await desktop.active();
          return { text: window === null ? 'Nothing is open but me.' : `You are using ${appName(window)}.`, handled: true };
        }
        if (to.do === 'describe') return run('screen.describe');
        if (to.do === 'read') return run('screen.read').then(plainWords);
        if (to.do === 'part') return run('screen.part').then(plainWords);
        if (to.do === 'explain-part') return explain(text, talk, true);
        if (to.do === 'find') return run('screen.find', { target: to.target ?? '' });
        if (to.target === 'research') {
          const window = await desktop.active();
          return window === null ? refusal('Nothing is open for "this" to mean.') : options.research(subject(window), talk);
        }
        return explain(text, talk);

      case 'feed':
        if (desktop === null) return refusal(NO_DESKTOP);
        // The panel follows the feed, whoever opened it.
        return run('screen.feed', { do: to.do, ...(to.of ? { of: to.of } : {}) });

      case 'desktop': {
        if (desktop === null) return 'sure' in to && !to.sure ? null : refusal(NO_DESKTOP);
        switch (to.do) {
          case 'click': case 'double-click': case 'right-click': {
            // "Send in Chrome" is Send, in Chrome, if there is a Chrome.
            const placed = /^(.+) (?:in|on) (?:the |my )?(.+)$/i.exec(to.target);
            const inside = placed?.[1] !== undefined && placed[2] !== undefined && (await isOpen(placed[2]));
            return run('desktop.click', { target: inside ? placed[1] : to.target, how: to.do, ...(inside ? { where: placed[2] } : {}) });
          }
          case 'type': {
            const inside = to.into !== undefined && (await isOpen(to.into));
            return run('desktop.type', { text: to.text, ...(to.into ? { [inside ? 'where' : 'into']: to.into } : {}) });
          }
          case 'press': return run('desktop.press', { keys: to.keys });
          case 'scroll': return run('desktop.scroll', { direction: to.direction });
          case 'list': return run('desktop.windows');
          default: break;
        }
        const name = to.name;
        if (name !== 'this' && !to.sure) {
          if (await options.claimed(text, name)) return null;
          // Only if there really is one. Otherwise it was about something else.
          const open = findWindow(await desktop.windows(), name).among.length > 0;
          const there = open || (to.do === 'open' && findNamed(await desktop.installed().catch(() => []), name).best !== null);
          if (!there) return null;
        }
        if (to.do === 'open' || to.do === 'switch' || to.do === 'close' || to.do === 'responding') return run(`desktop.${to.do}`, { name });
        return run('desktop.resize', { name, state: to.do === 'minimise' ? 'minimised' : to.do === 'maximise' ? 'maximised' : 'restored' });
      }

      case 'ask':
        return null;
    }
  };

  const might = (text: string): boolean =>
    route(text) !== null || route(text, { activeApp: 'chrome.exe', lastUrl: 'https://example.com/' }) !== null;

  return {
    name: 'desktop',
    description: 'See and use the real screen, or work in the background, whichever was asked for.',
    // Above the understanding layer, which would take "close this window" for
    // one of Victor's own. What it does own is handed back by `claimed`.
    priority: 940,
    matches: (request) => asked.has(request.conversationId) || might(request.text),
    unavailableReason: () => null,
    execute: async (request) => {
      const waiting = asked.get(request.conversationId);
      asked.delete(request.conversationId);
      try {
        if (waiting !== undefined) {
          const place = pickPlace(request.text);
          if (place !== null) return await doIt(waiting[place], request.text, request.conversationId);
          // They moved on. The question is dropped, and this is a new request.
          if (!might(request.text)) return null;
        }

        const context: RouteContext = {};
        if (desktop !== null) {
          const front = await desktop.active().catch(() => null);
          if (front !== null) Object.assign(context, { activeApp: front.app });
        }
        const url = await options.lastUrl(request.conversationId);
        const to = route(request.text, { ...context, ...options.recent?.(request.conversationId), ...(url !== undefined ? { lastUrl: url } : {}) });
        if (to === null) return null;

        if (to.place === 'ask') {
          // With no desktop there is only one place, so there is no question.
          if (desktop === null) return null;
          asked.set(request.conversationId, { inside: to.inside, desktop: to.desktop });
          return { text: `${to.question}?`, handled: true };
        }
        return await doIt(to, request.text, request.conversationId);
      } catch (error) {
        const why = error !== null && typeof error === 'object' && 'userMessage' in error ? String(error.userMessage) : messageFrom(error);
        return { text: why, handled: false, failure: 'ACTION_FAILED' };
      }
    },
  };
}

/**
 * Looking something up with no place named, after everything else has had the
 * chance to say it meant them.
 */
export function researchTool(research: (query: string, conversationId: string) => Promise<VictorResponse>): VictorTool {
  const asks = (text: string) => {
    const to = route(text);
    return to?.place === 'inside' && to.do === 'research' ? to.query : null;
  };
  return {
    name: 'researchInBackground',
    description: 'Look something up on the web without touching the screen.',
    priority: 245,
    matches: (request) => asks(request.text) !== null,
    unavailableReason: () => null,
    execute: async (request) => research(asks(request.text) ?? '', request.conversationId),
  };
}

function refusal(text: string): VictorResponse {
  return { text, handled: false, failure: 'CAPABILITY_UNAVAILABLE' };
}

/** For the person, just the words. The framing is for a model. */
function plainWords(response: VictorResponse): VictorResponse {
  const start = response.text.indexOf('\n\n');
  if (!response.handled || start === -1 || !response.text.startsWith('What follows is')) return response;
  const words = response.text.slice(start + 2);
  return { ...response, text: words.length > 3000 ? `${words.slice(0, 3000).trimEnd()}...` : words };
}

/**
 * What would pressing this do that cannot be taken back?
 *
 * Moving around, opening, scrolling and typing are done when asked for. These
 * are not: each reaches somebody else, costs money, destroys something or
 * lowers a guard, and each is asked about every time, whatever the settings
 * say. The person sees the words on the button before it is pressed.
 *
 * Erring towards asking. A question too many is a moment; a message sent, an
 * order placed or a file gone is not.
 */
export type Consequence = 'sends' | 'buys' | 'deletes' | 'installs' | 'agrees' | 'changes security';

const BY_NAME: ReadonlyArray<readonly [Consequence, RegExp]> = [
  ['deletes', /\b(?:delete|remove|erase|discard|wipe|format|uninstall|empty (?:the )?(?:recycle )?(?:bin|trash)|clear (?:all|history|data|browsing)|don'?t save|overwrite|replace)\b/i],
  ['buys', /\b(?:buy|purchase|pay|checkout|check out|order|subscribe|donate|transfer|place (?:a |your )?bid|book now|start (?:free )?trial|upgrade|renew|add (?:to )?(?:cart|basket))\b/i],
  ['sends', /\b(?:send|reply|forward|post|publish|tweet|share|submit|comment|invite|call|dial|message)\b/i],
  ['installs', /\b(?:install|run anyway|update now|download and install)\b/i],
  ['changes security', /\b(?:turn off|disable|sign out|log ?out|log ?off|reset|unblock|revoke|trust|allow|grant|unlock|shut ?down|restart)\b/i],
  ['agrees', /\b(?:accept|agree|authori[sz]e|approve|confirm|sign)\b/i],
];

/** Answers that mean whatever the question above them was. */
const PLAIN_YES = /^(?:&?yes|ok|okay|continue|proceed|next|finish|apply|done|got it)$/i;

export function consequenceOf(name: string, around = ''): Consequence | null {
  for (const [what, pattern] of BY_NAME) if (pattern.test(name)) return what;
  if (PLAIN_YES.test(name.trim())) {
    for (const [what, pattern] of BY_NAME) if (pattern.test(around)) return what;
  }
  return null;
}

/** Where Enter sends what was typed. */
const TALKS = /^(?:whatsapp|telegram|discord|slack|teams|ms-teams|signal|messenger|skype|outlook|olk|hxoutlook|thunderbird|zoom)(?:\.root)?\.exe$/;
const TALKS_TITLE = /\b(?:gmail|outlook|inbox|whatsapp|messenger|discord|slack|teams|telegram|instagram|linkedin|messages|chat|compose|reddit|facebook)\b/i;
/** Where Enter is a new line and nothing more. */
const WRITES = /^(?:notepad|notepad\+\+|wordpad|winword|code|sublime_text|obsidian|onenote|onenoteim)\.exe$/;

export function consequenceOfKeys(
  keys: string,
  where: { app: string; title: string; focused?: { name: string; inPage: boolean } },
): Consequence | null {
  const chord = keys.toLowerCase().replace(/\s+/g, '');
  const last = chord.split('+').at(-1) ?? '';
  if (last === 'delete' || last === 'del') return WRITES.test(where.app) ? null : 'deletes';
  if (last !== 'enter' && last !== 'return') return null;
  if (WRITES.test(where.app)) return null;
  if (TALKS.test(where.app) || TALKS_TITLE.test(where.title)) return 'sends';
  // On a web page Enter submits whatever form the cursor is in, and there is
  // no telling which. A search box is the one that says what it is.
  if (where.focused?.inPage === true && !/\bsearch\b/i.test(where.focused.name)) return 'sends';
  return null;
}

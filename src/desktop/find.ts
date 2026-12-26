import type { Element, OpenWindow } from './port.js';

/** What a thing is called in conversation, against what Windows calls it. */
const ROLES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/\s*\b(?:button|btn)$/i, ['button', 'link', 'menu item']],
  [/\s*\b(?:link)$/i, ['link']],
  [/\s*\b(?:tab)$/i, ['tab']],
  [/\s*\b(?:text ?box|field|box|bar|input)$/i, ['edit', 'dropdown']],
  [/\s*\b(?:check ?box|tick ?box|option|toggle|switch)$/i, ['checkbox', 'radio', 'button']],
  [/\s*\b(?:menu)$/i, ['menu item', 'button']],
  [/\s*\b(?:icon|image|picture)$/i, ['image', 'button', 'item']],
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/&(?=\w)/g, '')
    .replace(/\s*\((?:ctrl|alt|shift|f\d)[^)]*\)\s*$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export interface Found<T> {
  readonly best: T | null;
  /** Equally good answers. More than one means it has to be asked about. */
  readonly among: readonly T[];
}

function pick<T>(scored: ReadonlyArray<{ item: T; score: number }>, floor: number): Found<T> {
  const good = scored.filter((entry) => entry.score >= floor).sort((a, b) => b.score - a.score);
  const top = good[0];
  if (top === undefined) return { best: null, among: [] };
  const level = good.filter((entry) => entry.score === top.score).map((entry) => entry.item);
  return { best: level.length === 1 ? top.item : null, among: level };
}

/** How well a name answers to some words. 0 is not at all. */
function closeness(name: string, words: string): number {
  if (name === '' || words === '') return 0;
  if (name === words) return 100;
  const have = name.split(' ');
  const want = words.split(' ');
  if (want.every((word, index) => have[index] === word)) return 80;
  if (want.every((word) => have.includes(word))) return 60;
  return want.join('').length >= 4 && name.includes(words) ? 40 : 0;
}

/**
 * The thing on screen somebody means by "the Save button".
 *
 * The kind of thing is a preference and not a requirement: what looks like a
 * button is often a link. The name is a requirement. Two that fit equally well
 * are both returned, because picking one is how the wrong Delete gets pressed.
 */
export function findElement(elements: readonly Element[], asked: string): Found<Element> {
  let words = asked.trim().replace(/^(?:the|a|an|my|this|that)\s+/i, '').replace(/^["“]|["”]$/g, '');
  let roles: readonly string[] = [];
  for (const [pattern, kinds] of ROLES) {
    if (pattern.test(words)) {
      const rest = words.replace(pattern, '').trim();
      roles = kinds;
      // "The box", with nothing before it: any field will do.
      words = rest;
      break;
    }
  }
  const wanted = plain(words);
  const usable = elements.filter((element) => element.enabled);

  if (wanted === '' && roles.length > 0) {
    const fields = usable.filter((element) => roles.includes(element.role));
    const focused = fields.filter((element) => element.focused);
    return pick((focused.length === 1 ? focused : fields).map((item) => ({ item, score: 50 })), 1);
  }

  const scored = usable.map((item) => {
    const close = closeness(plain(item.name), wanted);
    if (close === 0) return { item, score: 0 };
    const role = roles.length === 0 ? (item.pressable ? 4 : item.role === 'text' ? -8 : 0)
      : roles[0] === item.role ? 14 : roles.includes(item.role) ? 9 : -12;
    return { item, score: close + role };
  });
  return pick(scored, 30);
}

/** Names people use, for programs whose files are called something else. */
const CALLED: Readonly<Record<string, string>> = {
  'chrome.exe': 'Google Chrome', 'msedge.exe': 'Microsoft Edge', 'firefox.exe': 'Firefox', 'brave.exe': 'Brave',
  'explorer.exe': 'File Explorer', 'notepad.exe': 'Notepad', 'code.exe': 'Visual Studio Code', 'winword.exe': 'Word',
  'excel.exe': 'Excel', 'powerpnt.exe': 'PowerPoint', 'outlook.exe': 'Outlook', 'olk.exe': 'Outlook', 'ms-teams.exe': 'Teams',
  'spotify.exe': 'Spotify', 'discord.exe': 'Discord', 'steam.exe': 'Steam', 'slack.exe': 'Slack', 'whatsapp.exe': 'WhatsApp',
  'whatsapp.root.exe': 'WhatsApp', 'windowsterminal.exe': 'Terminal', 'powershell.exe': 'PowerShell', 'cmd.exe': 'Command Prompt',
  'taskmgr.exe': 'Task Manager', 'photoshop.exe': 'Photoshop', 'obs64.exe': 'OBS', 'vlc.exe': 'VLC', 'claude.exe': 'Claude',
  'systemsettings.exe': 'Settings', 'calculatorapp.exe': 'Calculator', 'mspaint.exe': 'Paint', 'acrobat.exe': 'Acrobat',
};

/** Store applications share one host process, and only the title says which. */
const HOSTS = new Set(['applicationframehost.exe', 'wwahost.exe']);

export function appName(window: Pick<OpenWindow, 'app' | 'title'>): string {
  const known = CALLED[window.app];
  if (known !== undefined) return known;
  if (window.app === '' || HOSTS.has(window.app)) return window.title.split(/\s[-–—|]\s/).at(-1)?.trim() || 'an application';
  const base = window.app.replace(/\.exe$/, '');
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** A window's title without its application's name on the end. */
export function subject(window: Pick<OpenWindow, 'app' | 'title'>): string {
  const name = plain(appName(window));
  const parts = window.title.split(/\s[-–—]\s/);
  while (parts.length > 1 && (plain(parts.at(-1) ?? '') === name || /^(?:google chrome|microsoft.? edge|personal|profile \d+)$/i.test((parts.at(-1) ?? '').trim()))) parts.pop();
  return parts.join(' - ').trim();
}

export function findWindow(windows: readonly OpenWindow[], asked: string): Found<OpenWindow> {
  const words = plain(asked.replace(/^(?:the|my)\s+/i, ''));
  const scored = windows.map((item) => ({
    item,
    score: Math.max(
      closeness(plain(appName(item)), words) + 5,
      closeness(plain(item.app.replace(/\.exe$/, '')), words) + 4,
      closeness(plain(item.title), words),
    ),
  }));
  const found = pick(scored, 40);
  // Several windows of one application: the one used last, which is first.
  if (found.best === null && found.among.length > 1 && new Set(found.among.map((w) => w.app)).size === 1) {
    return { best: found.among[0] ?? null, among: found.among };
  }
  return found;
}

export function findNamed<T extends { readonly name: string }>(list: readonly T[], asked: string): Found<T> {
  const words = plain(asked.replace(/^(?:the|my)\s+/i, ''));
  const found = pick(list.map((item) => ({ item, score: closeness(plain(item.name), words) })), 60);
  if (found.best !== null || found.among.length === 0) return found;
  // "Word" fits Word and WordPad's shortcut to it. The shortest is the plainest.
  const shortest = [...found.among].sort((a, b) => a.name.length - b.name.length);
  return shortest[0] !== undefined && shortest[0].name.length < (shortest[1]?.name.length ?? Infinity)
    ? { best: shortest[0], among: found.among }
    : found;
}

/** Where something is in its window, the way a person would point. */
export function whereabouts(
  thing: { x: number; y: number; width: number; height: number },
  window: { x: number; y: number; width: number; height: number },
): string {
  const across = (thing.x + thing.width / 2 - window.x) / Math.max(1, window.width);
  const down = (thing.y + thing.height / 2 - window.y) / Math.max(1, window.height);
  const row = down < 1 / 3 ? 'top' : down > 2 / 3 ? 'bottom' : 'middle';
  const column = across < 1 / 3 ? 'left' : across > 2 / 3 ? 'right' : '';
  if (row === 'middle') return column === '' ? 'in the middle' : `on the ${column}`;
  return column === '' ? `at the ${row}` : `at the ${row} ${column}`;
}

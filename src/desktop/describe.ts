import type { Desktop } from './Desktop.js';
import { appName, subject } from './find.js';
import type { Look, OpenWindow } from './port.js';

/**
 * What is on the screen, from what Windows says about it.
 *
 * Put together here from real answers, so "what's on my screen?" needs no
 * model and nothing leaves the computer. Whatever Windows did not say is left
 * out or said to be missing; there is no line here that fills a gap.
 */

const list = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const unique = (names: readonly string[]) => [...new Set(names.filter((name) => name !== ''))];

export function describeWindow(window: OpenWindow, look: Look | null, url: string | null, tabs: number, others: readonly OpenWindow[]): string {
  const app = appName(window);
  const about = subject(window);
  const site = url === null ? '' : ` at ${new URL(url).hostname.replace(/^www\./, '')}`;
  const said = [
    about === '' || about === app ? `You are using ${app}${site}` : `You are using ${app}, showing "${about}"${site}`,
  ];
  if (tabs > 1) said[0] += `, with ${tabs} tabs open`;
  if (!window.responding) said.push(`${app} has stopped responding`);

  if (look !== null) {
    const boxes = look.dialogs.filter((title) => title !== '');
    if (look.dialogs.length > 0) said.push(boxes.length > 0 ? `A box is open over it: ${list(boxes.map((title) => `"${title}"`))}` : 'A box is open over it');
    if (look.elements.some((element) => element.role === 'progress')) said.push('Something in it is still loading');
    const headings = unique(look.elements.filter((element) => element.role === 'heading' && element.name !== about).map((element) => element.name)).slice(0, 3);
    if (headings.length > 0) said.push(`${headings.length === 1 ? 'It is headed' : 'Its headings are'} ${list(headings.map((name) => `"${name}"`))}`);
  }

  const behind = unique(others.filter((other) => other.state !== 'minimised').map(appName)).filter((name) => name !== app).slice(0, 4);
  if (behind.length > 0) said.push(`Also open: ${list(behind)}`);
  return said.join('. ');
}

/** Look, and describe. Null when nothing is open. */
export async function describeScreen(desktop: Desktop): Promise<string | null> {
  const windows = await desktop.windows();
  const window = windows.find((open) => open.state !== 'minimised');
  if (window === undefined) return null;
  const look = window.responding ? await desktop.look(window).catch(() => null) : null;
  const chrome = window.app === 'chrome.exe' && look !== null;
  const text = describeWindow(
    window,
    look,
    chrome ? await desktop.chromeUrl().catch(() => null) : null,
    chrome ? look.elements.filter((element) => element.role === 'tab' && !element.inPage).length : 0,
    windows.filter((other) => other !== window),
  );
  return look === null || look.elements.length > 0
    ? text
    : `${text}. ${appName(window)} does not say what is inside its window, so that is all I can tell`;
}

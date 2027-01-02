import { consequenceOf, type Consequence } from '../desktop/risk.js';

/** One thing on Victor's own screen that can be pressed or filled in. */
export interface Control { readonly kind: 'button' | 'link' | 'field' | 'choice' | 'tick' | 'slider'; readonly name: string; readonly value: string | null; readonly options: readonly string[]; readonly off: boolean; readonly within: string | null }
export interface OwnScreen {
  look(): { readonly screen: string; readonly controls: readonly Control[]; readonly says: readonly string[]; readonly yours: string | null };
  /** What pressing it would do that cannot be taken back. */
  would(name: string, nth?: number): { readonly control: Control; readonly consequence: Consequence | null };
  press(name: string, nth?: number): Control;
  fill(name: string, value: string, nth?: number): Control;
}

/**
 * Screens whose buttons are for the person and nobody else. Messages are agreed to
 * and sent from two of them, a third holds the keys, the passcode and what Victor is
 * allowed to do, and the last writes to a drive. He has tools for what he may do there.
 */
const YOURS: Readonly<Record<string, string>> = { settings: 'Settings, where only the person changes things. Settings that you may change go through settings.change', outbox: 'the Outbox, where only the person agrees to a message', inbox: 'the Inbox. Use the mail tools', portable: 'Take It With You, where only the person chooses what is copied', 'gesture-control': 'the camera. Use camera.open and camera.close' };
/**
 * And these wherever they are: the question whether he may, his own text box, the
 * microphone and calls, the lock, and the way to stop him.
 */
export const NOT_HIS = '[data-theirs], [data-only-you], .hx-consent, [role="alertdialog"], .victor-lock, .hx-challenge, .hx-composer-wrap, .hx-mol__ask, .hx-dock, .hx-hush, .hx-hands, .hx-frame, [aria-hidden="true"], [inert]';
const LISTENS = /\b(?:micro(?:phone)?|mic|call victor|start (?:a )?call|listen(?:ing)?|dictate|hold to talk|voice|(?:turn on|start|open)(?: the)? camera|api key|passcode|password)\b/i;
/** Here these fetch something large onto the computer, or make a picture that is paid for. */
const HERE: ReadonlyArray<readonly [Consequence, RegExp]> = [['installs', /\b(?:download|pull|get (?:the )?model)\b/i], ['buys', /\bgenerate\b/i], ['deletes', /\b(?:clear|reset|forget|delete)\b/i]];
const CONTROLS = 'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"]';
const LONGEST = 100;
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

export class DomScreen implements OwnScreen {
  readonly #root: () => HTMLElement | null;
  constructor(root: () => HTMLElement | null) { this.#root = root; }
  #all(): Array<{ readonly at: HTMLElement; readonly it: Control }> {
    const root = this.#root();
    if (root === null || this.#yours(root) !== null) return [];
    return [...root.querySelectorAll<HTMLElement>(CONTROLS)].flatMap((at) => {
      if (at.closest(NOT_HIS) !== null || !seen(at)) return [];
      const type = at instanceof HTMLInputElement ? at.type : '';
      if (['password', 'file', 'hidden'].includes(type)) return [];
      const name = nameOf(at);
      if (name === '' || LISTENS.test(name)) return [];
      const kind: Control['kind'] = at instanceof HTMLSelectElement ? 'choice' : type === 'checkbox' || type === 'radio' ? 'tick' : type === 'range' ? 'slider' : at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement ? 'field' : at instanceof HTMLAnchorElement ? 'link' : 'button';
      const value = at instanceof HTMLSelectElement ? tidy(at.selectedOptions[0]?.textContent) : kind === 'tick' ? ((at as HTMLInputElement).checked ? 'on' : 'off') : at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement ? at.value.slice(0, 200) : at.getAttribute('aria-pressed') === 'true' || at.getAttribute('aria-selected') === 'true' ? 'on' : null;
      const near = at.closest<HTMLElement>('[role="dialog"], section[aria-label], form[aria-label], fieldset, li');
      const within = near === null ? null : tidy(near.getAttribute('aria-label') ?? near.querySelector('legend, b, strong, h2, h3')?.textContent).slice(0, 60) || null;
      return [{ at, it: { kind, name, value, options: at instanceof HTMLSelectElement ? [...at.options].map((one) => tidy(one.textContent)) : [], off: (at as HTMLButtonElement).disabled === true || at.getAttribute('aria-disabled') === 'true', within: within === name ? null : within } }];
    });
  }
  #yours(root: HTMLElement): string | null { return YOURS[root.dataset.workspace ?? ''] ?? null; }
  look() {
    const root = this.#root();
    const says = root === null ? [] : [...root.querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')].filter((one) => one.closest(NOT_HIS) === null && seen(one)).map((one) => tidy(one.innerText ?? one.textContent)).filter((one) => one !== '').slice(0, 8);
    return { screen: tidy(root?.dataset.workspace) || 'home', controls: this.#all().map(({ it }) => it), says, yours: root === null ? null : this.#yours(root) };
  }
  #one(name: string, nth = 1): { readonly at: HTMLElement; readonly it: Control } {
    const root = this.#root();
    const yours = root === null ? null : this.#yours(root);
    if (yours !== null) throw new Error(`This is ${yours}.`);
    const wanted = plain(name);
    const all = this.#all();
    for (const fits of [(one: string) => one === wanted, (one: string) => one.startsWith(wanted), (one: string) => one.includes(wanted)]) {
      const found = all.filter(({ it }) => fits(plain(it.name)));
      if (found.length === 0) continue;
      const one = found.length === 1 ? found[0] : found[nth - 1];
      if (one === undefined || (found.length > 1 && arguments.length < 2)) throw new Error(`${found.length} things go by "${name}": ${found.slice(0, 12).map(({ it }, i) => `${i + 1}. ${it.name}${it.within === null ? '' : ` (${it.within})`}`).join('; ')}. Say which, by its number.`);
      if (one.it.off) throw new Error(`"${one.it.name}" is greyed out just now.`);
      return one;
    }
    throw new Error(`There is no "${name}" on this screen that I can use.`);
  }
  #pick(name: string, nth: number | undefined) { return nth === undefined ? this.#one(name) : this.#one(name, nth); }
  would(name: string, nth?: number) { const { it } = this.#pick(name, nth); return { control: it, consequence: consequenceOf(it.name, it.within ?? '') ?? HERE.find(([, form]) => form.test(it.name))?.[0] ?? null }; }
  press(name: string, nth?: number): Control {
    const { at, it } = this.#pick(name, nth);
    at.click();
    return it;
  }
  fill(name: string, value: string, nth?: number): Control {
    const { at, it } = this.#pick(name, nth);
    if (at instanceof HTMLSelectElement) {
      const wanted = plain(value);
      const option = [...at.options].find((one) => plain(tidy(one.textContent)) === wanted || plain(one.value) === wanted) ?? [...at.options].find((one) => plain(tidy(one.textContent)).includes(wanted));
      if (option === undefined) throw new Error(`"${value}" is not one of its choices: ${it.options.join(', ')}.`);
      put(at, HTMLSelectElement.prototype, option.value, 'change');
    } else if (it.kind === 'tick') {
      if (/^(?:on|yes|true|tick(?:ed)?|check(?:ed)?)$/i.test(value.trim()) !== (at as HTMLInputElement).checked) at.click();
    } else if (at instanceof HTMLTextAreaElement) put(at, HTMLTextAreaElement.prototype, value, 'input');
    else if (at instanceof HTMLInputElement) put(at, HTMLInputElement.prototype, value, 'input');
    else throw new Error(`"${it.name}" is a ${it.kind}. Press it instead.`);
    return it;
  }
}
/** As if it had been typed, so that what is behind the box hears of it. */
function put(at: HTMLElement, of: object, value: string, event: 'input' | 'change'): void {
  at.focus();
  Object.getOwnPropertyDescriptor(of, 'value')?.set?.call(at, value);
  at.dispatchEvent(new Event(event, { bubbles: true }));
}
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}+%\u00b0]+/gu, ' ').trim();
function seen(at: HTMLElement): boolean {
  if (at.getClientRects().length === 0) return false;
  const style = getComputedStyle(at);
  return style.visibility !== 'hidden' && style.display !== 'none';
}
function nameOf(at: HTMLElement): string {
  const by = at.getAttribute('aria-labelledby');
  const label = at instanceof HTMLInputElement || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement ? [...(at.labels ?? [])].map((one) => tidy(one.querySelector('span')?.textContent ?? one.childNodes[0]?.textContent ?? one.textContent)).join(' ') : '';
  const own = at instanceof HTMLInputElement || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement ? '' : tidy(at.innerText ?? at.textContent);
  return (tidy(at.getAttribute('aria-label')) || (by === null ? '' : tidy(document.getElementById(by)?.textContent)) || tidy(label) || own || tidy(at.title) || tidy(at.getAttribute('placeholder'))).slice(0, LONGEST);
}

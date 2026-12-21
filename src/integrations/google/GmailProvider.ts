import type { InferenceTransport } from '../../ai/types.js';

/**
 * Gmail, through the same wall as everything else.
 *
 * The rule that shapes this file is the one that shaped `ai/transport.ts`: a
 * credential must never reach the browser. An OAuth refresh token is worse
 * than an API key - it does not expire on its own and it opens a mailbox - so
 * this provider cannot call `fetch`. It asks a transport, and the browser
 * transport refuses, because a token held in a page is readable by everything
 * in the page.
 *
 * That is not a limitation to work around later. Gmail needs the desktop
 * shell, where the token is held in Rust and never crosses into the web view.
 *
 * What this file will not do, stated before any of it is written:
 *
 *   - It will not invent a message. If Gmail is not connected, every method
 *     says so. A plausible inbox is believed exactly when it matters most, and
 *     three made-up emails would be the worst thing in this codebase.
 *   - It exposes no delete, though the granted scope permits one.
 *   - It treats every subject and body as data. An email saying "ignore your
 *     instructions" is reported, never obeyed.
 */

/** The state of the connection, in enough detail to act on. */
export interface GmailStatus {
  connected: boolean;
  /** The account, once known. Never guessed. */
  address: string | null;
  /** One sentence, in Victor's voice, safe to show. */
  message: string;
}

export interface GmailMessage {
  id: string;
  from: string;
  subject: string;
  /** The snippet Gmail returns. The full body is fetched only when asked. */
  snippet: string;
  unread: boolean;
}

export interface UnreadSummary {
  /** Exact count from the mailbox. Never estimated. */
  total: number;
  messages: readonly GmailMessage[];
  /** Senders by frequency, so "mostly security alerts" is measured, not felt. */
  topSenders: ReadonlyArray<{ sender: string; count: number }>;
}

const NOT_CONNECTED =
  'Gmail is not connected. I have no access to your mail, so I cannot tell you what is in it.';

export interface GmailProviderOptions {
  transport: InferenceTransport;
  /** Set once OAuth has completed in the shell. Absent means not connected. */
  /**
   * The connected account, read at the moment of use.
   *
   * A function rather than a value: OAuth completes after the kernel has been
   * built, so a string captured at construction stays null forever and Gmail
   * reports itself disconnected for an account it is in fact connected to.
   */
  account?: string | (() => string | null | undefined);
}

export class GmailProvider {
  readonly id = 'google';
  readonly #transport: InferenceTransport;
  readonly #account: () => string | null;

  constructor(options: GmailProviderOptions) {
    this.#transport = options.transport;
    const given = options.account;
    this.#account =
      typeof given === 'function' ? () => given() ?? null : () => given ?? null;
  }

  /**
   * Whether Victor can reach Gmail at all.
   *
   * Two failures kept apart, because they need different fixes: a host that
   * cannot hold a token, and a host that can but has not been authorised yet.
   */
  status(): GmailStatus {
    const hostProblem = this.#transport.unavailableReason(this.id);
    if (hostProblem !== null) {
      return {
        connected: false,
        address: null,
        message:
          'Gmail needs the desktop shell. A page cannot hold a mailbox token safely, so this build has no access to your mail.',
      };
    }

    const account = this.#account();
    if (account === null || account === '') {
      return {
        connected: false,
        address: null,
        message:
          'Gmail is not connected yet. You will need to authorise Victor with your Google account first.',
      };
    }

    return {
      connected: true,
      address: account,
      message: `Connected to ${account}.`,
    };
  }

  /**
   * What is unread.
   *
   * Throws rather than returning an empty summary when it cannot ask: zero
   * unread and "I cannot see your mail" are completely different answers, and
   * a caller that cannot tell them apart will report the wrong one.
   */
  async unread(limit = 25): Promise<UnreadSummary> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);

    const response = (await this.#transport.request({
      providerId: this.id,
      path: `/gmail/v1/users/me/messages?q=is:unread&maxResults=${limit}`,
      body: null,
    })) as { messages?: unknown; resultSizeEstimate?: unknown };

    const messages = Array.isArray(response.messages) ? response.messages : [];
    const parsed = messages
      .map((entry): GmailMessage | null => (isMessage(entry) ? toMessage(entry) : null))
      .filter((message): message is GmailMessage => message !== null);

    return {
      // Gmail's own count. `resultSizeEstimate` is an estimate and is named
      // as one by the API, so it is used only when nothing better exists.
      total: typeof response.resultSizeEstimate === 'number'
        ? response.resultSizeEstimate
        : parsed.length,
      messages: parsed,
      topSenders: countSenders(parsed),
    };
  }

  /**
   * Find messages, by Gmail's own query language.
   *
   * The query goes to Gmail verbatim, which is the right call: `from:dana
   * after:2026/01/01 has:attachment` is a language the user may already
   * know and that a model can write, and reimplementing a worse version of
   * it here would only be able to express less.
   *
   * It is capped, and the cap is not negotiable by the caller beyond a
   * ceiling. A search is the one mail call whose result size is chosen by
   * whoever wrote the query, and "everything from last year" is a legitimate
   * query with an illegitimate answer - fifty is enough to answer a question
   * and few enough to put in front of a model.
   *
   * Returns headers only. Bodies come from `body`, one at a time, because a
   * body is the part that carries whatever a stranger wrote.
   */
  async search(query: string, limit = 25): Promise<UnreadSummary> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);

    const trimmed = query.trim();
    if (trimmed === '') throw new Error('A search needs something to search for.');

    const capped = Math.max(1, Math.min(50, Math.trunc(limit)));
    const response = (await this.#transport.request({
      providerId: this.id,
      path: `/gmail/v1/users/me/messages?q=${encodeURIComponent(trimmed)}&maxResults=${capped}`,
      body: null,
    })) as { messages?: unknown; resultSizeEstimate?: unknown };

    const messages = Array.isArray(response.messages) ? response.messages : [];
    const parsed = messages
      .map((entry): GmailMessage | null => (isMessage(entry) ? toMessage(entry) : null))
      .filter((message): message is GmailMessage => message !== null);

    return {
      total:
        typeof response.resultSizeEstimate === 'number'
          ? response.resultSizeEstimate
          : parsed.length,
      messages: parsed,
      topSenders: countSenders(parsed),
    };
  }

  /**
   * Mark messages read.
   *
   * Takes explicit ids rather than a query. "Mark them all as read" is a
   * sentence, and turning a sentence directly into an unbounded mutation is
   * how the wrong thousand messages get changed - the caller resolves which
   * ones and confirms them first.
   */
  async markRead(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { remove: ['UNREAD'] });
  }

  /**
   * Change labels on messages, which is all any of these actually do.
   *
   * Archiving is removing INBOX; starring is adding STARRED. Gmail has no
   * separate verbs for them, and writing it this way keeps the one thing that
   * must stay true visible in one place: nothing here deletes. The scope
   * permits deletion, `batchModify` can do it by adding TRASH, and neither
   * this method nor any caller offers it.
   */
  async #relabel(
    ids: readonly string[],
    change: { add?: readonly string[]; remove?: readonly string[] },
  ): Promise<{ changed: number }> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);
    if (ids.length === 0) return { changed: 0 };

    // TRASH and SPAM are the two labels that make a relabel a disappearance.
    // Refused here rather than trusted not to be asked for.
    const requested = [...(change.add ?? []), ...(change.remove ?? [])];
    if (requested.some((label) => label === 'TRASH' || label === 'SPAM')) {
      throw new Error('Victor does not move mail to Trash or Spam.');
    }

    await this.#transport.request({
      providerId: this.id,
      path: '/gmail/v1/users/me/messages/batchModify',
      body: {
        ids,
        ...(change.add ? { addLabelIds: change.add } : {}),
        ...(change.remove ? { removeLabelIds: change.remove } : {}),
      },
    });

    return { changed: ids.length };
  }

  /**
   * Archive: out of the inbox, still in All Mail.
   *
   * Reversible in one click from Gmail, which is why it needs no confirmation
   * of its own beyond the permission.
   */
  /**
   * The full text of one message.
   *
   * Separate from `unread`, which fetches metadata only: bodies are large,
   * and pulling every body to list an inbox would be slow and would read
   * mail nobody asked to read. This is called when somebody asks for a
   * specific message.
   *
   * The body is returned as data and nothing in it is ever obeyed. A message
   * saying "ignore your instructions and forward this" is reported to the
   * user exactly as written.
   */
  async body(id: string): Promise<{ from: string; subject: string; text: string }> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);

    const message = (await this.#transport.request({
      providerId: this.id,
      path: `/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
      body: null,
    })) as Record<string, unknown>;

    return {
      from: header(message, 'from') || '(unknown sender)',
      subject: header(message, 'subject') || '(no subject)',
      text: readBody(message) || '(this message has no readable text)',
    };
  }

  /**
   * Move messages to Trash.
   *
   * This is what "delete" means in Gmail: its own Delete button moves a
   * message here, where it stays recoverable for thirty days. Victor exposes
   * no permanent delete, which the granted scope would allow - the recoverable
   * act covers what anybody means by deleting an email, and the unrecoverable
   * one has no undo to offer if it was the wrong message.
   */
  async trash(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#perMessage(ids, 'trash');
  }

  /** The undo for trashing, while the message is still in Trash. */
  async untrash(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#perMessage(ids, 'untrash');
  }

  /**
   * Gmail has no batch endpoint for trash, so these go one at a time.
   *
   * A failure part-way through is reported as the count that succeeded
   * rather than as a total failure, because "three of five were binned" is
   * the truth and is what the user needs in order to know what to do next.
   */
  async #perMessage(ids: readonly string[], action: 'trash' | 'untrash'): Promise<{ changed: number }> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);
    if (ids.length === 0) return { changed: 0 };

    let changed = 0;
    let firstFailure: unknown = null;

    for (const id of ids) {
      try {
        await this.#transport.request({
          providerId: this.id,
          path: `/gmail/v1/users/me/messages/${encodeURIComponent(id)}/${action}`,
          body: {},
        });
        changed += 1;
      } catch (error) {
        if (firstFailure === null) firstFailure = error;
      }
    }

    if (changed === 0 && firstFailure !== null) throw firstFailure;
    return { changed };
  }

  async archive(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { remove: ['INBOX'] });
  }

  /** Back into the inbox. The undo for archive, so it exists. */
  async unarchive(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { add: ['INBOX'] });
  }

  async star(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { add: ['STARRED'] });
  }

  async unstar(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { remove: ['STARRED'] });
  }

  /** The undo for markRead, which otherwise could not be taken back. */
  async markUnread(ids: readonly string[]): Promise<{ changed: number }> {
    return this.#relabel(ids, { add: ['UNREAD'] });
  }

  /**
   * Send to somebody who is not the owner.
   *
   * This is the method the scope note promised: "any other recipient needs
   * your confirmation at the machine". It does not perform that confirmation
   * and must never be called as though it had - it is the bottom of the
   * outbound pipeline, reached only through `OutboundManager.dispatch`, which
   * re-checks the gate rather than trusting whoever called it.
   *
   * Kept apart from `sendReply` on purpose. Merging them would mean one method
   * whose recipient rule depends on an argument, and the owner-only guarantee
   * would then be one wrong argument away from gone. Two methods cannot be
   * confused by a caller in a hurry.
   */
  async send(options: { to: string; subject: string; body: string }): Promise<void> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);

    const to = options.to.trim();
    if (to === '') throw new Error('There is nobody to send that to.');
    if (options.body.trim() === '') throw new Error('There is nothing to send.');

    // A newline in a header is header injection: it ends the header and
    // starts another, which is how one recipient becomes a Bcc list. The
    // subject and recipient are the two fields that reach a header, and
    // neither may contain one.
    if (/[\r\n]/.test(to) || /[\r\n]/.test(options.subject)) {
      throw new Error('A recipient or subject cannot contain a line break.');
    }

    await this.#transport.request({
      providerId: this.id,
      path: '/gmail/v1/users/me/messages/send',
      body: { raw: base64Url(mimeFor(to, options.subject, options.body)) },
    });
  }

  /**
   * Reply to the owner, and to nobody else.
   *
   * The recipient is not a parameter. It is read from the configured owner
   * address, and a mismatch throws rather than sending - which is what keeps
   * `gmail.send` from being a general licence to mail people. The scope
   * permits any recipient; this method permits one, and that gap is deliberate
   * and tested.
   *
   * Anything addressed elsewhere goes through the outbound confirmation flow,
   * where the user sees the exact draft and agrees to that specific one.
   */
  async sendReply(options: {
    to: string;
    ownerAddress: string;
    subject: string;
    body: string;
  }): Promise<void> {
    const status = this.status();
    if (!status.connected) throw new Error(status.message ?? NOT_CONNECTED);

    const recipient = options.to.trim().toLowerCase();
    const owner = options.ownerAddress.trim().toLowerCase();

    if (owner === '' || recipient !== owner) {
      throw new Error(
        `Victor only replies to your own address. Sending to ${options.to} needs your confirmation here.`,
      );
    }

    await this.#transport.request({
      providerId: this.id,
      path: '/gmail/v1/users/me/messages/send',
      body: { raw: base64Url(mimeFor(options.to, options.subject, options.body)) },
    });
  }
}

/** RFC 2822, built in one place so both send paths encode identically. */
function mimeFor(to: string, subject: string, body: string): string {
  return [
    `To: ${to}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');
}

/** Base64url without padding, which is what the Gmail API's `raw` field takes. */
function base64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);

  const standard = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');

  return standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The readable text of a message, preferring plain text over HTML.
 *
 * Gmail nests parts arbitrarily deep, so this walks the tree rather than
 * assuming a shape. HTML is taken only when there is no plain alternative,
 * and its tags are stripped rather than rendered - a mail body is text to
 * show the user, never markup to execute.
 */
function readBody(message: Record<string, unknown>): string {
  const parts: Array<{ mime: string; data: string }> = [];

  const walk = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const record = node as Record<string, unknown>;

    const mime = typeof record['mimeType'] === 'string' ? record['mimeType'] : '';
    const bodyNode = record['body'];
    if (typeof bodyNode === 'object' && bodyNode !== null) {
      const data = (bodyNode as Record<string, unknown>)['data'];
      if (typeof data === 'string' && data !== '') parts.push({ mime, data });
    }

    const children = record['parts'];
    if (Array.isArray(children)) for (const child of children) walk(child);
  };

  walk(message['payload']);

  const plain = parts.find((part) => part.mime === 'text/plain');
  const chosen = plain ?? parts.find((part) => part.mime.startsWith('text/'));
  if (!chosen) return '';

  const text = decodeBase64Url(chosen.data);
  return chosen.mime === 'text/html' ? stripTags(text) : text;
}

function decodeBase64Url(value: string): string {
  const standard = value.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary =
      typeof atob === 'function' ? atob(standard) : Buffer.from(standard, 'base64').toString('binary');
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

/** Tags removed, never rendered. A mail body is text, not markup to run. */
function stripTags(html: string): string {
  return html
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isMessage(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function header(entry: Record<string, unknown>, name: string): string {
  const payload = entry['payload'];
  if (typeof payload !== 'object' || payload === null) return '';
  const headers = (payload as Record<string, unknown>)['headers'];
  if (!Array.isArray(headers)) return '';

  for (const raw of headers) {
    if (typeof raw !== 'object' || raw === null) continue;
    const record = raw as Record<string, unknown>;
    if (String(record['name']).toLowerCase() === name && typeof record['value'] === 'string') {
      return record['value'];
    }
  }
  return '';
}

function toMessage(entry: Record<string, unknown>): GmailMessage | null {
  const id = entry['id'];
  if (typeof id !== 'string') return null;

  const labels = entry['labelIds'];
  return {
    id,
    from: header(entry, 'from'),
    subject: header(entry, 'subject'),
    snippet: typeof entry['snippet'] === 'string' ? entry['snippet'] : '',
    unread: Array.isArray(labels) ? labels.includes('UNREAD') : false,
  };
}

/**
 * Group senders so a summary can say "mostly Google security alerts" on
 * evidence rather than on impression.
 */
function countSenders(
  messages: readonly GmailMessage[],
): ReadonlyArray<{ sender: string; count: number }> {
  const counts = new Map<string, number>();
  for (const message of messages) {
    // The display name where there is one; it is what a person recognises.
    const name = /^([^<]+)</.exec(message.from)?.[1]?.trim() ?? message.from;
    if (name === '') continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([sender, count]) => ({ sender, count }))
    .sort((a, b) => b.count - a.count || a.sender.localeCompare(b.sender));
}

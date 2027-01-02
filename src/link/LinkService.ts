import type { Logger } from '@hx/core';
import { ReplayMemory, WIRE_REFUSAL, importLinkKey } from '@hx/link';
import type { ScopeAllowed } from '@hx/link';
import type { KeyValueStore } from '@hx/storage';
import { LINK_PATH, linkHandler } from '@hx/wire';
import type { Delivery, Reply } from '@hx/wire';

import type { ConversationStore } from '../conversations/ConversationStore.js';
import type { MemoryManager } from '../memory/MemoryManager.js';
import { LinkKeys } from './LinkKeys.js';
import { LinkOutbox } from './Outbox.js';
import { LinkReceiver } from './Receiver.js';

/**
 * Victor's end of the link, whole.
 *
 * The desktop shell holds the socket and knows nothing about the protocol: it
 * passes a request body in as text and sends whatever text comes back. So the
 * entire surface it needs is `answer`, and everything that decides anything —
 * the signature, the permission, where an item is kept — is on this side.
 */

const REFUSED = JSON.stringify({ ok: false, answer: WIRE_REFUSAL });

export interface LinkServiceOptions {
  readonly memory: MemoryManager;
  readonly conversations: ConversationStore;
  readonly store: KeyValueStore;
  readonly logger: Logger;
  /**
   * Whether what is stored survives a restart.
   *
   * Victor still opens when its database will not, on a store that lives in
   * memory. The portable side deletes on an acknowledgement, so accepting a
   * deposit in that state would lose it at the next restart.
   */
  readonly durable: boolean;
  readonly now?: () => number;
  /**
   * Whether a category is still switched on. Read from settings by whoever
   * builds this, and consulted per request rather than captured once.
   */
  readonly allowed: ScopeAllowed;
}

export class LinkService {
  readonly keys: LinkKeys;
  readonly receiver: LinkReceiver;
  readonly outbox: LinkOutbox;
  readonly #options: LinkServiceOptions;
  readonly #logger: Logger;
  /** Shared across every request, or there is no defence against a replay. */
  readonly #seen = new ReplayMemory();

  constructor(options: LinkServiceOptions) {
    this.#options = options;
    this.#logger = options.logger.child('link');
    this.keys = new LinkKeys(options);
    this.receiver = new LinkReceiver(options);
    this.outbox = new LinkOutbox({ ...options, receiver: this.receiver });
  }

  /** Answer one request body, as text in and text out. Never throws. */
  async answer(raw: string): Promise<string> {
    try {
      const key = await this.keys.get();
      if (key === null) return REFUSED;

      const handle = linkHandler({
        self: 'victor',
        key: await importLinkKey(key),
        grant: () => this.outbox.grant(),
        memory: this.#seen,
        receive: (delivery) => this.#receive(delivery),
        log: (record) => this.#logger.info('Link request.', { ...record }),
        ...(this.#options.now === undefined ? {} : { now: this.#options.now }),
      });
      const response = await handle(
        new Request(`http://link.invalid${LINK_PATH}`, { method: 'POST', body: raw }),
      );
      return response.status === 200 ? await response.text() : REFUSED;
    } catch (error) {
      this.#logger.error('A link request could not be answered.', error);
      return REFUSED;
    }
  }

  async #receive(delivery: Delivery): Promise<Reply | void> {
    // Proves the keys match and asks for nothing.
    if (delivery.kind === 'ping') return;

    if (delivery.kind === 'task' && delivery.scope === 'notes.read') {
      return { scope: 'notes.read', body: { notes: await this.outbox.collect() } };
    }

    if (!this.#options.durable) {
      throw new Error('nothing stored now would survive a restart');
    }
    return this.receiver.receive(delivery);
  }
}

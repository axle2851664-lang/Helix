/**
 * The link's listener, where there is a desktop shell to hold the socket.
 *
 * The shell raises `link:request` with a body; this answers it and hands the
 * answer back. A request that goes unanswered is refused by the shell after
 * its own timeout, which leaves the sender holding its copy.
 */

export interface LinkRequestEvent {
  readonly id: number;
  readonly body: string;
}

export interface ShellLinkOptions {
  readonly answer: (body: string) => Promise<string>;
  readonly invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  readonly listen: (
    event: string,
    handler: (payload: LinkRequestEvent) => void,
  ) => Promise<() => void>;
}

export type ShellLinkStatus =
  | { readonly state: 'off' }
  | { readonly state: 'listening'; readonly port: number }
  | { readonly state: 'failed'; readonly reason: string };

export class ShellLink {
  readonly #options: ShellLinkOptions;
  readonly #listeners = new Set<() => void>();
  #subscribed = false;
  #status: ShellLinkStatus = { state: 'off' };

  constructor(options: ShellLinkOptions) {
    this.#options = options;
  }

  get status(): ShellLinkStatus {
    return this.#status;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async start(port: number, ranges: string): Promise<void> {
    try {
      // Subscribed before the port opens, so no request arrives unheard.
      if (!this.#subscribed) {
        await this.#options.listen('link:request', (request) => {
          void this.#answer(request);
        });
        this.#subscribed = true;
      }
      await this.#options.invoke('start_link_listener', { port, ranges });
      this.#set({ state: 'listening', port });
    } catch (error) {
      this.#set({ state: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
  }

  async stop(): Promise<void> {
    if (this.#status.state === 'off') return;
    await this.#options.invoke('stop_link_listener');
    this.#set({ state: 'off' });
  }

  async #answer(request: LinkRequestEvent): Promise<void> {
    const body = await this.#options.answer(request.body);
    await this.#options.invoke('link_reply', { id: request.id, body });
  }

  #set(status: ShellLinkStatus): void {
    this.#status = status;
    for (const listener of this.#listeners) listener();
  }
}

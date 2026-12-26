/**
 * Binding the handler to a Node server.
 *
 * The handler itself is written against the Fetch API so it is not tied to any
 * one runtime. Something still has to carry bytes off a socket into a
 * `Request`, and on Victor's side that something is Node, so the adapter ships
 * here rather than being left as an exercise — a handler nothing can run is a
 * handler nobody has tested.
 *
 * Deliberately in its own module and its own export path, so a browser build
 * importing `@hx/wire` never pulls Node types in behind it.
 *
 * The shapes are structural rather than imported from `node:http`: it keeps
 * this file free of a runtime dependency on Node, and it is the whole of what
 * is actually used.
 */

export interface NodeRequestLike {
  readonly method?: string | undefined;
  readonly url?: string | undefined;
  readonly headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Uint8Array) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  on(event: 'error', listener: (cause: Error) => void): unknown;
}

export interface NodeResponseLike {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
}

export interface NodeAdapterOptions {
  /**
   * The origin to resolve the request path against.
   *
   * Node gives a path, not a URL, and `Request` needs an absolute one. This is
   * never used to decide anything — the handler reads only the pathname — so
   * any syntactically valid origin works and the default is fine.
   */
  readonly origin?: string;
  /** Refuse a body larger than this before it is buffered. Matches the handler. */
  readonly maxBytes?: number;
}

/**
 * Wrap a Fetch-style handler as a Node request listener.
 *
 * The cap is enforced here as well as inside the handler, because by the time
 * the handler sees a `Request` the bytes have already been read off the
 * socket. Two caps on the same number is not redundancy for its own sake: this
 * one is the one that stops the memory being used.
 */
export function nodeListener(
  handle: (request: Request) => Promise<Response>,
  options: NodeAdapterOptions = {},
): (request: NodeRequestLike, response: NodeResponseLike) => void {
  const origin = options.origin ?? 'http://link.invalid';
  const maxBytes = options.maxBytes ?? 64 * 1024;

  return (incoming, outgoing) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let refused = false;

    incoming.on('data', (chunk) => {
      if (refused) return;
      total += chunk.byteLength;
      if (total > maxBytes) {
        refused = true;
        outgoing.writeHead(413);
        outgoing.end();
        return;
      }
      chunks.push(chunk);
    });

    incoming.on('error', () => {
      if (refused) return;
      refused = true;
      outgoing.writeHead(400);
      outgoing.end();
    });

    incoming.on('end', () => {
      if (refused) return;
      void (async () => {
        try {
          const method = incoming.method ?? 'GET';
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (typeof value === 'string') headers.set(name, value);
          }

          // GET and HEAD may not carry a body, so the two cases build the
          // init separately rather than spreading a maybe-undefined in.
          const init: RequestInit =
            method === 'GET' || method === 'HEAD'
              ? { method, headers }
              : { method, headers, body: join(chunks, total) as BufferSource };
          const request = new Request(new URL(incoming.url ?? '/', origin), init);

          const response = await handle(request);
          const out: Record<string, string> = {};
          response.headers.forEach((value, name) => {
            out[name] = value;
          });
          outgoing.writeHead(response.status, out);
          outgoing.end(await response.text());
        } catch {
          // A failure here is this side's, not the sender's, and it must not
          // be mistaken for a protocol answer: no body, and a status the
          // client reports as "did not get there" rather than as a refusal.
          outgoing.writeHead(500);
          outgoing.end();
        }
      })();
    });
  };
}

function join(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const joined = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  return joined;
}

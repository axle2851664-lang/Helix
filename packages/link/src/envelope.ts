/**
 * The envelope AXUM and Victor exchange, and its canonical encoding.
 *
 * A signed envelope, not a prompt. The distinction is the whole design: what
 * crosses this link is structured data with a stated purpose, matched against
 * the receiver's own registered tools. Nothing in `body` is ever interpolated
 * into a system prompt, so a `task` from AXUM reaches Victor the same way a
 * typed instruction does and gets the same scrutiny.
 *
 * Nothing here performs any I/O, and nothing here knows about a transport.
 * That is deliberate: the protocol has to be fully testable before anything
 * depends on it, and a protocol whose tests need a socket is a protocol whose
 * edge cases go untested.
 */

/** Protocol version. An envelope declaring anything else is refused outright. */
export const LINK_VERSION = 1;

/** The two identities, named. There is no wildcard and no third party. */
export const LINK_IDENTITIES = ['axum', 'victor'] as const;
export type LinkIdentity = (typeof LINK_IDENTITIES)[number];

/**
 * What an envelope is permitted to ask for.
 *
 * A closed enumeration, each entry independently grantable and revocable, and
 * **defaulting to none**. A valid signature proves who sent an envelope; it
 * entitles the sender to nothing. That separation is the rule the rest of this
 * package rests on, and `authorise.ts` is where it is enforced.
 *
 * Adding a scope here is a deliberate act. It must be something the receiving
 * side can actually refuse, and something a user would recognise if they read
 * it in a permission list.
 */
export const LINK_SCOPES = [
  'notes.read',
  'notes.write',
  'memory.read',
  /**
   * Depositing conversation history on the host side.
   *
   * Added because Exit needs a name for what it is doing, and `notes.write`
   * was not it: a scope is what a person reads in a permission list before
   * agreeing to it, and carrying conversations under a scope that says "notes"
   * would be a mislabelled permission, which is worse than a missing one.
   *
   * It was introduced ungranted and granted afterwards, by the person who owns
   * both sides, once they had seen what it was for. That order is the point of
   * having scopes at all, and it is worth recording here because the comment
   * outlives the conversation: this permission exists because someone chose
   * it, not because a feature needed it to work.
   *
   * A deposit, not a read — see `memory.read`, which remains separate and
   * ungranted.
   */
  'memory.write',
  'files.summarise',
  'task.analyse',
  'settings.read',
] as const;
export type LinkScope = (typeof LINK_SCOPES)[number];

export const LINK_KINDS = ['task', 'result', 'data', 'ping', 'error'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** An envelope before it is signed. Every field is covered by the signature. */
export interface UnsignedEnvelope {
  v: typeof LINK_VERSION;
  /** Unique per message, for correlation and for the audit log on both sides. */
  id: string;
  from: LinkIdentity;
  to: LinkIdentity;
  /** Unix milliseconds, checked against a bounded window. */
  issued: number;
  /** Random, remembered for the window's length so a capture cannot be reused. */
  nonce: string;
  scope: LinkScope;
  kind: LinkKind;
  /** Data. Never a prompt. */
  body: unknown;
}

export interface LinkEnvelope extends UnsignedEnvelope {
  /** HMAC-SHA-256 over the canonical encoding of every other field, base64url. */
  mac: string;
}

/**
 * Deterministic JSON: object keys sorted, recursively.
 *
 * `JSON.stringify` preserves insertion order, so two objects that are equal
 * can serialise differently and produce different signatures. A sender and a
 * receiver that disagree about key order would see every envelope as forged,
 * which is the kind of failure that looks like an attack and is not.
 *
 * Values JSON cannot round-trip are refused rather than coerced. `undefined`
 * silently disappears from an object and `NaN` silently becomes `null`, and
 * either would mean the bytes signed were not the bytes meant.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError('canonicalJson: ' + String(value) + ' cannot be signed.');
      }
      return JSON.stringify(value);
    case 'object':
      break;
    default:
      // undefined, function, symbol, bigint.
      throw new TypeError('canonicalJson: a ' + typeof value + ' cannot be signed.');
  }

  if (Array.isArray(value)) {
    return '[' + value.map((entry) => canonicalJson(entry)).join(',') + ']';
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const entry = record[key];
    // An explicit `undefined` property is dropped by JSON.stringify; dropping
    // it here too, rather than throwing, keeps `{ a: 1, b: undefined }` and
    // `{ a: 1 }` signing identically - which is what a receiver will see after
    // the wire round-trip anyway.
    if (entry === undefined) continue;
    parts.push(JSON.stringify(key) + ':' + canonicalJson(entry));
  }
  return '{' + parts.join(',') + '}';
}

/**
 * The exact bytes the MAC covers.
 *
 * Length-prefixed rather than delimiter-joined. A plain join is ambiguous:
 * `from: 'ax', to: 'um'` and `from: 'axum', to: ''` would produce the same
 * string, and an attacker who can influence two adjacent fields can shift the
 * boundary between them while keeping the signature valid. Prefixing each
 * field with its length makes the encoding injective.
 */
export function canonicalEncoding(envelope: UnsignedEnvelope): string {
  const fields = [
    String(envelope.v),
    envelope.id,
    envelope.from,
    envelope.to,
    String(envelope.issued),
    envelope.nonce,
    envelope.scope,
    envelope.kind,
    canonicalJson(envelope.body),
  ];
  return fields.map((field) => String(field.length) + ':' + field).join('|');
}

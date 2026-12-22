import { LINK_SCOPES } from './envelope.js';
import type { LinkScope } from './envelope.js';

/**
 * Authorisation, kept firmly apart from authentication.
 *
 * A valid MAC proves an envelope came from the other side. It entitles that
 * side to nothing. Everything in this file is about the second question, and
 * the reason it is a separate file is that the two have been conflated in every
 * remote-command design this project has built so far - `relay/command.ts` had
 * to say it out loud in a comment, and `listen.rs` says it again.
 *
 * The default is **no scopes**. Not "all", not "the safe ones": a grant has to
 * be an act, so that a mistake in wiring produces a refusal rather than access.
 */

/** A set of granted scopes. Build it with `grantScopes`; it is never implicit. */
export type ScopeGrant = ReadonlySet<LinkScope>;

/** No scopes at all. The starting state, and what an unconfigured link has. */
export const NO_SCOPES: ScopeGrant = new Set<LinkScope>();

/**
 * Build a grant from whatever was stored, discarding anything unrecognised.
 *
 * Stored grants are untrusted input for the same reason settings are: they can
 * be stale, hand-edited, or written by a build that had a scope this one does
 * not. An unknown entry is dropped rather than carried, because a scope this
 * build cannot refuse is a scope this build cannot honour either.
 */
export function grantScopes(stored: readonly string[]): ScopeGrant {
  const known = new Set<string>(LINK_SCOPES);
  return new Set(stored.filter((entry): entry is LinkScope => known.has(entry)));
}

export function isLinkScope(value: unknown): value is LinkScope {
  return typeof value === 'string' && (LINK_SCOPES as readonly string[]).includes(value);
}

export interface ScopeRefusal {
  granted: false;
  scope: string;
  /** For the local log. Never sent back - see `wireAnswer` in verify.ts. */
  detail: string;
}

export type ScopeDecision = { granted: true; scope: LinkScope } | ScopeRefusal;

/** Whether a grant covers one scope. The only question this module answers. */
export function authorise(scope: unknown, grant: ScopeGrant): ScopeDecision {
  if (!isLinkScope(scope)) {
    return {
      granted: false,
      scope: String(scope),
      detail: 'Not a scope this build defines.',
    };
  }
  if (!grant.has(scope)) {
    return {
      granted: false,
      scope,
      detail: 'The scope exists but has not been granted on this side.',
    };
  }
  return { granted: true, scope };
}

/**
 * Scopes that must never be reachable through the link, whatever is granted.
 *
 * Not a list of scopes - a statement that the list contains none of them. The
 * link may carry a *request* to send, spend or delete; it may not carry the
 * authorisation. That confirmation happens in front of the user, through the
 * per-draft gate in `src/outbound/outbound.ts`, because a remote channel is
 * the wrong place for an irreversible action however well authenticated it is.
 * A forger who defeated the secret would otherwise simply confirm their own
 * request.
 *
 * This is a test, not a filter: it asserts that no scope in `LINK_SCOPES`
 * authorises an outward or irreversible action, so adding one that does fails
 * the build rather than quietly widening the link.
 */
export const OUTWARD_ACTION_WORDS = ['send', 'call', 'pay', 'spend', 'delete', 'post'] as const;

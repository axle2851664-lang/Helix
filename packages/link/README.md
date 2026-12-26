# `@hx/link`

The AXUM ↔ Victor protocol: signed envelopes, a bounded replay window, and
scopes that default to none.

**Nothing here opens a socket, reads a file, or knows a hostname.** The
protocol had to be completely testable before anything depended on it, and a
protocol whose tests need a network is a protocol whose edge cases are
untested. 67 tests, all of them on pure functions and an injected clock.

## The two rules it exists to hold

**1. A signature proves who, not what they may do.** Authentication and
authorisation are separate files, checked in that order, and the scope grant
defaults to empty. A valid MAC proves an envelope came from the other side; it
entitles that side to nothing.

**2. The body is data.** It is never interpolated into a prompt. A `task`
envelope reaches the receiver the way a typed instruction does, through the
orchestrator's own tool matching, and gets the same scrutiny.

## Why a MAC and not a shared key in the body

`src-tauri/src/listen.rs` compares a bare key carried in the request. That
authenticates the *sender* but does not bind the key to the *message*, so
anyone who observes one accepted request can replay it verbatim, forever.
Signing the content binds the two together. `issued` + `nonce` + a sixty-second
window closes what remains.

The window is short because both ends are machines with clocks, not people
typing. A long window is a long replay opportunity and buys only tolerance for
clocks nobody is synchronising.

## The check order is part of the design

Shape → version → recipient → MAC → freshness → replay → scope.

Everything before the MAC is cheap and cannot be influenced into doing work.
Everything after it is reached only by a sender who already proved they hold
the key — **in particular the nonce is recorded after the MAC passes**, so an
unauthenticated flood cannot fill the replay memory. There is a test for
exactly that.

`ReplayMemory.admit` checks and records in one call, because two calls is a
race: between a `seen` and a `remember`, a second copy of the same envelope can
pass. A receiver that checks and then records has a replay window of its own
making.

## Refusals carry no information

Locally every refusal has a distinct reason and a sentence, because that is
what makes a log worth reading. On the wire there is exactly one answer:
`refused`. Telling a sender *why* builds an oracle — anyone can then send
envelopes and learn, one refusal at a time, whether they hold the right key,
whether a scope exists, or whether a nonce was accepted. `src/relay/command.ts`
answers nothing at all for this reason; `listen.rs` says the same. Here both
ends are machines that must distinguish "refused" from "offline", so there is
an answer; it just says nothing.

## Canonical encoding

Object keys are sorted recursively, because `JSON.stringify` preserves
insertion order and two equal objects would otherwise sign differently — a
sender and receiver disagreeing about key order would see every envelope as
forged, which looks like an attack and is not.

Fields are length-prefixed, not delimiter-joined. A plain join is ambiguous:
`from: 'ax', to: 'um'` and `from: 'axum', to: ''` produce the same string, so
an attacker who can influence two adjacent fields could shift the boundary
between them while keeping the signature valid.

Values JSON cannot round-trip are refused rather than coerced. `NaN` silently
becomes `null` and `undefined` silently vanishes; either would mean the bytes
signed were not the bytes meant.

## What the link may never carry

The link may carry a *request* to send, spend or delete. It may never carry the
authorisation. That confirmation happens in front of the user, through the
per-draft gate in `src/outbound/outbound.ts`, because a remote channel is the
wrong place for an irreversible action however well authenticated it is — a
forger who defeated the secret would otherwise simply confirm their own
request. `src/relay/directives.ts` argues this at length and the argument
transfers unchanged.

This is held by a test rather than a filter: `LINK_SCOPES` is asserted to
contain no scope naming an outward or irreversible action, so adding one fails
the build instead of quietly widening the link.

## The link is asymmetric

`policy.ts`. One side's standing grant is `notes.write` and nothing else; the
other side's is **empty**. That is the requirement — notes flow one way, and
nothing comes back except specific things a person asks for, one at a time.

Structure rather than configuration, because the failure modes differ. A side
politely configured not to read is one wrong line away from reading, and
nothing looks broken when it does. A side that has granted nothing refuses
whatever arrives.

The writing side is deliberately **not** granted `notes.read` on the receiver,
even though it writes notes there. Granting read "so it is there if needed" is
the standing permission this design exists to avoid: invisible while unused,
total the moment it is used.

The exception — "unless specific things that I ask" — is a `PullTicket`, not a
scope. A scope says *this kind of thing is allowed from now on*; what was asked
for is *this one thing, now*. A scope cannot be spent, does not name what it
covers, and outlives its reason. A ticket names one item, lasts five minutes,
is usable once, and is compared rather than trusted. Two details worth the
tests they have: a wrong guess does not spend it, or anyone able to send one
request could cancel a person's authorisation by guessing wrongly; and a
wildcard is compared literally, because a pattern is a standing grant wearing a
ticket's clothes.

## The transfer log

`recordOf` produces what was asked, under what scope, by whom, and what
happened. **It never records the body.** A log of what crossed the link would
have to be protected as carefully as the data it describes, and every question
a user actually asks is answerable without it.

A refusal still records the claimed `from`, because a reader seeing
`from: axum` beside `outcome: bad-mac` is seeing a claim that the outcome says
was not proved.

## Note on the hygiene scan

Every other package in `packages/` is forbidden from naming an application.
This one is the exception, and a narrow one: it *is* the protocol between the
two named parties, so `'axum'` and `'victor'` are wire values here the way
`'GET'` is in an HTTP library. They are permitted only as those exact quoted
literals — a name inside a longer string, which is how a message or a file name
would appear, still fails the build.

## Not yet wired to anything

Deliberately. Nothing imports this package: the transport, the Victor-side route
and AXUM itself are later phases. What exists is the protocol, proved.

## Dependencies

None. `crypto.subtle` is the only outside thing it touches, and it is the first
use of it in this repository.

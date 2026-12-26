# @hx/wire

The transport for `@hx/link`. One envelope, one HTTP request, one answer.

`@hx/link` had every part of a link except the wire: it can sign, verify,
remember nonces, check scopes and turn a verdict into an answer. What it could
not do was carry an envelope from one machine to another, so nothing had ever
crossed. This is that step.

```ts
// Receiving
const handle = linkHandler({ self: 'victor', key, grant, memory, receive });
createServer(nodeListener(handle)).listen(8765);   // @hx/wire/node

// Sending
const outcome = await new LinkClient({ origin, self: 'axum', peer: 'victor', key })
  .send('notes.write', 'data', note);
```

Built on the Fetch API's `Request` and `Response`, so the handler runs under
Node, behind a Tauri command, or anywhere else that speaks the standard. The
Node binding is a separate entry point (`@hx/wire/node`) so a browser build
never pulls Node types in behind it.

## `ok: true` means stored

This is the property Exit depends on, and getting it wrong would be the worst
defect in this repository. AXUM deletes an item **only** on an
acknowledgement, so an acknowledgement that raced the write would delete the
user's only copy of something the far side had not yet saved.

The handler therefore awaits `receive` before composing the answer, and a
`receive` that throws produces a refusal — from the sender's side "you do not
have it, keep it" is exactly right.

A test holds the store open and asserts the request has not answered.

## The answer is not an oracle

Every refusal is one word and **every protocol outcome is 200**. A sender that
could tell "wrong key" from "scope not granted" from "nonce already used"
could probe for each, one envelope at a time. A test sends five different
kinds of refusal and asserts the responses are byte-identical — while the
local log still distinguishes all five.

A non-200 is reported by the client as *unreachable*, not refused: it did not
come from this protocol.

## A reply is signed too

`receive` may return `{ scope, body }`. The server signs it as a `result`
envelope carrying the id of the request it answers, and `client.ask()` verifies
it before believing it. A side that cannot listen can therefore still be
answered, with authentication in both directions.

## Handlers must be idempotent

A sender whose answer is lost cannot retry the same envelope — the nonce is
refused as a replay, correctly. It sends a **new** envelope carrying the same
payload, so the handler sees the item twice and must store it once. That is
why payload ids have to be stable, which the notes format already enforces.

## Tested over a real socket

Nothing in the test suite is stubbed: the client signs, Node carries the
bytes, the handler verifies, and the answer comes back over TCP. Accepted,
wrong key, tampered body, replay, expired, wrong recipient, ungranted scope,
oversized body, wrong method, wrong path, store-fails, retry-stores-once.

That matters more than usual here, because the brief's hardest line is that
the two systems must not be described as connected until a real, authenticated
connection has been implemented **and tested**. A test against an in-process
fake would not have earned the sentence.

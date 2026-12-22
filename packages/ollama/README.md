# `@hx/ollama`

Talking to a local model runtime, and reporting what is actually there.

**Facts only.** This package returns states and content and never a sentence
for a user. Which words describe *"the runtime is refusing this page"* is a
question about a character, and two assistants answer it differently.

## The third failure, which only exists in a browser

The other assistant's Ollama provider already keeps two failures firmly apart,
because they need different fixes and collapsing them into "local AI
unavailable" tells the user nothing:

- the service is not running → start it
- the service is running with nothing pulled → pull a model

A browser adds a third, and it is the one most likely to be misreported: **the
runtime is running, and refusing this page.** `fetch` cannot see the
difference, because a cross-origin rejection and a dead port surface as the
same opaque `TypeError: Failed to fetch` — deliberately, so a page cannot
port-scan the machine it is on.

Getting this wrong is not cosmetic. "Ollama isn't running" sends someone to
start a service that is already running, and they will not find the real fix by
trying harder at the wrong one.

### How they are separated

A second request with `mode: 'no-cors'`. The response is opaque and unusable —
status 0, no headers, no body — but *whether it resolves at all* is the signal,
because the browser still has to make the connection.

Measured in Chromium before any of this was written, against a server with the
header, without it, and against a closed port:

| | normal `fetch` | `mode: 'no-cors'` |
|---|---|---|
| nothing listening | throws | **throws** |
| running, origin refused | throws | **resolves, opaque** |
| running, origin allowed | works | resolves |

It is not a documented guarantee, so `unknown` exists for a probe that behaves
unexpectedly — the `type === 'opaque'` check is there so a fetcher that does not
implement no-cors like a browser is not read as a CORS rejection. A confident
wrong answer is worse than no answer.

This leaks only whether something is listening on a port the user pointed at,
which the user already knows.

## Why this does not replace the existing provider

The other assistant talks to Ollama through a native proxy, with three hundred
lines of working, tested code behind it. It does not face the cross-origin
problem, and its tag parser builds its own router's model type rather than this
one.

Refactoring it onto this would be churn with real risk — **its user-facing
sentences are woven through it, in its own register** — for no behaviour anyone
would see. The shared insight, keeping the failure modes apart, was already its
idea. What is new here is the third failure. So this is additive, deliberately.

## Not streaming, and why

A streamed reply cannot go through a register check until it is finished: the
check works on whole sentences, stripping openers and trailing clauses. So
streaming would mean showing text the character layer is about to rewrite under
the reader. A reply that appears a second later, correct, beats one that
appears instantly and then edits itself.

It can come back if the register check is ever made incremental. That is not a
small change and is not needed yet.

## Small refusals that matter

- **A model with no usable name is dropped, not labelled.** A model called
  "unknown" in a picker is a model someone will try to select.
- **An unreported size is `null`, not `0`.** Zero renders as "0 GB on disk",
  which reads as a fact rather than a gap.
- **An empty reply is reported, not shown.** A blank bubble is worse than a
  sentence saying the model returned nothing.
- **Neither `probe` nor `chat` ever throws.** A caller who has to remember a
  try/catch will eventually not, and the person on the other end gets a stack
  trace instead of a sentence.

## Dependencies

None.

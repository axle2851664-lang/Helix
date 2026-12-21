# Victor as a personal assistant: plan

The brief: an agent loop, Gmail and Calendar, computer control, memory,
safety, and voice kept working. Most of this is already built. What follows
separates what exists from what does not, because the difference changes the
order of the work and most of the cost.

## What already exists

| Asked for | State |
|---|---|
| Gmail and Calendar over OAuth | **Built.** `src-tauri/src/google.rs` runs the OAuth flow, stores the refresh token in the shell, and proxies requests. The access token never enters the web view. |
| Scoped account access | **Built.** `allowed()` is a path allow-list: Gmail messages, labels and profile; Calendar; Docs. Anything else is refused in Rust before a request is made. |
| Mail tools | **Partly.** Archive, star, mark read/unread, trash and their inverses exist as actions; `calendar.create` exists; `GmailTransport` sends. **Search, read and draft do not exist.** |
| Memory | **Built.** `MemoryManager` with sensitivity, disclosure, duplicate and truth handling. |
| "Ask before anything irreversible" | **Built, and structural.** Every action declares `permission`, `confirmation` and `reversible`. The gate is in the action layer, not in a prompt. |
| "Treat text as data" | **Built for files and the web** (`guardrails/untrusted.ts`), and now for mail and calendar (`guardrails/correspondence.ts`). |
| Computer control | **Partly.** Listing, moving, resizing and focusing Windows windows, plus the clipboard. **No screenshots, no synthetic clicks or keystrokes.** |
| Voice and UI | **Built.** Unaffected by any of this. |

## What does not exist

1. **A tool-use loop.** This is the real gap. `VictorOrchestrator` holds an
   `ActionRunner` but calls it from exactly one place (`images.search`). The
   model cannot currently choose an action. Everything else in the brief is
   downstream of this.
2. **Mail search, read and draft** as actions the loop can call.
3. **Screenshots and input injection** on Windows.
4. **Proactivity** — noticing without being asked.

## Settled: Mistral Large 4 is the brain

Asked and answered — Mistral Large 4 stays Victor's intelligence. No Claude
Agent SDK, and Anthropic's computer-use tool is therefore out, since it only
runs against Claude. The provider stays behind the existing interface, so this
is a decision about what Victor uses, not about what it is welded to.

This costs nothing on the loop. Mistral's API is OpenAI-compatible chat
completions — `MistralProvider` is eight lines over `OpenAICompatibleProvider`
— so function calling is the `tools` / `tool_calls` fields that shape already
speaks. **No new dependency.**

### Screen control, since the Anthropic tool is out

Three parts, and my picks:

**Capture: the `windows` crate Victor already depends on, via GDI
`PrintWindow`.** It is already in `Cargo.toml` at 0.58 with Win32 features, so
this adds no dependency — it needs `Win32_Graphics_Gdi` added to the feature
list and nothing else. `PrintWindow` captures one window rather than the whole
screen, which is the right unit: Victor already addresses windows by handle,
and capturing one window avoids photographing whatever else is on the desktop.
The known failure is that some GPU-composited windows come back black. If that
happens in practice, the fallback is `Windows.Graphics.Capture`, which is
correct for those and more work. I would not reach for it first.

**Input: `SendInput`, also from the `windows` crate.** Adding
`Win32_UI_Input_KeyboardAndMouse` to the features is the whole dependency
story. I would not use `enigo` or a similar crate: they wrap this same call
and would add a dependency to do what one feature flag does.

One limitation to state now rather than discover later: a process that is not
elevated cannot send input to a window that is. Victor is not elevated, and
the standing instruction is that it is not to be given administrator rights
permanently. So Victor will be unable to drive elevated windows, and must say
so plainly when it hits one rather than reporting a click it did not land.

**Vision: a Mistral vision model on the same key.** Keeps one account, one
bill, one provider. Which model exactly is not something to guess — the
registry's entries are marked `unverified` and are replaced by the live model
list at startup, so the right answer is whichever vision-capable Mistral model
the account actually lists. I will read that off the live list once the key is
in, rather than hard-coding a name from memory.

## Order of work

1. ~~The untrusted boundary for mail and calendar~~ — **done**, before any tool
   can fetch a message. An inbox is a channel strangers write into; the
   quotation is fenced with a nonce the content cannot predict, and every
   field is scanned, not just the body.
2. ~~The tool-use loop~~ — **done and wired.** `tools.ts` describes the
   registry as function schemas, `loop.ts` runs the rounds, `Agent.ts` keeps
   the transcript and talks to a model, and `connect.ts` joins all of it to
   the router, the registry and the runner. `VictorKernel` builds one and
   hands it to the orchestrator, which exposes it as `act()`. The loop never
   runs an action itself: it calls `ActionRunner`, which checks permission
   and asks. A declined action stops the loop rather than letting the model
   ask again, and a call already made with the same arguments is refused.

   `AIRouter.generate` now carries `tools` through to whichever model
   answers, so a substituted model is offered the same actions rather than
   quietly losing them.

   **The reply path now uses it.** An ordinary message is offered the
   registry, and a proposed action runs through `ActionRunner` before the
   answer comes back. The loop is reused rather than reimplemented there, so
   the decline rule and the repeat rule hold on the conversation path too.

   The earlier reason for holding this back was wrong and is worth recording.
   It claimed routing chat through the loop would cost streaming. In fact
   only Ollama streams: `OpenAICompatibleProvider.stream` — which is what
   Mistral uses — already calls `generate` and hands back the whole reply as
   one chunk. `AIRouter.stream` now carries tools too, so the one provider
   that does stream still does.
3. ~~Mail search, read and draft~~ — **done.** `mail.search` passes Gmail's
   own query language through rather than reinventing a worse one, capped
   twice. `mail.read` returns the message through `quoteMail`, so a body
   arrives fenced and anything instruction-shaped is flagged in the message
   the user sees, not only in the data. `mail.draft` writes to the outbox and
   sends nothing.

   Writing it found a real mistake. `mail.draft` first declared
   `GOOGLE_GMAIL_SEND`, which carries `alwaysConfirm`, and the runner takes
   the stricter of the action's rule and the permission's — so every draft
   asked the user to approve something that was not going to happen, which is
   the click-through training this codebase warns about. The permission was
   simply wrong: drafting reaches no Google API. It writes to Victor's own
   outbox, and the gate that matters is on sending, which the outbox holds.
4. Memory of routine and preference, on top of `MemoryManager`.
5. Screen control, as above. Needs two feature flags on an existing crate
   and the user's go-ahead.
6. Proactivity, last, because a system that acts unasked should be built only
   once the things it acts through are trustworthy.

## Nothing is installed or connected yet

No dependency has been added, no OAuth client registered, no account
connected. Step 3 needs a Google OAuth client ID and secret. Step 5 needs two feature
flags added to a crate that is already a dependency, and a rebuild of the
shell. Both will be asked for before they happen. The loop in step 2 added no
dependency at all.

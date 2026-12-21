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

## One thing to settle first

The brief asks to run Victor on the Claude Agent SDK, and to use Anthropic's
computer-use tool. Both conflict with a standing instruction given repeatedly:
*Mistral Large 4 is Victor's primary intelligence model; do not replace it.*
Anthropic's computer-use tool is Claude-only, so it cannot be used without a
Claude model somewhere in the loop.

Three ways to reconcile, none of which is obviously right:

- **Keep Mistral, build the loop here.** Mistral Large 4 supports tool use, and
  Victor's action registry already describes every tool. No SDK, no new
  dependency, no model change. Screen control would then be Victor's own Win32
  actions plus a vision model, not Anthropic's tool.
- **Mistral for conversation, Claude for the screen only.** A second provider
  used solely for computer use. Most capable for item 3, but two models means
  two bills and two sets of behaviour to understand.
- **Move wholesale to Claude.** Simplest loop, best computer use, and it
  replaces the model the standing instruction protects.

**Recommended: the first.** It satisfies "agent loop" without touching the
model, and the provider stays behind an interface, so the second option
remains open later as an addition rather than a rewrite.

## Order of work

1. ~~The untrusted boundary for mail and calendar~~ — **done**, before any tool
   can fetch a message. An inbox is a channel strangers write into; the
   quotation is fenced with a nonce the content cannot predict, and every
   field is scanned, not just the body.
2. The tool-use loop, provider-agnostic, over the existing action registry.
   Confirmation stays where it is — the loop asks the action layer, and the
   action layer asks the user.
3. Mail search, read and draft as actions. Read paths return quoted content
   from step 1. Drafts are never sent without confirmation.
4. Memory of routine and preference, on top of `MemoryManager`.
5. Screen control, pending the decision above.
6. Proactivity, last, because a system that acts unasked should be built only
   once the things it acts through are trustworthy.

## Nothing is installed or connected yet

No dependency has been added, no OAuth client registered, no account
connected. Steps 2 and 3 need a Google OAuth client ID and secret; step 5 may
need a new dependency. Both will be asked for before they happen.

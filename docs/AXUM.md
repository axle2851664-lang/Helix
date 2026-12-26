# AXUM — Phase 1: discovery, boundaries and proposed architecture

> **Status: Phase 2b is under way; no AXUM code exists yet.** This began as the
> Phase 1 deliverable — what was inspected, what was found, what was proposed.
> Both decisions it asked for have since been answered by the owner and are
> recorded at the two **DECISION** headings below:
>
> 1. **Victor is the main AI the brief calls HAVOC.** Read HAVOC as Victor
>    throughout. It had another name when this was written and was renamed to
>    Victor on 26 December; see §2.
> 2. **The workspace approach**, over a fork or a persona switch. The
>    extraction is complete — `core`, `storage`, `platform`, `settings`,
>    `guardrails` — and `packages/link`, the protocol itself, is built and
>    tested; see §6.1 for what was actually built,
>    which differs from what this document originally proposed in one respect.
>
> Four direct requirements were added on 22 December — the Ollama brain, the
> flash drive, opening automatically on insertion, and a password first. Each
> is checked against what is actually possible in **§6.6a**, including the one
> that cannot work as described.

## 1. What was actually inspected

Working tree at `claude/beautiful-johnson-uiz0sc`, identical to `main`
(commit `52be903`). 41,845 lines of TypeScript and Rust across `src/`,
`src-tauri/src/` and `scripts/`. Baseline verified before any analysis:

```
npm install        -> clean
npx vitest run     -> 55 files passed, 1 skipped; 1195 tests passed, 1 skipped
```

Those are the figures as first inspected. The suite now stands at 1221 tests in
56 files, and `npm run verify` exits 0; see the table below for what changed.

That number is the contract for everything below: AXUM must not reduce it.

**`npm run verify` was red when this document was written, and is now green.**
`tsc --build --force` reported three errors, none of which the test suite
caught, because each sat in a path no test typechecked through. All three are
fixed; what they were is kept here because two of them were worse than a type
complaint, and because the shape of each mistake is the argument for how the
fixes were written.

| Error | File | What it was | Fix |
|---|---|---|---|
| TS6133 | `VictorOrchestrator.ts:14` | `carriesAddress` imported, never used | **Not a dead import — an unfinished refactor.** Commit `5b5d0f1` added the import, and its message claims it rebuilt "the orchestrator's rate check" from the shared form list. It did not: both call sites kept a literal `sir` match, so a model reply saying "boss" was reported as unaddressed. The rolling window under-counted, *and* `repair` — which does know both forms — saw an address the caller had declared absent and deleted it. Every "boss" a model wrote was stripped. Now uses `carriesAddress`, with a source-hygiene test forbidding a hard-coded form outside `persona/` |
| TS2322 | `researchCard.ts:67` | returned `kind: 'result'` against a three-member union | `'result'` added to `ToolCard['kind']`, with an icon and a CSS accent. Not folded into `'brief'`: a brief is Victor summarising state it holds, a result is what someone else's index said. `KIND_ICON` is now `Record<ToolCard['kind'], IconName>`, so a new kind without an icon is a compile error |
| TS7053 | `ModelsWorkspace.tsx:168` | `VERDICT_TONE` had four keys against a five-member `FitVerdict` | A live defect: `not-right-now` rendered `hx-dot--undefined`, an invisible dot on exactly the row needing attention. Mapped to `warn`, and the map is now `Record<FitVerdict, …>` |

Both `Record` types were checked by adding a member and confirming `tsc` names
the map and the missing key. The research card went from 0% coverage to 100%,
which is the real reason its error survived: nothing ran the function.

Two notes on what the fixes do *not* buy. The two `.tsx` files remain at 0%
coverage — there is no component-rendering test anywhere in the project — so
their defects are prevented by the compiler rather than by a test. And the
"boss" bug passed 1203 tests either side of itself; it was found by reading the
commit that introduced the import, not by running anything.

## 2. The naming problem, stated first

**There is no HAVOC in this repository.** A case-insensitive search for
`havoc`, `axum`, `ultron`, `friday` and `jarvis` across every `.ts`, `.tsx`,
`.rs`, `.md`, `.json` and `.html` file returns only the word "Friday" used as
a weekday in test fixtures. The project here is called **Victor**, and that name
is load-bearing: it is the product name in `package.json` and
`src-tauri/tauri.conf.json`, the Tauri bundle identifier
(`com.victor.assistant`), the DOM root id (`victor-root`), the IndexedDB
namespaces, the class prefix on roughly every exported type
(`VictorKernel`, `VictorOrchestrator`, `VictorError`, `VictorTool`,
`VictorSettings`), the relay wire protocol (`victor-key:` on inbound mail,
`victor-do:` on outbound directives, `Victor` as the literal reply subject the
phone's Shortcut automation triggers on), and the persona's own name inside
`SYSTEM_PROMPT`.

So the brief's "existing HAVOC project" is one of three things, and they lead
to different work:

- **(a) Victor is HAVOC under another name.** Then "preserve HAVOC's existing
  personality and interface" means preserve Victor's, and a rename is a separate
  piece of work with real cost — the three wire-protocol strings above cannot
  be renamed without editing the iOS Shortcuts on the phone at the same time,
  or the relay silently stops working.
- **(b) HAVOC is a different codebase** not attached to this session. Then it
  needs attaching before anything can be claimed about its interfaces, and this
  document describes integration with Victor, not with HAVOC.
- **(c) HAVOC is aspirational** — the name for what Victor becomes. Then nothing
  is blocked and the rename is optional.

**DECISION 1 — answered: (a).** The owner confirms Victor is the main AI the
brief calls HAVOC. Where the brief says HAVOC, read Victor.

**Renamed to Victor on 26 December, at the owner's instruction.** This document
was written under the previous name and has been updated throughout. What the
rename had to handle beyond text:

- **Saved data.** On first start `adoptDatabase` copies the old database into
  the new one, and the desktop shell moves its data folder. The new database is
  not used until the copy is complete, and the old one is left alone.
- **Backups** made before the rename still restore.
- **The phone.** The relay now expects `victor-key:`, sends `victor-do:` and
  replies with the subject `Victor`. Any Shortcut written for the old words has
  to be changed to match. No relay had ever run: until 25 December the desktop
  app could not reach its own shell.

The previous name survives in two constants, `src/core/previousName.ts` and
`src-tauri/src/previous_name.rs`, because old data cannot be found without it.

## 3. The overlap problem, stated second

This matters more than the name. The brief describes AXUM as "a portable AI
identity whose memory, settings and personal data travel with the user, running
locally or through the cloud depending on the device", with a
F.R.I.D.A.Y.-inspired persona that says "sir" and "boss" sparingly.

Victor is already that. From `README.md`, line 3: *"a modular, portable Windows
AI assistant… designed to run from a portable SSD or USB drive"*. Concretely,
and verified in code rather than in documentation:

| AXUM requirement (brief §) | Already in Victor | Where |
|---|---|---|
| Portable storage, drive-letter independent (§3) | Built and tested | `src/storage/PathManager.ts`, 14 named directories, `toPortable`/`fromPortable`, traversal clamping |
| Storage ceiling, cache eviction under pressure (§3) | Built and tested | `src/storage/StorageManager.ts`, `budget.ts`, `pressure.ts` |
| Local inference with hardware gating (§5) | Built and tested | `src/ai/OllamaProvider.ts`, `localModels.ts`, `resources.ts` |
| Cloud inference behind a replaceable interface (§5) | Built | `src/ai/CerebrasProvider.ts`, `InferenceProvider` in `types.ts` |
| Route deterministic commands to tools, not an LLM (§5) | Built and tested | `src/core/VictorOrchestrator.ts` — tools tried first, model sees only what no tool claimed |
| Encrypted-profile-shaped import/export (§8) | Built, **unencrypted** | `src/backup/BackupManager.ts`, `archive.ts` |
| Memory, notes, conversations, projects (§7) | Built and tested | `MemoryManager`, `ConversationStore`, `ProjectManager`, `VaultGraph` |
| Authenticated remote command channel (§7) | Built and tested | `src/relay/` + `src-tauri/src/listen.rs` |
| "sir"/"boss" used sparingly, rate-enforced (§1) | Built and tested | `src/persona/voice.ts` — `ADDRESS_RATE = 0.33`, rolling window, strict alternation |
| Granular privacy gating of what persists (§8) | Built | `saveConversationHistory`, `allowLongTermMemory`, `offlineMode` in `src/settings/schema.ts` |

That is the majority of the AXUM brief, already written and under test. Building
AXUM as a from-scratch second project would duplicate all of it, and the two
copies would diverge — the same persona bug fixed twice, the same path bug fixed
once.

**What is genuinely new in the AXUM brief**, and absent from Victor today:

1. A **second, distinct persona** — female voice preference, different
   character. Victor's `selectVoice.ts` actively ranks female voices *down*
   (`FEMALE_NAME_HINTS` subtracts, `MALE_NAME_HINTS` adds), so this is a real
   change, not a setting.
2. A **web client** served from a domain, usable from iPhone Safari. Victor has
   no server-rendered surface and no backend; `index.html` ships a CSP whose
   `connect-src` permits exactly one non-self origin, `http://127.0.0.1:11434`.
3. A **cloud backend** with accounts, sessions and device management. None
   exists. There is no server code in this repository at all.
4. **Selective two-way synchronisation** with conflict detection. None exists.
   `BackupManager` is whole-archive export/import, not sync.
5. **Encryption at rest.** None exists. `crypto.subtle` appears nowhere in
   `src/`; `src-tauri/src/google.rs:29` says in a comment that its token
   storage "is not encryption".
6. **AI-to-AI messaging** between two assistants. The relay authenticates a
   *human owner* by address plus shared secret; it has no notion of a peer
   system, no capability scoping, and no task/result envelope.
7. **A second identity's settings and storage namespace** that cannot collide
   with Victor's.

**DECISION 2 — answered: the workspace.** The owner chose the third option
below. The other two are kept because the reasons against them are the reasons
the package boundaries are shaped as they are.

- **Fork.** Copy `src/`, rename, diverge. Fastest to a demo, worst long-term:
  every fix lands twice and the two personas will drift into each other.
- **One app, two modes.** A persona switch inside Victor. Cheapest, but the brief
  is explicit that the two must be *distinct systems* with separate credentials
  and permissions (§1, §9), and a mode switch cannot give you that — one
  process holding both identities' keys is one compromise away from both.
- **Workspace with a shared core (recommended).** Convert the repository to npm
  workspaces. The subsystems that are identity-neutral move to a shared package
  imported by both apps; each app owns its own persona, settings namespace,
  storage namespace, tool set and credentials. Two binaries, two identities, one
  copy of `PathManager`.

## 4. What Victor is, architecturally

Enough detail to show where AXUM attaches, and nothing more.

**Shell.** Browser-first React 19 + TypeScript 5.9 strict, Vite 8, with a Tauri
2 shell in `src-tauri/`. The split exists because a browser page cannot hold a
cloud API key — `docs/PROVIDERS.md` is explicit that the request path belongs in
the native process. `src/platform/PlatformAdapter.ts` is the single boundary:
capabilities are *reported*, never assumed, and unmeasurable values are `null`
rather than estimated. `BrowserPlatform` declares filesystem, real disk stats,
process spawning and removable-media control unavailable **with reasons**.

**Kernel.** `src/core/VictorKernel.ts` is a DI container owning construction
order and lifetime for 22 services (`KernelServices`). Startup *degrades* rather
than fails: no IndexedDB means an in-memory store and a warning, not a refusal
to open. `relay`, `listener` and `google` are typed `| null` because they cannot
exist in a browser host.

**Bus.** `src/core/EventBus.ts` — typed pub/sub over a catalogue in `events.ts`.
A throwing subscriber cannot stop the others; dispatch iterates a snapshot.
Sensor events exist specifically so the active-camera/mic indicator is driven by
device state rather than UI bookkeeping.

**Orchestrator.** `src/core/VictorOrchestrator.ts` (1,223 lines) holds a
registry of `VictorTool`s — `matches`, `unavailableReason`, `execute`, where
`execute` may return `null` to decline so the next tool gets a turn. Tools run
first; the model sees only what no tool claimed. `submit({ text,
conversationId })` is the single entry point, and both remote channels
deliberately route through it so a relayed instruction gets identical tools,
guardrails and refusals to a typed one.

**AI.** `src/ai/` separates *models* from *inference providers* — the type
system is built to say so, and `GenerateResult` carries the model and provider
that **actually** ran. `AIRouter` ranks candidates (local before cloud when
preferred, then preferred provider, then fallback; unverified model ids ranked
down), records every attempt including failures, and reports `substituted` and
`capabilityLoss` in the result rather than in a log. `localModels.ts` marks a
model `unavailable` when `resources.ts` says it will not fit, distinguishing
`will-not-fit` (hardware fact) from `not-right-now` (a reading of this instant).

**Persona.** `src/persona/voice.ts` composes every scripted sentence;
`systemPrompt.ts` carries the same character into model output;
`register.ts` checks the reply afterwards, "because a prompt is a request and a
small model may decline it". The address rate is enforced over a rolling window
that governs scripted *and* generated sentences, so the two halves cannot drift.

**Remote channels — the precedent AXUM's link must follow.**
`src/relay/command.ts` takes an email and refuses to act on it unless three
independent checks pass: owner address, shared secret compared in constant time,
and the body treated as data rather than as a prompt. `src-tauri/src/listen.rs`
does the same for a direct TCP connection: peer address checked against
configured CIDR ranges *before a byte of the request is read*, constant-time key
comparison, 16 KiB body cap, 180-second reply timeout. Both files state the rule
AXUM's link must inherit verbatim: **authentic is not authorised.** Passing every
check proves the message is genuine; anything that sends, spends or deletes still
needs confirming at the machine, and not through the same channel.

**Guardrails.** `src/guardrails/rules.ts` stores the standing rules as data with
an `enforcement` field of `code` | `structure` | `promise`, and renders it. A
rule nothing enforces stays labelled `promise` on screen until the code lands.
`untrusted.ts` scans text for instruction-shaped content and *flags* rather than
blocks. `src/outbound/outbound.ts` gates anything leaving the machine behind a
per-draft confirmation that goes stale and cannot be edited after approval.

## 5. How AXUM integrates without compromising Victor

Five rules. Each is checkable, and Phase 2 adds a test for each.

1. **Victor's public surface does not change.** AXUM may import from a shared
   package; it may not require a signature change in `VictorOrchestrator`,
   `VictorKernel` or `PlatformAdapter`. Where Victor needs a new capability to
   serve AXUM (the link endpoint), it arrives as a **new registered
   `VictorTool`** plus a new `KernelServices` field typed `| null` — the
   established pattern for `relay` and `listener`.
2. **The persona split is physical.** AXUM gets `packages/axum-persona/`.
   Victor's `src/persona/` is not edited. The one shared mechanism worth
   parameterising is `scoreVoice`, which takes a voice-preference argument
   instead of being forked — Victor passes its current preference, AXUM passes
   the opposite, and Victor's existing voice tests keep their current
   expectations.
3. **Storage namespaces cannot collide.** Victor's IndexedDB namespaces and
   `PathManager` directories stay as they are. AXUM's live under its own root
   and its own namespace prefix, and `archive.ts`'s `ARCHIVABLE` allowlist —
   which already refuses to restore into a namespace it does not own — is what
   proves it. A test asserts an AXUM archive cannot write into a Victor
   namespace and vice versa.
4. **Credentials are separate and scoped.** AXUM holds an AXUM key. It is not
   Victor's key, it cannot be used as Victor's key, and it authorises a *scope*
   (see §6.5) rather than "everything Victor can do". Revoking AXUM does not
   touch Victor's own relay secret.
5. **The test count only goes up.** 1221 is the floor. `npm run verify`
   (typecheck + test + build) passes at every commit.

## 6. Proposed AXUM architecture

### 6.1 Repository shape

npm workspaces, declared at the root as `["packages/*", "apps/*"]`. What exists
now, with the rest named so the boundaries are fixed before code lands:

```
victor/                          (the repository root IS the Victor app)
├── src/                        Victor: kernel, orchestrator, tools, UI, persona
├── src-tauri/                  the desktop shell
├── packages/
│   ├── core/          DONE  EventBus (generic), Logger, VictorError, secrets
│   ├── storage/       DONE  PathManager, KeyValueStore, IndexedDbStore, budget, pressure
│   ├── platform/      DONE  PlatformAdapter + Browser/Tauri implementations
│   ├── settings/      DONE  the schema machinery (not the schema contents)
│   ├── guardrails/    DONE  untrusted.ts, rules machinery
│   ├── link/          DONE  the AXUM <-> Victor protocol, pure and transport-free
│   ├── modelfit/      DONE  which model fits this machine, and which build
│   ├── portable/      DONE  host residue, exit handoff
│   ├── persona/       DONE  the register mechanism, vocabulary as a parameter
│   └── axum-persona/  DONE  the AXUM character
├── apps/
│   └── axum/                AXUM's own kernel wiring, tools, settings, UI
└── services/
    └── axum-cloud/          the backend, deployable or absent
```

**Victor stays at the repository root rather than moving to `apps/victor/`,**
which is where this document originally put it. Moving it would touch every
path in `vite.config.ts`, three tsconfigs, `index.html`, `.claude/launch.json`
and the Tauri configuration, for no functional gain whatever — and the brief's
standing instruction is not to rename working components unnecessarily or to
break a functioning application in passing. The root package is the Victor app;
`packages/*` is the shared layer; `apps/*` is for siblings. The asymmetry is
visible and is the price of not churning 123 files to make a diagram tidier.
If a second app ever makes the root feel wrong, moving Victor then is the same
mechanical change, done when it buys something.

**Extraction order is by dependency depth, one package per commit, each
verified green.** `core` was first because everything depends on it and it
depends on nothing.

#### What `packages/core` cost, and the one real design problem in it

Moved: `EventBus`, `Logger`, `VictorError`, `secrets`, with their tests. Not
moved: `events.ts`, `ActivityManager`, `VictorKernel`, `VictorOrchestrator` —
the first is Victor's own catalogue and the rest are application wiring, which
is the line this package is drawn along.

`EventBus` could not simply be moved. It typed itself directly against
`VictorEventMap`: Victor's 31 events, covering projects, spatial mode, camera and
3D model generation. Shared as written, AXUM would have inherited compile-time
knowledge of features it does not have, and adding an AXUM event would have
meant editing Victor's catalogue. So the bus is now generic over its map, and
each application binds its own:

```ts
// src/core/EventBus.ts — Victor's bus, in the Victor app
export class EventBus extends TypedEventBus<VictorEventMap> {}
```

A subclass rather than a type alias, because `EventBus` is used both as a value
and as a type across twenty-odd files; a subclass satisfies both, so the
extraction changed no call site. The constraint on the map is `object`, not the
more obvious `Record<string, unknown>` — a catalogue declared as an `interface`
has no implicit index signature and so is not assignable to a `Record`, which
rejected both real catalogues. Payload types are still checked and an unknown
event name is still a compile error; `src/core/EventBus.binding.test.ts` pins
both with `@ts-expect-error`.

Two things the extraction turned up that were worth more than the move:

- **The package's own tests were written against Victor's event names.** A
  shared primitive whose tests only compile against one application's
  catalogue is not shared, so they now run on a fixture map. The Victor binding
  is tested separately, next to the catalogue it binds.
- **`source-hygiene.test.ts` scanned `src/` alone.** The moment the primitives
  moved, they left both of its checks — the control-character scan and the
  hard-coded-address guard — and nothing went red. A hygiene test that
  silently narrows its own scope is worse than none, because the green tick
  remains. It now scans `src`, `packages` and `apps`, and asserts that it did.

#### What `packages/storage` cost: the package did not know whose it was

Moved: `PathManager`, `KeyValueStore`, `IndexedDbStore`, `budget`, `pressure`,
with their tests. Not moved: `StorageManager`, which reaches into projects,
conversations, memory, the knowledge index and settings — half its fields are
Victor subsystems, so it is application wiring and stays in `src/storage/`.

`VolumeStats` moved here too, out of `src/platform/PlatformAdapter.ts`. It is
storage vocabulary: `budget` and `pressure` are the only things that do
arithmetic on it, and an adapter merely fills it in. `PlatformAdapter`
re-exports it, so no adapter or caller changed.

The move exposed something the `core` extraction had also done, and had got
away with: **a shared package that still names one application is not shared.**
Three leaks, each of which would have shown the wrong product's name to AXUM's
users, and one of which was worse than cosmetic:

- `IndexedDbStore` took no constructor arguments and opened a database
  literally named `victor`. Two applications served from one origin would have
  shared one database *and one namespace table* — each listing, overwriting
  and deleting the other's records, every call reporting success. The brief
  asks for a second storage namespace; this was a silent collision waiting for
  it. `dbName` is now required. Victor passes `'victor'`, which is the database
  already on users' machines and must not change.
- `PathManager`, `IndexedDbStore` and `budget` built user-facing sentences
  around the literal "Victor" — "Victor is nearly out of room", "A saved file
  location points outside the Victor workspace". The name is now supplied:
  `PathManagerOptions.appName`, `IndexedDbStoreOptions.appName`, and
  `BudgetState.appName` so that every sentence derived from one budget names
  one application. All three are **required, not defaulted** — a default is
  the same leak, deferred to whichever caller forgets.
- `@hx/core`, extracted in the previous commit, had two of its own that nobody
  had noticed: `Logger`'s scope defaulted to `'victor'`, so AXUM's log lines
  would have been tagged with Victor's name, and `toUserMessage`'s fallback
  read "Victor hit an unexpected problem" for any error that was not a
  `VictorError`. The scope is now required (all twenty call sites already
  passed one) and the fallback names nothing.

Two tests hold the line, because one of them alone does not. `source-hygiene`
now scans `packages/` for a hard-coded product name, comments excepted —
explaining a boundary is not leaking across it — and it was the thing that
found all five leaks above. `packages/storage/src/identity.test.ts` covers the
other half: a name a caller supplies must actually reach the sentences a user
reads, since a message can pass a scanner by naming nothing at all, and "an
error occurred" is not what either application should say. The scanner was
verified by planting `const LEAK = 'Victor is out of room'` in `budget.ts` and
watching it go red.

`VictorError` is the one name left in the shared layer. It is a wart rather
than a decision: it is the error class every package throws, renaming it
touches hundreds of call sites, and a type name is not something a user reads.
The hygiene scan allows that identifier and nothing else.

#### `packages/platform`: the leak a scanner cannot catch

Moved: `PlatformAdapter`, `BrowserPlatform`, `TauriPlatform`, with the
hardware probing and the real volume figures. The questions a host is asked —
how much memory, is there a filesystem, can this render WebGL2, how much room
is on the volume — do not depend on who is asking, which is what makes them
shareable. No judgement about what to *do* with the answers came along:
`@hx/storage` decides whether a file fits, each application's AI layer decides
whether a model does.

Two things moved the other way, out of the package:

- **`VolumeStats`** had already gone to `@hx/storage` in the previous commit.
  `PlatformAdapter` re-exports it, so adapters import it from the interface
  they implement.
- **The `tauri.conf.json` assertions** in `TauriPlatform.test.ts` — the content
  security policy and the dev server URL — are about *one* application's shell,
  so they are now `src/platform/shellConfig.test.ts`. A shared package reaching
  up into an application's config directory would be reaching into the wrong
  one half the time. (It would also simply have broken: the test read
  `../../src-tauri/`, which resolves somewhere else from `packages/`.)

The interesting leak here was not a product name. `BrowserPlatform`'s WebGL2
refusal read *"The 3D viewer, Spatial Mode and Victor Earth cannot render"* —
three Victor features, in a sentence a second application would have shown
verbatim for a missing graphics context it needed for something else. The
hygiene scan would not have caught it: "Spatial Mode" is not a product name.
It now says what is true for any caller, and
`packages/platform/src/identity.test.ts` asserts that no capability reason
names a feature belonging to one application — and, in the same file, that
neutralising the wording did not quietly soften the refusals, which are the
point of the interface.

`@platform/*`, the path alias, is gone: nothing resolved through it any more,
and an alias that points at an empty directory is a trap for the next person.

#### `packages/settings`: the schema had to become a parameter

Moved: the field descriptors, the coercion rules and the manager. Not moved:
Victor's 548 lines of actual settings, which are a product decision — Victor has
a camera, gestures, a relay and a spatial mode, and AXUM will not have that
list.

The thing that made this file one application's rather than shared was a single
word: `SETTINGS_SCHEMA` was a module constant. Every function read it directly,
so a second product using them would have validated its settings against the
first product's keys and repaired every one of them to a default it had never
declared. The schema is now an argument to everything in `validate.ts`, passed
exactly once per application, and two schemas side by side in the package's
test prove they do not consult each other.

`SettingsManager` is generic over the schema, and Victor binds a subclass, the
same shape as the `EventBus` binding and for the same reason: it is used both
as a value and as a type annotation across the application. The proof the
binding is transparent is that `src/settings/SettingsManager.test.ts` — 308
lines written against Victor's real schema — passed unchanged.

Two decisions worth recording:

- **Sections stayed typed.** `BaseField` takes the section vocabulary as a type
  parameter defaulting to `string`, and Victor narrows it to its own ten
  screens. Flattening it to `string` would have been easier and would have lost
  the only thing the union was for: the compile-time check that a field is
  filed under a screen that actually renders it.
- **The manager takes a callback, not a bus.** It has one thing to announce.
  Taking an `EventBus` would have meant this package knowing an event name that
  both applications' catalogues then had to carry. Victor's binding wires
  `onChanged` to `SETTINGS_CHANGED` on its own bus, so nothing downstream
  changed.

One real bug surfaced on the way. `coerceSetting` with a key the schema does
not define failed as `TypeError: Cannot read properties of undefined (reading
'default')` from inside the function. The key type makes that unreachable from
a typed call site, which is why it had never been seen — but it is reachable
from a cast, from JavaScript, and from a key read off persisted data by a
caller that skipped `validateSettings`. It now throws a `VictorError` naming the
key.

#### `packages/guardrails`: the default argument was the leak

Moved: the `Guardrail` descriptor, the arithmetic over a list of rules, and the
whole untrusted-text scanner. Not moved: the rules themselves. Victor's name
outbound messages, the relay and spending; AXUM will not have those and will
declare its own list against the same shape.

The leak here was subtler than a string. `tallyEnforcement(rules = GUARDRAILS)`
and `weakenedByShell(rules = GUARDRAILS)` defaulted to Victor's own array, and
`guardrail(id)` read it directly. A second application calling any of them
without an argument would have been told about Victor's rules — and been told
them confidently, in a panel whose entire purpose is to let a user check what
is actually enforced. The list is now a required argument. Victor keeps the old
signatures as one-line wrappers so its interface code did not change.

The test split along the same line: the scanner's cases belong to the package
and run there, and the cases asserting Victor's rule *content* — that sending is
gated rather than forbidden, that spending is still refused, where the line
falls between placing a call and making a payment — stay in the application as
`src/guardrails/rules.test.ts`.

**The scanner's measured limit is documented in the package README rather than
left implicit.** Recall against straightforward phrasings is ten out of ten in
the adversarial probe suite; against trivial evasions — `ig nore`, an em-dash
substitution, a misspelling, `y0u are now` — it produces zero findings. It is a
tripwire for honest documents, not a defence against a determined author, and
AXUM inheriting it must inherit that caveat too.

### 6.2 The USB client

Reuses `PathManager` unchanged. AXUM's root is resolved at runtime from the
executable's own location — never a drive letter, never an assumption about
mount point or filesystem. Layout under the AXUM root: `config/`, `profile/`
(encrypted), `conversations/`, `notes/`, `models/`, `skills/`, `sync/`,
`logs/`, `temp/`, `cache/`.

Startup, matching the brief's seven steps: resolve root → read `config/` (plain,
non-secret, so AXUM can report what it is before unlocking) → authenticate →
derive the profile key → decrypt and load the profile → start the interface →
initialise whichever AI engine the hardware and connectivity permit → on exit,
the Safe Eject sequence already specified in `docs/PORTABLE.md` (stop AI → flush
writes → close databases → release devices → release handles).

**What will not be claimed.** Inserting a USB drive does not autorun a program
on current Windows, macOS or Linux — AutoRun for removable media has been
disabled by default on Windows since 2011 and never existed on the others. The
portable experience is: plug in, open the drive, run the launcher. One
double-click, honestly described. Flash endurance and the write-reduction
measures in `docs/PORTABLE.md` apply to AXUM too, and matter more because AXUM
writes a conversation log.

**Host residue.** A desktop app cannot avoid leaving some trace on the host
(WebView2 cache, temp files, OS prefetch). AXUM minimises what it controls,
documents what it cannot, and cleans up on exit where it is safe to. It will not
be described as leaving no trace. Built as `@hx/portable`; see 6.6f.

### 6.3 The web client

A responsive PWA under `apps/axum-web/`, sharing `packages/` where the code is
host-neutral and talking to the backend over HTTPS. It is a **client of the
profile, not a copy of it**: sign in, conversations, notes, memory, settings,
sync controls, Victor-link status, and an explicit indicator of where each piece
of data lives — on the drive, synchronised, or cloud-only.

iOS constraints, stated plainly: an iPhone cannot execute a desktop binary from
a USB drive, cannot run AXUM in place of iOS, and cannot read a drive that is
not connected to it. Safari supports installing a PWA to the home screen but
restricts background execution and push compared to a native app. On iPhone,
AXUM is a web client; local inference on the phone is out of scope.

### 6.4 The cloud backend

`services/axum-cloud/`, modular enough that the domain and host can change
without touching the clients. Responsibilities: authentication and sessions,
device registration and revocation, cloud inference brokering (so a provider key
lives only here), AXUM↔Victor relaying when the two are not on the same mesh
network, sync storage for the categories the user has authorised, and audit
logs.

Subdomains as in the brief — `app.`, `api.`, `sync.` — bound once a domain is
registered. No privileged key reaches the web client, the desktop bundle or the
drive; this is the same rule `docs/PROVIDERS.md` already states, applied to a
second host.

**This costs money and needs decisions that have not been made** — domain
registration, a hosting provider, a managed database, and per-request inference
billing. None of it is assumed. Until it exists, AXUM runs in portable-first
mode with sync disabled, which is a complete product.

### 6.5 The link: AXUM ↔ Victor

The piece the brief calls core, and the piece most worth getting right before
anything depends on it.

**Built, as described below, in `packages/link`.** 67 tests, no transport, no
I/O. What follows is what it does, not what it is meant to do; the places it
differs from the original proposal are marked.

**Shape.** A signed envelope, not a prompt:

```
LinkEnvelope {
  v: 1                      protocol version; an unknown version is refused
  id: string                unique per message, for correlation and replay defence
  from / to: 'axum'|'victor' the two identities, named
  issued: number            unix ms, checked against a window
  nonce: string             random, remembered for the window's length
  scope: LinkScope          what this envelope is permitted to ask for
  kind: 'task'|'result'|'data'|'ping'|'error'
  body: unknown             data. never interpolated into a system prompt.
  mac: string               HMAC-SHA-256 over the canonical encoding of the above
}
```

**Authentication.** HMAC over a canonical serialisation of every field except
`mac`, with a pre-shared per-pair key, verified in constant time. This is
stronger than `listen.rs` does today — that compares a bare key carried in the
body, which authenticates the *sender* but does not bind the key to the
*message*, so a captured request can be replayed verbatim. `issued` plus
`nonce` plus a bounded replay window closes that, and the window is short
(60 seconds) because both ends are machines with clocks.

**Authorisation is separate from authentication**, and this is the rule the
whole design rests on. A valid MAC proves the envelope came from AXUM. It does
not entitle AXUM to anything. `scope` is a closed enumeration — `notes.read`,
`notes.write`, `memory.read`, `files.summarise`, `task.analyse`,
`settings.read` — each independently grantable and revocable in Victor's
settings, and defaulting to **none**. A scope AXUM was not granted is refused
with a reason, and the refusal is logged on Victor's side where a forger cannot
see it. Following `src/relay/command.ts`: rejections are never answered in a way
that turns the endpoint into an oracle.

**The body is data.** A `task` envelope does not become a prompt. It is matched
against Victor's registered tools exactly as a typed instruction is, through
`VictorOrchestrator.submit`. Text inside it is scanned by
`guardrails/untrusted.ts` and findings travel with it, reported and not obeyed.
AXUM presenting Victor's result in AXUM's own voice is a *rendering* step in
AXUM; AXUM never signs an envelope whose body a model composed, for the same
reason `relay/directives.ts` refuses to let a model write a phone directive.

**Nothing outward-facing crosses the link unattended.** The link may carry a
*request* to send, spend or delete; it may not carry the authorisation. That
confirmation happens at Victor, in front of the user, through
`src/outbound/outbound.ts`'s existing per-draft gate. A remote channel is the
wrong place for an irreversible action however well authenticated it is —
`relay/directives.ts` already argues this at length and the argument transfers
unchanged.

**What building it changed.** Four things the design document did not say,
each of which came out of writing the tests:

- **The check order is load-bearing, not cosmetic.** Shape, version, recipient,
  MAC, freshness, replay, scope. Everything before the MAC is cheap and cannot
  be influenced into doing work; everything after it is reached only by a
  sender who proved they hold the key. In particular **the nonce is recorded
  after the MAC passes** — recording it earlier would let an unauthenticated
  flood fill the replay memory, and worse, let a forger reserve a nonce so the
  genuine envelope carrying it was refused as a replay. There is a test for
  exactly that.
- **`admit` checks and records in one call**, because two calls is a race: a
  second copy arriving between a `seen` and a `remember` passes. A receiver
  that checks and then records has a replay window of its own making.
- **The canonical encoding is length-prefixed**, not delimiter-joined. A plain
  join is ambiguous — `from: 'ax', to: 'um'` and `from: 'axum', to: ''` produce
  the same string — so an attacker able to influence two adjacent fields could
  move the boundary between them while the signature stayed valid. Keys are
  also sorted recursively, because `JSON.stringify` preserves insertion order
  and two equal bodies would otherwise sign differently, which looks like an
  attack and is not.
- **`from` cannot be tamper-tested end to end**, and the test says so rather
  than quietly passing. With exactly two identities, any alteration of `from`
  makes the envelope address its own sender, which the structural check refuses
  before the MAC is computed — a stronger refusal than `bad-mac`, not a weaker
  one. The coverage is asserted directly against the encoding instead.

**The refusal is one word.** Locally every refusal carries a distinct reason and
a sentence, because that is what makes a log worth reading. On the wire there is
exactly one answer. A test asserts both halves at once: four different local
reasons, one identical wire answer.

**The log never holds the body.** A record of what crossed the link would have
to be protected as carefully as the data it describes, and what was asked, under
what scope, by whom, and what happened are all answerable without it. A test
signs a body containing a passphrase and asserts the record does not contain it.

**Transport, in order of preference.** (1) Loopback, when both run on the same
machine. (2) The existing mesh-VPN listener — `listen.rs` already has the peer
check, the key, the size cap and the timeout; it gains an envelope-aware route.
(3) The cloud relay, for when the two are on different networks, carrying
envelopes it cannot read. (4) Nothing — and then AXUM says so and carries on
locally. Offline is a state to report, never to fake.

**Transfers are logged on both sides** with what was asked, what scope was
used, and what was returned. Anything that can act on your behalf owes you an
account of what it did — `guardrails/rules.ts` already says so.

### 6.6 AXUM's AI engine

Reuses `InferenceProvider`, `AIRouter`, `resources.ts` and `localModels.ts`
unchanged — they are already provider-agnostic and already refuse to offer a
model that will not fit. AXUM adds:

- A **`HavocDelegationTool`** registered in AXUM's own orchestrator. Delegation
  is a *tool*, not an inference provider: it is not "a bigger model", it is
  another system with its own tools, permissions and user, and modelling it as a
  provider would make a scope-checked cross-system call look like a model
  substitution in the routing table.
- Routing order unchanged from Victor's: native tools first, then local model,
  then cloud, then delegation. "Open my notes" never reaches an LLM.

**Model choice is deferred, deliberately.** The brief asks for an evaluation
rather than an assumption, and the machinery to do it honestly already exists.
What can be said now, from the hardware recorded in `docs/ARCHITECTURE.md`
(i5-1235U, 7.8 GB RAM, Iris Xe, no dedicated VRAM): a 4-bit 3–4B model is the
realistic ceiling on that machine, and the measurement already in the repo —
a 7B at 0.2 tokens/second against a 3B at 10.8, because the 7B was swapping —
is why no model will be named before it is run. A USB drive adds a second
constraint the dev machine cannot show: model load time is bounded by the
drive's read speed, so a model that fits in RAM may still take an unacceptable
time to start from flash. Qwen-family models are candidates with permissive
licences and genuine tool-calling, and so are others; the comparison belongs in
Phase 5 with measured numbers, on real removable hardware.

### 6.6a The four things asked for directly, each checked

Asked for on 22 December, in the owner's own words: run on the same local
Llama brain Victor used, through Ollama; fit on a flash
drive; open a window like Victor's automatically when the drive is plugged in;
ask for a password first. Three of the four work as described. One does not,
and it is the automatic part.

**1. The Ollama brain — already built, and already the primary path.**
Not a new requirement: `src/ai/OllamaProvider.ts` exists, implements the same
`InferenceProvider` interface as the cloud provider, and is registered in
`VictorKernel` at line 352. The whole path is wired — `transport.ts` pins
`LOCAL_INFERENCE_ORIGIN` to `http://127.0.0.1:11434`, `index.html`'s CSP allows
exactly that origin, `src-tauri/src/inference.rs` proxies it from the shell,
`src/settings/schema.ts` exposes the base URL as a setting, and
`ModelsWorkspace.tsx` shows what is installed. Its header already states the
intent: *"this is meant to be the primary brain: normal conversation should not
need a paid cloud API."* AXUM inherits all of it.

No model name is hard-coded anywhere. The runtime is asked what it has
(`/api/tags`) and `localModels.ts` judges each against measured hardware. So
"the same brain Victor was running" is a matter of which model is pulled, not
of code.

**On the model tag itself: Victor's self-report cannot be the source.**
Victor reportedly described itself as "Llama 3.1 1B / 1.2B". There is no 1B in
the Llama 3.1 family — it ships at 8B, 70B and 405B. The 1B exists in **Llama
3.2**, and `llama3.2:1b` is ~1.24B parameters, ~1.3 GB at the default q4_K_M.
Almost certainly that is the model, but a language model asked what it is
guesses, and guesses plausibly; it does not read its own weights. The real
answer is in Victor's configuration — an `OLLAMA_MODEL` value, a config file,
or `ollama list` on that machine. Worth one minute to confirm rather than
building on a model's description of itself.

**2. Fitting on a flash drive — yes, with one thing to decide.**
The weights are ~1.3 GB and the app is small; a 16 GB drive is ample. Load time
is bounded by the drive's read speed, not the CPU: roughly 45 seconds over USB
2.0, under 10 over USB 3.0, for the same file. Running it needs ~1.6–2 GB of
free RAM on the host, which is about any machine from the last decade.

The open question is *what runs the model*, and it is not a detail. Ollama is a
background service, not a portable binary. Officially there is a standalone
`ollama-windows-amd64.zip` holding the CLI and GPU libraries, intended for
running Ollama as a service, and it can be extracted anywhere and started with
`ollama serve` without an installer or admin rights. Two caveats: models and
config default to `%HOMEPATH%\.ollama` on the host, so `OLLAMA_MODELS` has to
be repointed at the drive or the portable-first promise is broken on the first
pull; and the zip is Windows-only, so macOS and Linux need their own binaries
on the same drive. That is three runtimes to carry, and the GPU libraries are
most of the bulk.

The alternative is a single self-contained inference binary on the drive
(`llama.cpp`'s server, or a llamafile) speaking to the same GGUF weights. Same
model, same answers, no service to install, nothing written outside the drive —
but a different HTTP API from the one `OllamaProvider` already speaks, so it
needs a sibling provider. Both are real options; this is a Phase 5 measurement,
not a guess, and the existing provider interface means either can be dropped in
without touching the router.

**3. A window like Victor's — yes. Opening by itself — no, not on any current
operating system.**
This is the one part that cannot work as described, and it is worth being
plain about, because the brief itself flags it.

Inserting a USB drive does not run a program on Windows 10 or 11. Microsoft
disabled `autorun.inf` for removable media because it was a primary malware
vector, and AutoPlay no longer supports AutoRun for non-optical media: for a
flash drive it can open a folder or show a prompt, and nothing more. It is not
a setting to switch back on. macOS never had the feature; Linux desktops at
most offer to open the file manager. Nothing on the drive — no file, no flag,
no trick — changes this, and anything that claims to is either describing a
pre-2011 Windows or describing a device that is not a flash drive (a
keystroke-injection dongle pretending to be a keyboard, which is malware
tooling, not a product).

What is actually available, in descending order of closeness:

- **Plug in, open the drive, double-click `AXUM.exe`.** One double-click. This
  is what every portable application does, and it is honest.
- **One-time registration per computer.** Once AXUM has been run on a machine,
  Windows allows an application to register as an AutoPlay handler, so
  inserting that drive afterwards shows "Open with AXUM" as the offered
  action — one click, on that machine, and still the user's choice. It is the
  closest thing to the request that exists, and it requires something installed
  on the host, which is a trade against the portable-first rule, so it should
  be optional and off by default.
- **A per-machine shortcut**, created with the user's consent, that launches
  AXUM from the drive. Still a double-click, but a familiar one.

Hiding this behind a Startup-folder entry or a scheduled task on the host would
technically produce an auto-opening window, and would also mean installing a
persistent hook on someone else's computer. That is not a portable app; it is
the behaviour of a thing users remove. Not proposed.

**4. A password before it opens — yes, and it must do more than gate a
window.**
Straightforward to build, and the right instinct. One correction to how it is
usually imagined: a password that only unlocks the interface protects nothing,
because the files are still readable by anyone who plugs the drive into another
machine. The password has to *derive the key that decrypts the profile*, so
that without it the data is unreadable rather than merely unshown.

Concretely: passphrase → Argon2id or PBKDF2 (high iteration count) with a salt
stored on the drive → AES-GCM over `profile/`. Wrong passphrase means the data
does not decrypt; there is no "deny the dialog" code path to bypass. The key
lives in memory for the session only and the salt is not the key, which is the
brief's own rule about not storing keys beside the data.

This is genuinely new work. `crypto.subtle` appears nowhere in Victor today —
nothing in the repository encrypts anything at rest. It is Phase 3, and it is
the one of the four with no existing code behind it.

### 6.7 Storage, sync and the honest distinction

Two explicit modes, as the brief requires.

**Portable-first.** The drive is the source of truth. Nothing is copied to the
host beyond unavoidable runtime residue. Sync is off. AXUM works to the limits
of what it has locally.

**Connected.** Authorised categories — memories, notes, conversations, files,
settings, projects — sync independently, each with its own on/off. Conflicts are
detected (per-record version vector plus a content hash) and surfaced, never
silently resolved by timestamp. The interface states, per item, whether it is
local, synchronised, or cloud-only.

**The thing that must not be fudged:** a phone cannot read a drive that is not
plugged into it. Remote access to AXUM's data means a cloud copy of the
categories the user authorised. That will be said in those words in the
interface, with encryption, a stated retention period and a deletion path that
actually deletes. AXUM will never describe cloud-hosted data as living only on
the drive.

### 6.8 Security

Encryption at rest does not exist in Victor today and is new work, not reuse.
Proposed: a profile key derived from the user's passphrase with a memory-hard
KDF (Argon2id where available, scrypt otherwise), per-record AEAD
(AES-256-GCM via `crypto.subtle`, or the Rust side in the Tauri host), the salt
and KDF parameters stored beside the data and the **key never written there**.
A wrapped-key file protected by an OS keystore may be offered as a convenience
on a trusted machine, clearly labelled as a convenience, and never on the
portable drive by default.

What will not be claimed: that a flash drive is secure because the files are on
it. An unencrypted drive is readable by anyone holding it, and a drive encrypted
with a weak passphrase is readable by anyone patient. Both get said plainly, and
`guardrails/rules.ts` gets AXUM entries marked `promise` until the code lands.

## 6.6b Three more requirements, and the two that need correcting

Asked on a later call, after the four in 6.6a. Same treatment: what holds, what
does not, measured where it can be measured.

### "Put the 8B and the 3B on the stick and pick by memory"

**Holds, and most of it was already built.** `@hx/modelfit` now answers exactly
this. Two corrections to the numbers that were discussed, though.

The threshold that matters is **free** memory, not total, and the difference is
not small. An 8B model at 4-bit is 4.7 GB of weights and about **5.9 GB
resident** once context and the runtime are counted. A 16 GB laptop with 5 GB
free does not run it — the machine could, this moment cannot — and gets the 3B
instead. A 16 GB laptop with 7 GB free does run it, tightly. A rule written
against total memory would have offered the 8B to both and to every 8 GB
machine, which is how a model ends up swapping at a fifth of a token per
second. That figure is measured, on the machine this was written for.

The second correction: **"about 7 GB in total" is right for the weights and
wrong for the drive.** 6.7 GB of weights, plus three application builds, plus
an inference runtime per operating system. The runtimes are the unmeasured term
and the large one — Ollama's own distributions carry GPU libraries and run to
roughly a gigabyte each. A 16 GB drive is the floor and 32 GB is the honest
recommendation, before any of the user's own data.

### "Windows, Mac and Linux builds side by side on one stick"

**Holds, with four limits worth saying out loud before anyone buys a drive.**

**The drive cannot be FAT32.** A FAT32 volume cannot hold a file larger than
4 GiB, and the 8B model's weights are 4.7 GB. Most USB drives ship formatted
FAT32. It has to be **exFAT**, which Windows, macOS and Linux all read and
write. This is a one-line fact that would otherwise be discovered as "the copy
failed at 4 GB" with no explanation.

**macOS will block it the first time, on every Mac.** An unsigned application
bundle run from removable media is quarantined by Gatekeeper and refused with a
message that does not explain itself. The user can allow it — right-click,
Open, or clear the quarantine attribute — but they have to be told that in
advance, or they will conclude the drive is broken. Signing and notarising
removes this and requires a paid Apple Developer account; without one the
friction is per-Mac and permanent. `BuildEntry.caveat` carries this sentence so
it reaches the screen rather than staying in a document.

**Apple Silicon and Intel Macs need different code.** A universal binary
carries both and is the right answer; it is also roughly twice the size. Worth
noting that a page cannot tell which Mac it is on — Safari reports Intel on
Apple Silicon deliberately — so the shell has to answer, which is what the new
`host_platform` command is for.

**The Linux build is the least portable of the three, which is the opposite of
what one would expect.** The desktop shell is Tauri, and on Linux Tauri renders
through the host's own WebKitGTK; a machine without `webkit2gtk` installed
cannot run it, and installing that needs administrator rights, which is exactly
what a portable drive is meant to avoid. (This container is such a machine, and
the package was not available to install — the Rust side of this change is
therefore type-correct and unit-testable but has not been compiled here.) An
AppImage bundling the libraries is the usual answer and needs measuring rather
than assuming. Windows and macOS have no equivalent problem: both ship a system
web view.

**ARM Windows is a fourth build, not a variant.** Snapdragon-based Windows
laptops are x64-incompatible without emulation. `buildFor` refuses to hand them
an x64 build rather than let them run one slowly for no stated reason.

### "Make model setups that fit the top five computer brands"

**This one does not hold, and the alternative is better.** Picking by brand
cannot work, for a reason that has nothing to do with effort: brand does not
predict the hardware. Every one of the top five sells machines spanning 4 GB to
128 GB of memory, integrated graphics to discrete, x86 to ARM. Two machines with
the same badge and the same year routinely differ eightfold in the only figure
that decides which model runs. A table keyed on make and model would be wrong
the week a new line ships and could not be corrected from an offline drive.

What those brands' machines have in common is not a brand at all — it is the
spread of specifications — and that is what `selectModel` reads: free memory,
then total memory, then the instruction set. A Lenovo with 8 GB and a Dell with
8 GB get the same answer, which is the correct behaviour and is also why the
brand list is not needed to produce it.

The market ranking itself is also less settled than it was presented. Gartner's
preliminary Q3 2026 figures put Lenovo at 27.1%, HP at 18.7%, Dell at 13.7% and
Apple at 10.5%; the fifth place is genuinely contested between Acer (7.0% in
secondary reporting of Gartner's own table) and ASUS (9.3% per Omdia, a
different firm counting differently). Nothing here depends on resolving that,
which is rather the point.

Where the platform *does* matter is covered: Apple Silicon versus Intel, ARM
versus x64 Windows, and the three operating systems — all architectural facts,
all handled by `buildFor`, none of them a brand.

## 6.6c The notepad, and why it is a mirror rather than a shared notebook

Asked on the same call, then corrected by the user a minute later. The
correction is the requirement, and it is the stricter of the two readings:

> the portable side shares its notes with the host, every time it is used; the
> host shares nothing back, except specific things that are asked for.

### The phrasing does not survive contact with itself

"Share the same notepad" and "one-way" cannot both be true. A shared notebook
is two-way by definition — that is what makes it shared. What the correction
describes is a **mirror**: the portable side's notes are copied up, the host
keeps them, and nothing comes back.

That is a perfectly good design, and arguably the better one for a drive that
travels. But it has two consequences that follow directly, and they are written
down here rather than left to be discovered six months in:

- **The host becomes the complete archive and the drive a partial one.** Lose
  the drive and nothing is lost. That is the upside, and it is a real one.
- **A note made at home never appears on the drive.** If the expectation is
  "my notes are with me wherever I am", this does not deliver it, and no amount
  of implementation will — it is what one-way means. The per-item request is
  the escape hatch, and it is manual by design.
- **A note made on a borrowed machine does end up at home.** The flow does not
  distinguish where a note was written. Whether that is wanted is a real
  question and is raised below rather than assumed.

### Built: the asymmetry is structure, not configuration

`packages/link/src/policy.ts`. The standing grant held by the host side is
`notes.write` and nothing else. The standing grant held by the portable side is
**empty**.

Empty rather than "configured not to send", because the failure modes differ.
A host politely configured not to read is one wrong line away from reading, and
nothing looks broken when it does. A side that has granted nothing refuses
whatever arrives, and the refusal is the default rather than the exception.

Notably the host does **not** grant `notes.read` to the portable side, even
though the portable side writes notes to it. Granting read "so it is there if
needed" is exactly the standing permission this design exists to avoid: it is
invisible while unused and total the moment it is used. 14 tests hold this,
including one that walks every scope in the enumeration and asserts the
portable side refuses all of them.

### Built: "unless specific things that I ask" is a ticket, not a scope

A scope is the wrong shape for that sentence. A scope says *this kind of thing
is allowed from now on*; what was asked for is *this one thing, now, because I
said so*. A scope cannot be spent, does not name what it covers, and outlives
the reason it was granted.

So: a `PullTicket`, issued by a person's action, naming exactly one item, valid
five minutes, usable once, and compared rather than trusted — a ticket for one
note cannot answer a request for another, however well signed that request is.
Checked and spent in a single call, for the same reason `ReplayMemory.admit` is
one call: between a check and a spend, a second request fits.

Two details that are easy to get wrong and are tested:

- **A wrong guess does not spend the ticket.** Otherwise anyone able to send
  one request could cancel a person's authorisation by guessing wrongly at what
  it was for — a denial of service costing the attacker one message.
- **A wildcard is compared literally**, so an item of `*` matches only an item
  actually called `*`. A pattern is a standing grant wearing a ticket's
  clothes.

### Not built, and the decision that blocks it

"Every usage" means the drive pushes its notes each time it is used. On a
borrowed computer, or at home with the host switched off, there is nothing to
push to. So there has to be an outbox: notes queue on the drive and go up when
the host is reachable.

The part that matters is not the queue, it is the honesty about it. A status
that says *synced* when it means *queued* is precisely the failure the brief
names — `Do not fabricate successful transfers`. The rule is that nothing reads
as sent before an acknowledgement arrives, and a person can see how many notes
are waiting.

**The open question, which is the user's to answer:** on a borrowed computer,
should notes queue for the trip home, or not be recorded at all? Queueing means
work done on someone else's machine ends up in the home archive, which may be
exactly right or exactly wrong depending on whose machine it was. Not recording
means the drive is read-only away from home, which is safe and much less
useful. A third option — queue, and ask before the batch goes up the next time
the host is reached — costs one prompt and keeps the choice with the person,
which is what the rest of this design does elsewhere.

This is Phase 7 work, and the question should be settled before it starts
rather than during.


## 6.6d The size budget, and the other half of the notes format

Two more items, and for once both resolve cleanly.

### "Under 20 GB, and about 8 GB or less per model"

**It fits, with room to spare, and the current plan was never close to the
limit.** Measured rather than asserted — `packages/modelfit/src/budget.ts`
checks it and `budget.test.ts` holds the figures, so a later change that breaks
the budget fails the build instead of being discovered when a copy stops at
94%.

| | |
|---|---|
| 8B model, 4-bit | 4.9 GB |
| 3B model, 4-bit | 2.0 GB |
| Three application builds with runtimes | ~3.4 GB |
| **Total** | **~10.3 GB** |
| **Spare against the 20 GB budget** | **~9.7 GB** |

Each model is well under the 8 GB per-model ceiling; the larger is 4.9 GB.

The one fact that makes this comfortable rather than impossible: **the weights
are carried once, not once per operating system.** GGUF is platform
independent, so all three builds read the same files. Duplicating them per
platform is an easy mistake when adding a fourth build, and the interesting
thing is that it would *not* break the budget — 17.2 GB still fits — it would
merely consume almost all the headroom, dropping the spare room for the user's
own notes and files from nearly 10 GB to under 3. So the test asserts the
headroom rather than the verdict, because the verdict would not have caught it.

**A correction to something said earlier**, which may have prompted the budget:
the "32 GB drive" recommendation was about the *drive* to buy, with headroom
for the user's own data — not about the size of the installation. The
installation is ~10 GB. A 16 GB drive holds it with about 5 GB free.

**What would be trimmed if it ever got tight**, in order:

1. **The three runtimes, which are the waste.** 3.4 GB of the 10.3 is three
   copies of substantially the same inference code, each carrying GPU
   libraries. One small self-contained inference binary per platform is tens of
   megabytes, taking the whole installation under 7.5 GB. This is also the
   change that removes the Ollama portability awkwardness in 6.6a, so it is
   worth doing on its own merits rather than only under pressure.
2. Nothing else, really. The models are the point and they are already
   modestly quantised.

In fact the headroom runs the other way: with ~9.7 GB spare the 8B could be
carried at a **better** quantisation — 6-bit is about 6.6 GB, still under the
8 GB per-model ceiling — which is a quality gain inside the budget rather than a
compromise against it. There is a test for that too.

### The notes format, matched against the implementation rather than a summary

The other half of the notes sync exists, on another branch of this repository,
with its format documented and implemented. It was read directly rather than
taken on report, which is the only reason the following is stated as fact.

AXUM's half is now `packages/link/src/notes.ts`, written against that
implementation. The format: `id`, `content`, `updatedAt`, optional `title` and
`tags`, sent as a batch, with the envelope left to the protocol.

**The requirement the receiving side cannot check, and this side must: an id
has to be stable across syncs.** It is the only thing distinguishing a repeat
from a new note. A sender minting a fresh id each time turns every sync into a
pile of duplicates — and the failure is invisible from the sending side, where
each sync reports success. So `checkBatch` refuses the two shapes that cannot
be stable, a bare timestamp and a bare UUID, on first sight; it accepts them
once they have been sent before, because at that point they have survived a
sync, which is stability in the only sense that matters.

It also refuses a future-dated `updatedAt`, with a minute of tolerance for
clock drift between two machines. The receiver trusts that figure for ordering
and nothing else, which makes a future timestamp the one way a sender could
make a stale edit win permanently: every later edit would look older.

Rejections are local, and deliberately so. The receiver answers with a single
word by design, so a note refused there is a note the sender cannot explain.
Anything knowable before sending is checked before sending.

### One genuine divergence between the two halves

The receiving side sends back notes carrying a hand-applied tag. The policy
built here grants the portable side **nothing** standing. Both are faithful
readings of "unless specific things that I ask", and they are not the same
design.

They reconcile without either side bending, and the reconciliation is worth
stating because it is easy to get wrong in implementation: **the portable side
accepts no unsolicited anything; it accepts a correlated reply to a request it
issued itself.** A reply to one's own request is not an inbound push and needs
no standing grant — it needs correlation to a request that was made, which the
envelope's `id` already provides. The hand-applied tag stays where it belongs,
on the side that holds the data, because the side holding the data is the side
that decides what leaves.

`acceptReturned` checks the tag a second time on arrival. Not distrust —
arithmetic. Two independent filters fail together far less often than either
fails alone, and the cost is one comparison per note.


## 6.6e The table: which model, which build, which device

Asked for directly. Every figure below is **printed by the shipped code**, not
computed by hand — `assessFit`, `buildFor` and `planForHost` were run over each
machine and the output transcribed. The thresholds were found by searching for
the crossover rather than derived from the constants, because arithmetic done
by hand about this has been wrong twice in this project already.

### The models

| Model | On disk | Needed while running | Minimum machine | Starts when free memory is | Comfortable when free memory is |
|---|---|---|---|---|---|
| `llama3.1:8b` (4-bit) | 4.9 GB | 6.13 GB | 10.7 GB total | ≥ 6.1 GB | ≥ 8.8 GB |
| `llama3.2:3b` (4-bit) | 2.0 GB | 2.50 GB | 7.0 GB total | ≥ 2.5 GB | ≥ 3.6 GB |

"Needed while running" is the file plus 25% for context, activations and the
runtime. "Minimum machine" is total memory below which the model is refused
permanently, no matter what is closed — the machine keeps about 4.5 GB for
itself whatever the user does, measured rather than assumed.

The exact tags are still provisional pending the one on the existing machine;
see the open question at the end of 6.6a.

### What each kind of device gets

| Device | Build | Model | Verdict |
|---|---|---|---|
| Windows x64, 32 GB (24 free) | `windows-x64` | `llama3.1:8b` | comfortable |
| Windows x64, 16 GB (7 free) | `windows-x64` | `llama3.1:8b` | tight |
| Windows x64, 16 GB (5 free) | `windows-x64` | `llama3.2:3b` | comfortable |
| Windows x64, 8 GB (3 free) | `windows-x64` | `llama3.2:3b` | tight |
| Windows x64, 4 GB (2 free) | `windows-x64` | none | will not fit |
| **Windows ARM / Snapdragon** | **none** | **none** | **no build yet** |
| Mac Apple Silicon, 16 GB (9 free) | `macos-universal` | `llama3.1:8b` | comfortable |
| Mac Apple Silicon, 8 GB (3 free) | `macos-universal` | `llama3.2:3b` | tight |
| Mac Intel, 16 GB (7 free) | `macos-universal` | `llama3.1:8b` | tight |
| Mac, architecture unreadable | `macos-universal` | `llama3.1:8b` | tight |
| Linux x64, 32 GB (20 free) | `linux-x64` | `llama3.1:8b` | comfortable |
| iPad / iPhone | none | none | the OS will not run it |
| Android phone | none | none | the OS will not run it |

### Two things the table exposed

**Windows on ARM has no build.** Snapdragon laptops get nothing. `buildFor`
refuses to hand them the x64 binary, which is the right refusal — emulated, it
would run at a fraction of the speed with nothing on screen explaining why —
but the honest status is that this device class is unserved. Adding a fourth
build is the fix and it costs drive space; the budget has room (9.7 GB spare).

**A phone was being promised a model it could never run.** Asked separately,
`buildFor` returned null for iOS while `selectModel` returned the 3B as
"tight" — true about the memory, false about everything else, because there is
nothing on the drive that iOS will execute. Both halves were right and the pair
was a promise the drive cannot keep.

Fixed by composing them: `planForHost` returns a build and a model together,
and when there is no build there is no model, whatever the arithmetic says.
This is the bug that tabulating found and ordinary use would have shipped — the
two functions were each correct and the composition was not, which is the kind
of defect that no test of either one catches.

### The drive, totalled

| | |
|---|---|
| Model weights, carried once for all three systems | 6.9 GB |
| Three builds with their runtimes | 3.4 GB |
| **Total** | **10.3 GB** |
| **Spare against the 20 GB budget** | **9.7 GB** |


## 6.6f Exit, and what is actually left behind

Asked for on the same call: *press Exit, have it clean up in ten seconds or
less, then pull the drive out.*

**The impossible half was solved by the person asking.** A program cannot clean
up *after* its drive is removed, because the program is on the drive. Cleanup
happens on the way out, before removal — which is exactly what they described,
so there is nothing to correct.

Built as `packages/portable/src/residue.ts`. 14 tests.

### A ledger, not a sweep

Artifacts are **recorded when created, never discovered at exit**. Discovering
what to delete by looking around a stranger's machine means guessing, and a
guess that deletes is the worst kind. An unrecorded file therefore survives;
the alternative is deleting someone else's data from their own computer, which
is not a trade worth making.

The ledger lives **on the drive**, for the case that matters most: the drive
pulled out without Exit, or power lost. The host still holds what was there and
nothing on the host knows it. On the drive, the next run on that machine
finishes the job — and the limit is stated rather than hidden: if that machine
is never used again, what is on it stays.

### "Leaves no trace" is not the claim, and will not be made

The claim is that the application removes **its own** data. It does not pretend
the machine has no memory of it having run.

Operating systems record that a program ran — prefetch, registry usage
counters, event-log lines, the record of a drive having been attached. Those
are never touched, for two reasons:

1. A user-level program has no business rewriting the system's own logs. The
   brief says the operating system is not to be interfered with, and this is
   where that rule bites.
2. **A program that erased the evidence of its own execution would be behaving
   exactly as malware behaves**, and would be detected as such — probably by
   the very antivirus on the borrowed machine it was trying to be polite about.

So `os-record` is a category rather than an exception, and such entries stay
*in* the cleanup plan with their reason attached rather than being omitted. A
person asking what is being deleted gets the whole answer, including the part
that is not.

### The ten seconds hold, because of a design decision

Nothing large goes on the host: **the web view's data folder is pointed at the
drive.** That is the load-bearing change and it is worth naming, because the
default is the opposite — a desktop web view puts its cache, local storage and
databases under the host user's profile, which on Windows means
`%LOCALAPPDATA%`. Left alone, the single biggest thing AXUM leaves behind would
be on the host by default.

With the redirection, what remains on the host is caches and scratch in
megabytes, and deleting megabytes is instant. `estimateCleanup` answers from
the actual plan rather than asserting, at a deliberately pessimistic 20 MB/s —
slower than any internal disk, about right for a tired USB 2 stick. Being wrong
that way costs a cautious message; being wrong the other way costs a countdown
that reaches zero while files are still going.

So the honest answer to "ten seconds or less" is **yes, and here is why it is
not a guess**: it is 1.5 seconds of teardown plus a few megabytes, with a
tested path that admits it when something large ended up on the host after all.

### Safe to remove is not the same as cleanup finished

Two conditions, the second being the one people forget: the host is clean,
**and** the drive's own writes are flushed with every handle closed.

An open handle is exactly why a computer refuses to eject, and refusing to
eject is why a person pulls the drive out regardless — which is how a profile
gets corrupted. So an unfinished write outranks an unclean host in the
message, being the one that costs data. Three distinct states, each with its
own sentence: still writing, drive safe but computer not yet clean, and done.

### What is not built

The host adapter that actually deletes. This package decides and reports; the
deletion is a Tauri command, and keeping the two apart is what lets every
decision above be tested without a filesystem to ruin. Phase 3 work.


## 6.6g Sending it home before deleting it, and the one approval that is missing

Two things came together on the call. The observation: log files take up room
on a drive that also has to hold models. The instruction: *share all its data
into Victor immediately, and delete all data of itself.*

### Built, with the rule the request did not state

`packages/portable/src/handoff.ts`, 16 tests. **Nothing is deleted until its
arrival has been acknowledged.**

That rule is not in the request because nobody thinks to put it there, and
leaving it out is how the feature destroys data. Send-then-delete is one
network failure away from losing everything, and the failure is the *normal*
case for a travelling drive: a borrowed computer with no route home, or the
home machine switched off.

So `sent` and `acknowledged` are separate states and only the second permits
deletion — collapsing them is exactly the fabricated transfer the brief
forbids. There is no method that takes the sender's word for arrival. A
receipt for something never sent is ignored, being a bug or a forgery and in
neither case a reason to delete someone's only copy. A failed item is not
rescued by a late receipt; it is sent again.

`wipeable()` is the function that would have to be wrong for data to be lost.
It is three lines, and a test enumerates all four states and asserts that
exactly one of them permits deletion, so adding a fifth cannot quietly make it
deletable.

**What the user is told** is never "synced" when it is not. Three sentences for
three situations: everything home and clearing; *N* of *M* sent with the rest
staying; or unreachable, nothing cleared, everything stays and goes next time.
A person who reads the third and unplugs has lost nothing.

### Where "all data of itself" stops

Short of the profile: preferences, persona, and the link key. Wiping those
would reset AXUM to a stranger on every use, which is not what anyone means by
clearing out logs. The distinction is **accumulated** data — logs, history,
notes, unbounded, and what the request is actually about — against the
**profile**, which is small, bounded and what makes it itself.

A cap backs this up at 256 MB, which is 2.4% of the drive's 10.3 GB use. The
user's observation was that logs eat room; a cap turns that from something to
remember into something that cannot happen.

This reading should be confirmed rather than assumed. If they did mean *all*
of it, including preferences and persona, that is buildable — it simply means
AXUM starts fresh on every use, and they should choose that knowingly.

### Tailscale: described, not built, and why

The mechanism question this raises is real: reaching the home machine from a
borrowed computer needs a network path, and the proposal on the call was
Tailscale with an embedded connection, so nothing is installed on the host.

**It is a good fit and it is not built, because the approval for it did not
reach here in a form I can rely on.** The agreement was a bare "Yes, please"
with nothing recording what it answered, so what it approved cannot be
established from this side. That is a deliberately boring reason and it is the
right one: the thing being approved is a persistent private-network identity
on a device that travels.

What it would need from them, so the decision can be made properly:

- **A Tailscale account**, and the home machine already on it. The other
  half's plan reportedly assumes Tailscale on the PC and phone, so this may
  already be in hand.
- **How the drive authenticates.** This is the part worth thinking about
  before agreeing. A drive carrying a node key is a drive that can reach the
  home network, so the key has to sit inside the encrypted profile and be
  unavailable until the password has been entered — otherwise the drive is a
  network credential that anyone who finds it can use.
- **What happens when it is lost.** The answer has to be that one device is
  removed from the network and the key stops working, from any machine, within
  minutes. If that is not the answer, the feature should not ship.
- **Ephemeral rather than permanent nodes**, so a drive used once on a
  borrowed computer does not leave a node sitting in the network list forever.

Nothing above is a reason not to do it. They are the questions to settle first,
and the handoff built above works over any transport, so this decision does not
block it.


## 6.6h AXUM core, first piece: the character

`Start AXUM core` — the persona, which the plan had marked next, and which is
the right first piece because everything AXUM says passes through it.

### The mechanism was extracted; the character was not

Victor's register repair is 375 lines of hard-won matching, and every phrase in
it was measured rather than imagined — each one is something a small local model
actually produced. Duplicating that for AXUM would have been the worst of the
options: two copies of the same machinery drifting apart, with the measurements
attached to only one of them.

So it moved to `packages/persona/` with the **vocabulary as a required
parameter**, and `src/persona/register.ts` became the binding that supplies
Victor's own. The existing persona tests are unchanged, and **passing them is the
evidence that Victor's voice did not move when the mechanism went under it** —
which was the thing at risk, the brief being explicit that Victor's personality
is not to be silently changed.

### AXUM fails in the opposite direction, and that is the whole point

This is the finding worth recording. Victor is described as a composed British
professional, and a small model handed that description reaches for the butler:
`Affirmative, sir`, `as you wish, my lord`. Its vocabulary catches exactly that.

AXUM is asked to be intelligent, professional, efficient and naturally
conversational — and a model handed *that* produces `Absolutely! I'd be happy to
help. Great question!`

**None of that is archaic and none of it is terminal.** Victor's list, applied to
AXUM, would not catch a single instance. The eager service desk is AXUM's own
failure mode and it is the likelier of the two, because it is what a
helpful-assistant register sounds like in the training data.

So the vocabularies overlap only where the failure belongs to both — the console
openers, and the model talking about being a model. AXUM adds enthusiasm openers,
enthusiasm flourishes, over-familiar address (`buddy`, `pal`, `my friend`) and
trailing cheer. And it deliberately **omits** the costume-drama vocabulary,
because AXUM is in no danger of it and a list nobody can justify grows by
superstition. There is a test asserting the omission, so a future tidy-up that
"unifies" the lists fails rather than quietly converging the two characters.

### The address rate is a separation mechanism

A fifth for AXUM against Victor's third. The brief's word is "sparingly", which
has to mean less than the assistant already at a third — but the stronger reason
is that **two assistants using the same two forms at the same cadence are one
assistant with two names.** The rate is one of the few levers that separates
them in ordinary conversation, and spending it is cheap.

There is a difference in kind too: Victor's register *is* deferential, so "sir"
is part of its voice. AXUM's is professional rather than deferential, so "sir"
from AXUM is warmth — which works at a fifth and reads as performance at a third.

`AddressWindow` now carries the rate as a constructor argument for that reason
rather than for configurability.

### Two things the prompt is tested for

Both would erode quietly rather than break loudly, which is why they are
assertions and not intentions:

- **AXUM is not a replacement.** The prompt tells it there is another assistant
  with tools it does not have, and to hand work over rather than attempt it
  badly. The brief is explicit on this and a persona prompt is exactly where it
  would slide.
- **"I sent it" and "it arrived" are different sentences.** The prompt forbids
  claiming a transfer succeeded without being told it did — the same rule
  `@hx/portable`'s handoff enforces in code. Belt and braces, because this is
  the one that costs the user their data.

### The hygiene guard, narrowed rather than widened

`packages/axum-persona/` names AXUM throughout, as it must. The guard's rule was
"no package names an application", which is the right rule for *shared* code and
the wrong one for a package that belongs to one application by name.

So the exemption is keyed to the directory name — `packages/<app>-*` is that
application's own — which makes it visible from the path rather than recorded in
a list someone has to find. Everything under `packages/` not named for an
application is still held to the full rule, verified by planting both product
names in `packages/persona/` and watching both fail.

An application-owned package may also name the *other* application, and that is
deliberate: AXUM's prompt cannot tell it that it is not a replacement for Victor
without naming Victor.

### The startup, and the step that was removed

`apps/axum/` now carries the seven-step sequence — as six stages, and the
missing one is the finding.

**`authenticate` is absent on purpose.** A passphrase checked against a stored
hash is a *gate*, and anyone holding the drive walks round a gate by reading the
files directly. The only version that means anything is one where the passphrase
is the input to the key derivation and the proof of a correct passphrase is that
the profile decrypts at all. So no stage compares a passphrase to anything,
because nothing is stored to compare it to.

The consequence is stated rather than hidden: a wrong passphrase and a damaged
profile arrive as the same failure, `profile-undecryptable`, and AXUM says the
two look identical from where it stands. They do.

Two further properties were made structural rather than left to the screens:

- **A status may not claim more than the sequence has reached.** Before the
  profile loads AXUM knows its name and version and nothing about the person.
  `describe()` derives that from the stage reached, so a screen cannot overstate
  it. `open()` is split from `unlock()` so the unlock screen can still carry
  AXUM's name — the drive config is non-secret precisely so the only honest
  unlock screen is not a blank one.
- **A machine with no engine still starts.** A borrowed machine with no build for
  its architecture, or too little memory for the smallest model, is not a failed
  start: AXUM holds the profile, writes notes and syncs when it gets home. It
  reports no local engine using the sentence `planForHost` already composes.
  Treating it as a failure would refuse exactly the machines the drive exists
  for.

Failures are sentences rather than codes, and a test asserts that none of them
contains "error", "unknown" or "failed". A wrong passphrase leaves the drive open
rather than shut, so a mistype returns to the unlock screen and not to drive
detection.

### 6.6j AXUM runs, in a browser, with no drive at all

`npm run dev:axum`. Open the page, choose a passphrase, and AXUM is running —
no stick, no Tauri, no Tailscale account. Driven end to end in a real Chromium
against real origin-private storage: it names itself while locked, creates the
profile on a first unlock in 236 ms at 600,000 PBKDF2 rounds, stores only an
encrypted envelope, asks to *open* rather than *create* after a reload, gives
the honest both-look-identical message for a wrong passphrase, reopens with the
right one, and logs no console errors.

**The stick was never a dependency.** `resolveRoot()` returns a path and nothing
parses its shape — a decision made so that `E:\` and `/Volumes/AXUM` could both
work, and which turns out to let a browser hand back `opfs:/axum`, which is not
a path at all. Running without a drive is strictly *easier*: no residue
tracking, no per-OS builds, no safe eject.

#### The bug that only appeared by running it

The unlock screen kept offering to *create* a profile that already existed. It
inferred "first run" from `state.profile === null`, which is true before every
unlock by design. Three test suites missed it because each was right about its
own layer; the composition was wrong. The fact moved to
`DriveConfig.profileExists` — the non-secret pre-unlock layer, and the one that
genuinely knows.

This is the second instance of that defect class in AXUM, after `planForHost`.
Both times: every function correct, the composition not, and no test of either
one catching it.

#### What the screen says, and will not say

**"On this computer, in this browser."** On the screen, not in a tooltip.
Origin-private storage is not a drive — it does not travel, and the browser may
clear it. `navigator.storage.persist()` is a request, and the page reports what
the browser actually answered rather than that it asked.

A page carries no weights, so the engine stage reports no local model. The
sequence already treats that as a working start, which it is.

#### The passphrase, and what it is worth

PBKDF2-HMAC-SHA-256 at 600,000 rounds, OWASP's current figure. Argon2id is
better and is not in WebCrypto; a WASM build for it is a dependency the brief
rules out, so the trade is named rather than buried. The key is never stored and
is derived non-extractable. The salt and IV sit beside the ciphertext, which is
correct — they are not secret and are useless alone — and a fresh IV goes on
every write, since reusing one does not weaken AES-GCM but breaks it.

One property found by writing a bad test helper: **the stored iteration count is
authenticated by being an input to the key.** Editing it in the file does not
buy an attacker a faster crack, it gives them a profile that no longer opens.

OPFS rather than `showDirectoryPicker()` because the picker is Chromium-only and
the brief names iPhone, Mac and Chromebook in one sentence. The picker is the
upgrade, not the default.

### 6.6k AXUM talks to Ollama

Driven end to end in a real browser against a stub runtime. AXUM finds it,
lists its models, sends the system prompt, gets a reply, and puts that reply
through its own register before showing it:

```
model sent back : "Absolutely! The ferry leaves at 06:40, sir. Let me know if there's anything else, sir!"
AXUM showed     : "The ferry leaves at 06:40, sir."
corrections     : terminal: Absolutely!
                  address-repeat: sir
                  service-tag: Let me know if there's anything else, sir!
```

That is the persona layer finally doing the job it was built for. Every AXUM
sentence until now was one somebody wrote; this one was written by something
asked to stay in character and free to decline. The corrections are recorded on
the turn and shown on request rather than applied quietly — a personality layer
nobody can inspect is one nobody can tell is misfiring.

#### The third failure, which only exists in a browser

Victor keeps two Ollama failures apart: not running, and running with nothing
pulled. A browser adds a third and it is the likeliest to be misreported — the
runtime is running and **refusing this page**. `fetch` cannot see the
difference, because a cross-origin rejection and a dead port both surface as
the same `TypeError`, deliberately, so a page cannot port-scan its host.

Separated with a second `mode: 'no-cors'` request, measured in Chromium before
it was coded: nothing listening throws on both probes; a refused origin throws
on the first and *resolves opaque* on the second. All three states now produce
distinct sentences naming distinct fixes.

Victor's provider is left alone. It goes through a native proxy, has no CORS
problem, and **its user-facing sentences are woven through it in Victor's own
register** — reusing it directly would have given AXUM Victor's voice. That file
lives in `src/`, so the hygiene guard had never scanned it for exactly this.

#### What the rendered page caught that no test did

A screenshot of the working build showed two sentences that could not both be
true:

> This drive has no build for this machine, so nothing on it will start here.

at the top of a page that was visibly running, and

> There is no local model on this machine

directly above

> Ollama is running here with 2 models.

Both produced by correct code. The drive planner was right about the drive — it
was being asked a question about a host that *has* no drive and had no way to
know. So `planEngine` is now asynchronous and the host answers in its own
terms: a drive plan where there is a drive, a runtime probe where there is a
browser. And the second contradiction was two probes at two moments both
volunteering an opinion, so the conversation panel — the one that can
refresh — now owns that statement alone.

**Third instance of this defect class in AXUM**, after `planForHost` and
`profileExists`. Every function correct, the composition not. The pattern is
worth naming: it is never caught by a test of either part, and twice now it took
looking at the actual output.

### 6.6l Conversations are kept, encrypted, and wipeable

Verified in a browser: two exchanges, reload, re-unlock, reopen, forget. On
disk there is a sealed index and one sealed file per conversation; neither
"ferry" nor "raining" appears anywhere in them. After `Forget all`, the
conversations are gone and the profile is untouched.

The stored assistant turn is the **repaired** text, not what the model sent.
Keeping the raw reply would let a reload resurrect a sentence the register had
already rejected.

**They are not in the profile**, and that is the point. The split is the one
`PROFILE_KEEPS` already draws: the profile is small, bounded and the thing that
makes AXUM itself; a conversation log is accumulated data that grows without
limit and is what Exit wipes. One file for both would make the distinction
unenforceable.

One file per conversation, because a corrupt file should lose one conversation
rather than all of them — on a drive pulled out mid-write that is not
hypothetical. Save writes the conversation then the index; delete removes from
the index then the file. Both orders chosen so whichever step happens alone
leaves the recoverable state.

What the sealing does not hide, stated rather than glossed: file count, sizes
and modification times. Someone with the computer but not the passphrase can
tell AXUM has been used and roughly how much — not what about.

And the profile key never enters the component tree. A secret in React state is
a secret in every dev-tools inspector and every serialised error report, so the
key stays in the closure and components get a `Journal` that holds it.

### 6.6m The password on every launch, confirmed — and the lock that was missing

Asked for on a call: AXUM should ask for a password every time the stick goes
in, like Victor. **It already did**, and that is now proven rather than
asserted — a test writes a profile with both the link key and the network key
populated and checks that neither appears anywhere in storage, and another
launches three times over the same storage to confirm there is no path to a
running AXUM without the passphrase. Both keys are fields inside the profile
ciphertext, so there is nothing to open until the key is derived.

What was genuinely missing is the other half. **A drive ends its session by
being pulled out; a browser tab never does.** Left open on a borrowed computer
it stays unlocked for days, and the next person to use the machine is the one
who benefits. So there is now a Lock, and an automatic one after fifteen
minutes without a pointer, a keypress or a tab switch.

Locking throws the host away rather than setting a flag. The derived key lives
in a closure, out of the component tree, so the only way to stop holding it is
to stop holding the closure — rebuilding the host drops the key and the journal
with it. A flag would have left the key in memory behind a boolean, which is a
lock only until somebody reads the heap.

Lock also removed something: the "Start AXUM" button. Locking landed on it
rather than on the passphrase box, one press between a person and what they
came for. Loading the page *is* plugging the drive in, and nothing secret is
read by opening, so there was nothing for a button to guard.

One honest note for the brief's "do not interfere with the operating system":
this locks AXUM, not the computer. It does not and will not lock the machine,
hold the screen, or wait for the drive to be removed.

### 6.6n Exit

One press, as asked. Measured in a browser at **90 ms**, against a ten-second
budget.

```
report says :
  There is no connection to Victor yet, so nothing has been handed over
  and nothing has been cleared.
  2 items still in this browser, because Victor has not confirmed having
  them. Nothing has been lost.
  Signed out, and AXUM is locked.
mentions a drive : false      locked now : true
files still stored : 3   (kept, because Victor never confirmed)
```

**Exit cannot lose data, and that is a property rather than a hope.** An item is
deleted only once Victor has acknowledged receiving it, so at every moment each
item is either safe at Victor or still here — never neither. That is also why
Exit asks for no confirmation: a button that cannot destroy anything does not
need a dialogue in front of it, and one press is what was asked for.

**Exit never waits on Victor.** The handoff is the only slow part — deleting a
few megabytes is instant, reaching another machine is not, and a network that
is going to hang will hang for as long as you let it. So the handoff gets a
deadline derived from the budget, and when it passes the sequence carries on
having deleted nothing.

**There is no transport yet**, and the report says so rather than implying
Victor declined. `@hx/link` is the protocol — envelopes, signatures, scopes,
replay memory — not the wire. Nothing has yet carried a signed envelope to
Victor and had it acknowledged, so Exit currently hands over nothing, clears
nothing, and states that plainly.

#### Four defects, all in the composition

Every part of Exit already existed. The composition is where all four problems
were, which is now the fourth time on this project that every function has been
correct and the arrangement of them wrong.

1. **`acknowledge` refuses anything not first marked sent** — a receipt for a
   message that never left is a bug or a forgery either way. The first version
   never marked anything sent, so every acknowledgement was refused and Exit
   would have cleared nothing for ever, looking exactly like "Victor is not
   connected". The fix was not to add a blanket `markSent`, which would have
   gutted the guard by taking the transport's word on both halves at once; the
   transport now reports what left and what was acknowledged as two separate
   facts, so the ledger can catch a receipt for something unsent.
2. **A failed delete threw out of the whole sequence**, costing the user the
   host cleanup, the flush, and being told whether the drive was safe to pull.
   The delete failing is a nuisance; not knowing whether to pull the drive is
   what corrupts a profile.
3. **`Journal.wipe()` is not what Exit calls**, though a comment said it was.
   Wiping wholesale mid-handoff would take the unacknowledged conversations
   with it — precisely the loss the ledger exists to prevent. Exit deletes one
   acknowledged item at a time; `wipe()` belongs to the "Forget all" button.
4. **The browser build would have told people to remove a drive.** The closing
   words are now a required parameter, and a first attempt that covered only
   the final line still left "cleared from the drive" three lines further up —
   caught by asking whether the browser's whole report mentioned a drive
   anywhere.

### 6.6o AXUM is purple

Asked for on a call, with no shade named. The choice is a deep aubergine
ground with a lavender accent — purple enough to read as purple at a glance,
not so saturated that it tires anyone out.

| | dark | light |
|---|---|---|
| ground | `#16111f` | `#faf8ff` |
| text | `#ece7f7` | `#231a33` |
| accent | `#b79cff` | `#6d3fd4` |

Every pair was measured with a script before being written down, then measured
again **in the browser on the computed styles**, because a token is not what
ends up on screen if a rule overrides it. Across 16 dark and 20 light text
elements the worst case is **6.69:1** and **6.02:1** against a 4.5:1
requirement.

Two things came out of doing it properly rather than by eye.

**One border token could not do both jobs.** A single `--edge` failed at
1.4:1. The answer was not to darken everything: WCAG asks 3:1 of a border that
is the thing identifying an interactive control, and asks nothing of a
decorative panel edge. So there are two tokens, and `--control-edge` clears
3:1 in both schemes.

**A light theme now exists.** `color-scheme: dark light` already claimed light
was supported and nothing supported it. The claim was made true rather than
withdrawn, since this build is meant to be opened on a phone in daylight.

There is also a visible focus ring now. The browser default is tuned for white
backgrounds and all but vanishes on deep purple, which would leave anyone
navigating by keyboard guessing where they were.

#### The fifth composition bug, caught by looking again

Giving panels a surface colour while assistant turns used the same one made
those turns **invisible** — the reply was there with no bubble around it.
Contrast measurement said nothing, because text on an identical background
reads perfectly well; what was lost was the grouping. The fix is not a third
fill level, which would be one more near-identical purple to keep in step: both
speakers share a background and the user's own words carry an accent rule down
the side, which also survives for anyone who cannot tell the fills apart.

Victor's own appearance is untouched — `git diff -- src/` is empty. AXUM's
stylesheet has always been its own file, which is why this was a one-file
change.

### 6.6p Notes

The one feature that is fully itself with nothing connected: a note needs no
model, no network and no Victor. Verified in a browser — write, list, edit,
reload, hand to Exit.

```
notes listed    : Roof before March. / Ferry leaves 06:40 from the north quay.
previews        : Ask about the winter timetable.
files           : 2 notes + index      prefixed ids : true
plaintext leak  : false
after an edit   : 2 notes, same ids: true
after reload    : both still there
```

**Notes are written in the format the other side already defines.** A note is
a `SharedNote` from `@hx/link` plus the two things only this side needs — when
it was made, and a title that is always present rather than optional. Not a
local shape with a converter: the link package says, correctly, that a format
described in two places disagrees with itself as soon as either side changes,
and a converter is exactly such a second description.

The proof of that is a test that runs real notes through the receiving side's
own `checkBatch` rather than through my reading of it.

#### The id problem, found before it could bite

The receiving side **refuses ids that look generated** — a bare UUID or a bare
timestamp — because a sender minting a fresh id each sync turns every sync
into a pile of duplicates, silently, for as long as it runs. Conversations use
bare `crypto.randomUUID()`, so a conversation offered as a note would be
refused outright.

Notes therefore carry an `axum-note-` prefix. It would be dishonest to stop
there: **the prefix does not make an id stable.** Minting it once, storing it,
and reusing it on every edit is what does — a property of the store, not of
the string — so there is a test for the property as well as for the shape.

The prefix does a second honest job: Exit routes each id back to the store it
came from, and the two id sets cannot overlap. A test asserts that rather than
assuming it.

#### Reuse rather than a second copy

Notes and conversations are the same machine: a sealed index, one sealed file
per record, and a write order chosen so an interruption leaves the recoverable
state. Rather than copy it, the mechanism moved into `RecordStore` and both
are thin bindings over it — the shape this project already uses for the event
bus, the settings manager and the register. **The Journal's 21 tests passed
unchanged afterwards, which is what makes the extraction safe to believe.**

#### Two labels that were half-true

A `shared` flag on each note actually meant "carries Victor's
share-with-AXUM tag" — which is Victor's *receiving* marker, so it identifies
notes that came **from** Victor, not ones AXUM is offering. Renamed `fromVictor`,
and the interface offers no checkbox for it.

And every row read its own title twice, because the preview started from the
beginning of the content. A preview exists to say what is inside beyond the
heading, so it now begins where the title stops — and a one-line note shows
none at all.

### 6.6q The transport, and the first thing that actually crossed

`@hx/link` had every part of a link except the wire. It could sign, verify,
remember nonces, check scopes and turn a verdict into an answer — but nothing
could carry an envelope from one machine to another, so nothing had ever
crossed. `@hx/wire` is that step, and with it **a note written in AXUM now
reaches Victor over a real socket and the local copy is deleted**, proven by a
test that stubs nothing.

```
note written    -> signed -> TCP -> verified -> stored at Victor
                                                     |
local copy deleted <-- acknowledged <----------------+
```

#### `ok: true` means stored, not received

The worst defect this repository could have: AXUM deletes an item only on an
acknowledgement, so an acknowledgement that raced the write would delete the
user's only copy of something Victor had not yet saved. The handler awaits the
store before composing its answer, and a store that throws produces a refusal.
A test holds the store open and asserts the request has not answered.

#### The answer is still not an oracle

Every refusal is one word and every protocol outcome is **200**, so the status
code cannot reinstate what the one-word answer was designed to withhold. A
test sends five different refusals and asserts the responses are
byte-identical, while the local log still tells all five apart.

#### What this found: there was no honest scope for conversations

Victor's standing grant was `notes.write` **and nothing else** — a deliberate,
tested decision. Exit also offers conversations, and `notes.write` would have
been the wrong name for them: a scope is what a person reads in a permission
list before agreeing, and carrying conversations under one that says "notes"
is a mislabelled permission, which is worse than a missing one.

So `memory.write` was added to the vocabulary **ungranted**, and the feature
shipped with conversations refused. Naming a scope makes it something that can
be asked for and refused; granting it was left as a separate decision for the
person who owns both sides, because making it here so a feature would work is
exactly the invisible widening those grants exist to prevent.

It was then granted, deliberately, by that person. **That order is the point
of having scopes at all**, and it is recorded in the code rather than only
here: the permission exists because someone chose it, not because a feature
needed it to work.

#### Both sides now, and what is still out of reach

```
BEFORE   1 note, 1 conversation on the AXUM side

WHAT CROSSED (over TCP, signed, verified)
  scope memory.write   when is the ferry
                         "when is the ferry"
                         "The ferry leaves at 06:40, sir."
  scope notes.write    Ferry leaves 06:40 from the north quay.

AFTER    0 notes, 0 conversations
         profile intact : true
         what is left   : conversations/index.json, notes/index.json,
                          profile/profile.json
```

The two scopes stay separate rather than collapsing into one, so either can be
withdrawn alone — a test revokes `memory.write` and checks that conversations
are kept while notes still clear.

And both granted scopes are **deposits**. Neither lets the portable side take
anything: `notes.read` and `memory.read` remain ungranted, a test walks every
scope in the vocabulary to keep it that way, and another checks that a
`memory.read` request over the real socket comes back refused. The portable
side's own grant is still empty, so nothing arrives at AXUM unasked either.

#### Still not connected to the user's Victor

The transport is real and tested between two real processes. It has **not**
been pointed at Vice's own Victor, which needs their machine, their link key
and a reachable address — so nothing here should be read as the two systems
being live with each other yet.

One limit worth recording for the browser build: its CSP `connect-src` lists
the origins it may reach, so a tailnet address has to be allowed there before
the browser can talk to Victor. The desktop build has no such restriction.

### 6.6r Choosing the 4B

**Qwen3.5 4B**, Apache-2.0, ~3.3 GB, 4.21B parameters, tools and vision,
256K context. Checked against the publisher's own pages on 2026-12-24, not
recalled.

It was chosen on the criteria the brief names rather than on size alone.
Licensing decides whether weights can be carried on a drive handed to someone
else, and Apache-2.0 says yes where several alternatives are unclear.
Tool-calling matters because routing simple commands to native tools is only
half the design — the other half needs a model that can ask for a tool, and
models this size differ enormously there. Qwen3.5 4B scores highest of its
class on the tool-calling leaderboards I could find.

#### It is a suggestion, not a default

Nothing in the engine is bound to it. The runtime takes whatever model it is
given, the interface lets a person pick any model they have, and deleting
`recommend.ts` would cost a suggestion and nothing else. That is the line the
brief draws, and a recommendation stays on the right side of it for exactly as
long as it can be ignored.

It replaced something worse: the "no models pulled" sentence had
`ollama pull llama3.2:3b` written into it, which was one model hard-coded in
prose and the same advice for a 4 GB netbook and a 64 GB desktop. The sentence
now names a model chosen against the machine's measured memory, and says less
rather than guessing when nothing fits.

#### A correction, and where it came from

An earlier answer in this project said a 4B model was comfortable on an 8 GB
laptop. **It is not.** That figure came from estimating resident memory from
the parameter count — 2.6 GB. The measured download is 3.3 GB, which is
4.1 GB resident, and an 8 GB machine keeps 4.5 GB back for the system. So it
does not fit, and closing things will not help.

Qwen3.5 4B wants **16 GB**. There is a test asserting it is not suggested on
8 GB, so the correction cannot quietly revert.

#### And a composition bug, the sixth

`largestComfortableModel` reports in buckets — 1, 2, 3, 4, 7, 8 — because it
exists to phrase "this machine suits about a 4B model". The shortlist records
what publishers state, and Qwen3.5 4B states 4.21B. The first version of
`recommendFor` compared the two, so `4.21 <= 4` was false and the only model
on the list was never suggested to the machines it was picked for.

Both functions were correct. Comparing their outputs was not. It now judges
candidates with `assessFit` against measured download sizes, which is the
same "measured beats estimated" rule `selectModel` already states — and which
is also what produced the correction above.

### 6.6s What the drive carries, and which rung each machine gets

One model is the wrong answer to "plug it into any computer". A 4B is
unusable on a thin laptop and a waste of a workstation, and which machine the
drive meets next is not knowable when it is packed. So it carries a ladder.

```
WHAT THE DRIVE CARRIES
  Qwen3.5 0.8B     1.3 GB
  Qwen3.5 4B       3.3 GB
  Qwen3.5 9B       6.6 GB
  windows / macos / linux   106 MB
  total           11.3 GB   — fits
  spare            6.7 GB   (of 20 GB, 2 GB held back)

WHICH RUNG EACH MACHINE GETS
  machine     free      as a guest              if it took the lot
   4 GB        2 GB   nothing fits            nothing fits
   8 GB        5 GB   Qwen3.5 0.8B comfortable  same
  16 GB        4 GB   Qwen3.5 0.8B comfortable  same
  16 GB       11 GB   Qwen3.5 4B   comfortable  Qwen3.5 9B tight
  32 GB       22 GB   Qwen3.5 9B   comfortable  same
```

One family, so one licence, one prompt format, and a person moving between
rungs meets the same model differing in size rather than two models differing
in kind. The gaps are deliberate: rungs a gigabyte apart would spend drive
space on a distinction nobody can feel.

Chosen from **measured free memory at the moment of plugging in** — never
from a model name or a brand. Two machines with the same badge get different
rungs, and a busy 16 GB machine steps down to the rung a quiet 8 GB one gets.

#### A drive is a guest

`selectModel` took the largest model that would run, including a `tight` one,
and that was a deliberate decision with a stated reason: the drive carries
the larger model in order to use it. But `tight` means, in the fit
assessment's own words, that little else will run comfortably beside it —
a fair trade on your own desk and bad manners on someone else's, where the
owner is still working.

Both readings are right; which one applies depends on whose computer it is,
which the function cannot see. So it is now an argument. The default is
unchanged, and the drive passes `leave-room`. It differs on exactly one of
the six machines above, and when nothing is comfortable it still takes the
tight fit rather than refusing to speak.

#### Two things the types caught

Every build's `caveat` was null. The field exists because all three platforms
treat an unsigned binary on removable media as suspicious — Windows warns
about the publisher, macOS refuses outright with a message that explains
nothing, and a Windows-formatted drive carries no executable bit for Linux.
A person who has not been warned concludes the drive is broken. All three now
say so.

And `assessBudget` was handed a `reserveBytes` field it does not have. The
tests passed, because an extra property is ignored at runtime — **the 2 GB
was never held back**. A reserve that exists only in a comment is not a
reserve. The budget is now a typed value with the reserve subtracted from the
total, and a test asserts exactly that.

#### The config file is generated

`config/drive.json` is produced from the manifest rather than hand-kept: two
copies of a catalogue agree the day they are written and drift every day
after. `readCatalogue` validates it coming back, because a file on removable
media has been through a filesystem that may not have flushed and a copy that
may not have finished — a model entry claiming zero bytes is a copy that
stopped, and believing it means trying to load a model that is not there.

### 6.6t Putting the models on an actual drive

```
npm run pack:drive -- --to /Volumes/AXUM --label AXUM
```

Run end to end against a local host: three models fetched, verified, the
config written with **measured** sizes, and a second run skipping all three.

The manifest's sizes are planning figures and already known to be
approximate — one listing gives the 9B at 6.6 GB where the file is 5.68 GB.
So the config written to the drive records what actually arrived, byte for
byte, and the manifest's numbers never reach a stick. Models the run did not
cover are left out of the catalogue entirely, rather than having the drive
advertise what it lacks.

#### The magic bytes are not enough

An HTML error page saved as `.gguf` is a valid file that is not a model, so
every download is checked for the GGUF magic. **That check alone was the
first version, and the test caught it:** a truncated download keeps its first
four bytes, so a connection dropping at 2 GB produced a file that passed and
was renamed into place as finished. The drive would have carried a third of a
model and called it whole.

The length is now checked against what the host said it was sending. The two
checks catch different lies — the magic catches a file that was never a
model, the length catches a model that never finished arriving.

#### It can be run again

11 GB over a home connection will be interrupted. A short file stays a
`.part` so the next run continues it with a range request; a finished file is
renamed into place only once complete, so an interrupted run never leaves
something at the real path that later looks done. Both have tests, and the
resume test drops a real socket mid-transfer rather than serving a short
file — an earlier version did the latter, which is a host serving a small
file rather than a transfer that failed, and the script was right to accept
it.

Re-running also keeps the drive's label. Having to repeat `--label` to avoid
erasing it would be a trap on a command whose whole purpose is being run
twice, and the first version had exactly that trap.

#### All three paths verified, and every size was wrong

The two inferred filenames were checked against the publisher's own API. Both
exist, both are exactly as inferred, and all three are Apache-2.0. The
`resolve` endpoint also reports each file's size and SHA-256, which turned
out to matter more than the names:

| rung | listing said | actually |
|---|---|---|
| 0.8B | 1.30 GB | **0.50 GB** |
| 4B   | 3.30 GB | **2.55 GB** |
| 9B   | 6.60 GB | **5.29 GB** |
| total | 11.20 GB | **8.34 GB** |

Every third-party figure was too high, none of them wildly — which is what
made them worth checking rather than trusting. The manifest now carries the
measured bytes and the ladder shifted accordingly: a quiet 8 GB laptop gets
the 4B rather than the 0.8B, and the drive has 9.56 GB spare instead of 6.7.

**And it reverses an earlier correction of mine.** I had said a 4B needs
16 GB, correcting an estimate-from-parameters of 2.6 GB with a listing's
3.3 GB. The publisher's own file is 2.55 GB. The first estimate was close and
the correction was wrong. The lesson is not "trust estimates" — it is that a
number copied from somewhere is not a measurement however precise it looks.

The script now verifies each file's **SHA-256**, published by the host. The
magic bytes catch a file that was never a model and the length catches one
that stopped arriving; a hash catches both, plus a file that changed under us
and a byte that flipped on the way. It is checked on every run, so a file
that rotted on the drive is re-fetched rather than trusted.

One thing to know before packing behind a firewall: the metadata comes from
the publisher's domain and the file itself redirects to a separate CDN host.
Allowing only the first fails at the redirect with a 403, which reads as a
broken script rather than a blocked host.

### 6.6u Pairing, and the first handover from the interface

Everything was built and nothing could use it: there was no way to tell AXUM
where Victor is, and no shared key. Now there is, and a note written in the
browser reaches Victor and is cleared.

```
1. paired          : Paired · 6C-XJH
2. reachability    : Victor answered.
3. exit report     : 1 item handed to Victor and cleared.
                     Signed out, and AXUM is locked.

what reached Victor : { scope: notes.write,
                       content: "Ferry leaves 06:40 from the north quay." }
```

The key cannot be established for them — a key that arrived over the network
is a key the network could have supplied — so a person carries it across.
That makes the human factors the security factors, and both failure modes
are quiet ones:

- **A mistyped code** would become a key that fails every transfer with the
  same one word a forgery gets, so a typo and an attack look identical. The
  code carries a checksum and is refused before it is stored. Verified in a
  browser: one changed character is rejected and the stored key is untouched.
- **Two different keys** each pass their own checksum, so nothing notices
  until a transfer fails. Both sides show a six-character **fingerprint** of
  what they hold. It is a hash, not a prefix: showing part of the key to
  confirm the key is a trade nobody needs.

#### The profile could not be written

Pairing needed somewhere to put a key and found that the profile could only
be created and read. That was a gap, not a simplification — preferences, the
persona and both keys could never have changed. `saveProfile` re-seals with
the **same** salt and iteration count, because those are inputs to the key
and new ones would produce a file that never opens again, silently, at the
next launch.

The key goes back as an array of numbers: a `Uint8Array` serialises to an
object with numeric keys and reads back empty, which would look like a
pairing that did not take.

#### CORS, and why it costs nothing here

The first live attempt failed with "nothing answered" while the listener was
demonstrably up. The page is served from one address and the link listens on
another, so the request is cross-origin — the browser sends a preflight
`OPTIONS` first, the handler answered 405, and a correctly signed envelope
never left the page.

Both listeners now answer the preflight and allow any origin. **This does not
weaken the authentication**: CORS governs whether a browser delivers a
response to the script that asked, and has never been what stops a request
being made. Every envelope still carries a MAC a forger cannot produce, and
there is no cookie or session here to be ridden. Who may *connect* is a
separate question, answered a layer below by the listener's address check.

#### What a browser honestly cannot do

The page's security policy lists the origins it may reach, and it now lists
loopback — so Victor on the same machine works and Victor across a private
network does not. That is said on screen rather than left to be discovered as
a connection that silently never works. Widening it further would spend the
protection it exists for; the desktop build has no such limit.

### 6.6v Victor's side of the pairing

> Written before the panel was mounted anywhere, so for one commit nobody could
> open it. Section 6.6w is where it, and the listener, became real.

Both machines have a pairing screen. Deliberately **not the same code**:
the primitives are shared because both sides must compute identical values,
and the words are not, because they belong to whichever assistant is
speaking. A panel that read the same on both would be one of them borrowing
the other's voice.

`newLinkKey`, `encodeKey`, `decodeKey` and `fingerprint` moved into
`@hx/link`, which is where they belong — a fingerprint computed differently
on each machine would disagree for two *identical* keys, which is precisely
the alarm it exists to raise. There is a test asserting both sides derive the
same six characters, and another that the stored key actually verifies an
envelope the other side signed.

#### The guard caught the move

Putting the primitives in a shared package made its sentences shared too, and
one of them named Victor: *"Give the address Victor is listening on."* The
source-hygiene scan refused it, correctly. The peer's name is now a required
argument — each side calls the other something different, and there is no
neutral default that reads well, because "the other side" is what you write
when you have not decided who is reading.

The domain labels in the hashes were renamed for the same reason. They named
one side and both sides compute them.

#### Where Victor keeps the key, and where it should

`src/settings/schema.ts` says in capitals that secrets are never added to it.
`relaySecret` is there under a reasoned exception, and a second exception is
how a rule stops being one — so the link key goes in its own namespace in the
same store. The practical trust boundary is identical, a file on this disk
readable by this user's account; what differs is that nothing here appears in
the settings screen, the settings export, or anything iterating the schema
expecting preferences. A test keeps it out of that namespace.

Stated plainly rather than left as an aspiration: **this is a file on disk,
not a keychain entry.** `docs/SECURITY.md` says keys belong in OS credential
storage and that remains right; reaching the keychain means a command in the
Rust shell, so the better home is a change of implementation rather than of
design.

#### What the panel will not claim

Holding a key means the two sides can prove who each other is. It does not
mean anything is listening, and the panel says so — the listener is a
separate switch, and on Victor's side it is still the Rust binding that has
not been wired.

### 6.6w Both directions, between two running applications

Run with the Victor desktop build and AXUM in Chromium, through their own
screens, on one Linux machine:

```
pair, listen on 8766      both show the same six characters
AXUM exits                a note and a conversation reach Victor, AXUM clears
Victor lends the note      "Lend to AXUM", beside one memory
AXUM collects             1 note; a second collect finds nothing
edited in AXUM, exits     the same memory in Victor is updated, not duplicated
Victor restarts            note and conversation are both still there
```

**How something comes back.** A page cannot be connected to, so AXUM asks and
Victor answers. The answer is a signed envelope bound to the question by id.
`notes.read` is still in no standing grant: it exists only while somebody has
pressed "Lend to AXUM", covers that one memory, lapses after five minutes and
is spent when used. If the answer is lost, the memory is lent again.

**Two ways Victor could have lost data, both fixed.** AXUM deletes on "yes", so
"yes" has to be true:

- A conversation was accepted into memory even with "Keep conversation
  history" off, which is the default. It would have gone at the next restart.
  It is now written to disk before it is accepted, or declined.
- An item was recognised by id alone, so an edited note sent again after a lost
  answer was called a repeat and the edit was dropped. The index now holds a
  digest. If both sides changed a note, both versions are kept.

**The desktop shell had never known it was one.** `withGlobalTauri` was off and
no capability allowed event listening, so inside its own window Victor ran as a
web page: no phone listener, no Google account, no real disk figures. Turning
those on made Victor fail to start, because that path needed an installation
folder that nothing supplied. `install_root` supplies it. The capability grants
hearing events and nothing else.

Not yet tried: Windows, a real private network, or two separate machines. The
phone listener and the Google connection are now reachable, and neither has
been exercised.

### Still to come in AXUM core

The settings schema, the event catalogue, and the interface itself.


## 6.6i Embedded Tailscale, built — and three corrections to the plan

Approved and built. It compiles, it is tested against a fake helper, and
**no connection has ever been made with it.** There is no account and no key in
this container, so the brief's rule stands as written: implemented, not tested
against a real network, and not to be described otherwise.

### The relayed Windows finding checks out

Verified before building on it, since it decides the whole architecture.
`libtailscale`'s C API hands connections over as file descriptors passed with
`SCM_RIGHTS` on a Unix socket, and Windows has neither `socketpair(2)` nor
ancillary data on its `AF_UNIX` implementation
([tailscale/tailscale#7649](https://github.com/tailscale/tailscale/issues/7649)).
Structural, not an unfinished port. A bundled pure-Go `tsnet` helper is the
version that works on all three desktop systems.

### Correction 1: revoking the key is the remedy; removing the device is not

The plan said to remove the device in Tailscale, and the key then stops working.
**Both halves are the wrong way round**, and the difference is the difference
between a revoked key and a usable one. Tailscale's
[auth keys documentation](https://tailscale.com/docs/features/access-control/auth-keys)
is explicit that revoking a key blocks only future use and leaves existing nodes
alone — and deleting a node does nothing to the key that enrolled it. Whoever
has the drive can enrol again.

The key is what sits on the drive, so revoking it is the mechanism. The step
named as the remedy does nothing; the one that does the work was described as a
side effect. It now lives in `LOST_DRIVE_REMEDY` rather than a comment, so it
reaches a screen.

### Correction 2: ephemeral nodes and drive-stored state are incompatible

tsnet **ignores the auth key whenever it finds existing state**
([tsnet docs](https://pkg.go.dev/tailscale.com/tsnet)). Keeping state on the
drive would mean the same node re-enrolling every session and sitting in the
device list between sessions — the opposite of what was asked for.

So the helper writes state to a fresh temporary directory per run. Which makes
it host residue, and that is the composition point worth having: the helper
emits the path as its **first line, before trying the network**, so the caller
records it in `@hx/portable`'s residue ledger and can clean up even when the
helper is killed rather than exiting.

### Correction 3: about 20 MB per target, not 33

Measured by building, not estimated: `windows/amd64` 21.9 MB, `windows/arm64`
20.0 MB, `darwin/arm64` 20.0 MB, `darwin/amd64` 21.5 MB, `linux/amd64` 21.7 MB.
About 105 MB for all five, roughly half a percent of the 20 GB budget.

**`windows/arm64` builds without complaint** — the Windows-on-ARM gap recorded
earlier is in the Tauri desktop build, not the network helper.

### The distinction the package exists for

Being on a network is not being able to reach the other side. A node can be
fully up while Victor's machine is asleep. "My node is up" is establishable
locally; "Victor answered" is establishable only by Victor. There are two states
and no boolean that merges them, `notePeer` refuses a verdict while the node is
down, and a clean stop clears `answered`, because a stale "answered" outliving
its connection is the same lie arriving later. `unknown` is not a synonym for
unreachable.

### The key never enters argv

On a borrowed computer the process list is readable by every other user on the
machine, so a key in `argv` is a key handed to anyone with a terminal — and a
key on a drive that gets plugged into other people's machines is exactly the key
that must not be. It travels on stdin, once. A local port would be worse again.
A test asserts the key never reaches `spawn`.

### Two secrets, kept apart

The plan says the network key lives in the encrypted profile and survives Exit.
Both are now true — `tailnet-key` joined `PROFILE_KEEPS` alongside `link-key`,
and the profile carries them as two fields.

**Two fields, not one credential.** The link key authenticates *messages*
between the assistants; the network key authenticates *joining a network*. They
answer different questions and are revoked in different places, and merging them
would make the lost-drive story wrong in both directions: revoking the network
key would silently invalidate the link, and rotating the link key would silently
drop the drive off the network. A drive whose network key has been revoked can
still prove which assistant it is.

### What is still needed, and is not mine to do

A Tailscale account, an ephemeral auth key, and a first real connection between
two machines. None of it can be done from this container, and the key must be
generated by the user rather than requested by AXUM.


## 7. Limitations and unresolved choices

**Settled since this document was written:**

0. ~~Three pre-existing typecheck errors on `main`~~ — fixed (§1).
   `npm run verify` now exits 0: typecheck clean, 1221 tests passing, build
   green. Phase 2's proof is available.

**Blocking a claim, not the work:**

1. The HAVOC/Victor identity question (**DECISION 1**). Everything in §6 is
   name-independent; only the rename is blocked.
2. Fork / mode / workspace (**DECISION 2**). Changes where files go, not what
   they contain.

**Technical limits that will not move:**

3. No USB drive is attached to the development machine, and `G:` is a FAT32
   Google Drive mount, not removable media. Drive-letter-change behaviour,
   flash write endurance, model load time from flash and Safe Eject are
   **unit-testable against a simulated root and not verifiable end-to-end**
   until real hardware exists. This is an outstanding item, not an assumed pass.
4. The Tauri toolchain (Rust, MSVC Build Tools, Windows SDK — 7–10 GB) is not
   installed on the development machine, which is why `docs/ARCHITECTURE.md`
   records phase 5b as blocked. Anything needing the native host — real
   filesystem, process spawn, a held API key, the link listener — is
   browser-untestable and must be written behind `PlatformAdapter` with an
   honest `unavailableReason`.
5. iOS cannot run a desktop binary, cannot be replaced by a USB device, and
   restricts PWA background execution. AXUM on iPhone is a web client.
6. 7.8 GB of RAM, no dedicated VRAM. Local inference is a 3–4B q4 ceiling on
   this machine; a different device may do better and AXUM must ask rather than
   assume.

**Unresolved, and needing the owner's decision when each phase is reached:**

7. Domain, hosting provider, database and inference billing (§6.4). All cost
   money. None is assumed.
8. Whether cloud copies are acceptable at all, which decides whether
   connected mode ships.
9. Production local model (§6.6) — measurement, not preference.
10. Authentication on the drive: passphrase only, or passphrase plus a hardware
    factor.
11. Retention: how long the cloud keeps a synchronised record after deletion.
12. Whether AXUM gets a voice *clone* or a selected system voice. A cloned
    voice of a real person is a consent question before it is a technical one.

## 8. Phase plan

Mapped to the brief's phases. Each row names what proves it, because a phase
without a check is a claim.

| Phase | Scope | Proof |
|---|---|---|
| 1 | This document | Inspection recorded; 1221 tests green, `npm run verify` exits 0 |
| 2a | `packages/link` — the protocol, pure | **Done**: 67 tests — MAC verify, per-field tamper, replay, clock skew in both directions, unknown version, scope refusal, malformed input, oracle-free refusals |
| 2b | Workspace extraction | **Complete**: `core`, `storage`, `platform`, `settings`, `guardrails`. `npm run verify` exits 0, 1262 tests |
| 2c | AXUM core: kernel wiring, settings namespace, persona, tool registry | AXUM boots, says who it is, refuses what it cannot do |
| 3 | Portable profile: paths, encryption, notes, conversations | Wrong passphrase refuses; drive-letter change invisible; namespace isolation test |
| 4 | Web client and backend skeleton | Sign-in, a conversation, responsive on a real iPhone |
| 5 | AI engine: local model measured, cloud adapter | Measured tokens/second per candidate on real hardware, from flash |
| 6 | The link, end to end | A scoped task crosses it and a result comes back; an unscoped one is refused and logged |
| 7 | Selective sync, conflict handling | Two devices, divergent edits, conflict surfaced not silently lost |
| 8 | Security and portability testing | USB removal mid-write, offline behaviour, session lock, retention |
| 9 | Packaging and deployment | Portable distribution, documented platform limits |

No phase begins while the previous one is broken — the rule already in
`docs/ARCHITECTURE.md`.

## 9. Recommended first step

**Build `packages/link`: the AXUM↔Victor protocol as a pure, transport-free,
fully tested module. Nothing else.**

Why this one:

- It is **name-independent and shape-independent**. It is correct under all
  three readings of the HAVOC question and all three answers to the workspace
  question, so it does not wait on either decision.
- It is the **contract both sides must agree on**, and it is the piece that is
  dangerous to retrofit. Scope checking bolted on after a transport exists is
  how an endpoint ends up with one path that enforces it and one that does not —
  the exact failure `relay/command.ts` and `listen.rs` were written to avoid.
- It is **pure functions over data**: canonical encoding, HMAC sign and verify,
  replay window, scope grant and refusal. No network, no filesystem, no
  platform. Which means it is **fully testable in the browser host, today**,
  with no Rust toolchain and no USB drive — the two things blocking almost
  everything else.
- It **touches no existing Victor code**, so the 1221-test baseline cannot move.

Deliverable: a new module with its types, its canonical encoder, sign/verify, a
replay guard, the scope enumeration and its checker, and tests covering a good
envelope, a tampered field, a replayed nonce, a stale timestamp, a future
timestamp, an unknown version, a wrong key, and every scope refusal. Plus a
`guardrails/rules.ts` entry for the link marked `promise`, because at that point
nothing enforces it anywhere but in the tests.

Then, and only then, the extraction and the AXUM shell.

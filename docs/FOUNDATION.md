# Victor's foundation

What holds Victor's data, what locks it, and what it remembers. Written
against the code as it is, not as it is meant to become; where something is
absent this says so rather than describing an intention.

## Shape of the thing

Victor is a **single-user desktop application**. There is no server, no
accounts, no sessions in the web sense, no cookies and no HTTP endpoints of its
own. This matters more than it sounds, because it decides which security
measures are real here and which would be theatre:

| Asked for | Status in Victor |
|---|---|
| Password hashing | **Real.** PBKDF2-SHA256, 600k iterations, per-passcode salt |
| Rate limiting on login | **Real.** Escalating, persisted penalty on wrong passcodes |
| Session expiry | **Real.** An unlock lasts four hours and is held in memory only |
| Secrets outside source | **Real.** Keys live in the Rust shell; the page never holds one |
| Secure cookies, HTTPS | **Not applicable.** No cookies and no transport; nothing is served |
| CSRF protection | **Not applicable.** No endpoints to forge a request against |
| Session fixation | **Not applicable.** No session identifier is issued or accepted |
| Account registration | **Not applicable.** One machine, one user, no account to register |

The one place Victor *does* accept input over a network is the phone relay. It
is authenticated: a shared key compared in constant time, restricted to
configured address ranges, and it treats a valid key as making a request
*authentic* rather than *authorised* — anything that sends, spends or deletes
still needs confirming. See `src-tauri/src/listen.rs`.

## The passcode

`src/security/passcode.ts`. Set it inside Victor; Victor stores a hash.

- **PBKDF2-SHA256, 600,000 iterations**, which is OWASP's recommendation for
  this algorithm. A 16-byte salt is generated per passcode, so two identical
  passcodes do not share a hash.
- Derived bits are compared in **constant time**, so a wrong passcode does not
  leak how much of it was right.
- The password is **never stored, logged, returned, or put in an error**. A
  test serialises the whole stored record and asserts the password does not
  appear in any field.
- **Guessing is slowed**: three free attempts, then 5s, 15s, 60s, 300s, capped.
  The penalty is *persisted*, because an in-memory counter hands a fresh
  allowance to anyone who closes Victor mid-guess.
- Being **unlocked is not persisted**, deliberately. A stored "unlocked" flag
  would survive a restart and the lock would stop being one.
- Changing or removing it requires the current passcode. `set` refuses to
  replace an existing one, because anything able to call it could otherwise
  take the lock over.
- The record lives in the `security` namespace, which **backups cannot carry**.
  `archive.ts` works from an allow-list, so exclusion is by construction.

### What it protects, and what it does not

It locks the interface. **It does not encrypt the database.** Someone with your
Windows account and a text editor can read Victor's data on disk whatever the
passcode says, and can delete the passcode record to clear the lock.

That is a real limit, not a bug, and the fix is encryption rather than a
stronger hash. The stored record carries its own algorithm and parameters
precisely so a key can later be derived from the same material without
guessing at what produced the hash. Until then, the honest description is: a
lock for a machine other people can sit down at, not protection against
someone who has your account.

### Why PBKDF2 and not Argon2id

Argon2id is the better algorithm. Reaching it from here means either a Rust
crate — which cannot be compiled or tested in the environment this was built in
— or a WebAssembly dependency, against a requirement for no unnecessary
dependencies. PBKDF2-SHA256 at 600k is standards-backed, already present in
WebCrypto, and verifiable. Moving to Argon2id later is a re-hash on next
unlock, not a migration.

## Storage

One store behind one interface: `KeyValueStore` (`src/storage/`). The browser
host backs it with IndexedDB; `MemoryKeyValueStore` backs tests and advertises
`durable = false` so nothing mistakes it for persistence.

- **Database name:** `victor`. Records live in a single object store, keyed by
  the compound array key `[namespace, key]`. Array keys are native to IndexedDB
  and need no separator escaping, so a key containing spaces, slashes or colons
  cannot collide with a namespace boundary. Listing one namespace is a bounded
  range query rather than a full-store walk.
- **Namespaces** keep subsystems apart: a project record cannot collide with a
  setting, and clearing memory cannot clear preferences. Current namespaces:
  `settings`, `memory`, `notepad`, `conversations`, `projects`,
  `project-assets`, `asset-blobs`, `knowledge`, `permissions`, `time`, `vault`,
  `security`.

### Migrations

Victor was renamed twice (Helix → Havoc → Victor). Renaming a storage key does
not move what it points at — it points somewhere empty — so for a while each
name carried a chain of previous ones and read whichever was actually there.

**Those readers have been removed.** The migration ran: the profile has been
opened under the Victor name, the database was copied across, and the chains
were doing nothing but keeping two dead names in the source. Only the current
name is read now:

| Thing | Name |
|---|---|
| Database | `victor` |
| Backup marker | `victor.backup` |
| Attachment tag in a backup | `__victorBinary` |
| Drive folder | `Victor` |
| Drive data file | `data.victor.json` |
| App data directory | `com.victor.assistant` |
| Assistant message role | `victor` |

**No old copy was ever deleted**, which is what makes this reversible: the
`helix` and `havoc` databases, the old app-data directory and any old folder on
a USB stick are all still where they were. Reverting the commit that stripped
the readers brings them back into use.

Three things are worth knowing about what the strip costs:

- **A backup file written before the rename is now refused.** No launch
  migrated it — it is a file on a disk — so `parseArchive` rejects its
  `helix.backup` or `havoc.backup` marker. The refusal is clear rather than
  partial, and the file is not damaged: the marker is one string near the top
  of the JSON, so changing it to `victor.backup` by hand makes the file
  readable again.
- **A USB stick written before the rename reads as empty.** Same reason.
  `layout` points at the `Victor` folder and a fresh copy is written beside the
  old one, which is left untouched.
- **A conversation that was never reopened still has old roles in storage, and
  that is fine.** The role was rewritten lazily, on read, so old transcripts
  on disk still say `havoc` or `helix`. Nothing normalises them now. Instead
  the history sent to the model is built by *excluding* system notes rather
  than by naming the roles to keep, so any role but `user` and `system` is sent
  as the assistant. An unfamiliar role is therefore shown and sent as Victor
  rather than dropped — which is what the previous, exclusive filter did, and
  it silently deleted Victor's half of every un-reopened conversation.
  `VictorOrchestrator.messages.test.ts` pins this.

### Backup and recovery

`src/backup/`. `build('full' | 'records-only')` produces an archive; `restore`
reads one. An archive names its format and version, refuses a version newer
than the code understands rather than half-understanding it, and refuses a
namespace Victor does not own. Attachments travel base64-encoded under the
`__victorBinary` tag. The `security` namespace is not archivable.

## Memory

`src/memory/`. Seven things the brief asks for, against what exists:

| Capability | Where |
|---|---|
| Save, retrieve, search, update, delete | `MemoryManager` |
| Categories | `fact`, `preference`, `person`, `project`, `instruction`, `other` |
| Provenance | `source: 'user-explicit' \| 'imported'` — nothing is stored as inferred |
| Marked facts | `truth.ts`, a tag rather than a parallel store |
| Duplicate detection | `duplicates.ts` |
| Relevance during conversation | `MemoryManager.search` + the orchestrator |
| Project context | `projectId` on a record |

**Memory is not a transcript.** Nothing is stored unless the user asks for it;
`source` has no `inferred` value and `confidence` is 1 for everything, because
only user-stated memories exist. Content that looks like a credential is
refused before any write, and the rejected content is never logged.

**Duplicates are reported, never acted on.** `save` returns what the new memory
resembles and the caller decides — a second copy leaves Victor with two answers
to one question, and quietly merging loses something the user chose to keep.
Matching is lexical and says which test matched (`identical`, `contains`,
`overlap`); there is no embedding provider, and `kind` exists so nothing here
claims to understand meaning. A paraphrase with no shared words is missed.

## Conversations

`src/conversations/ConversationStore.ts`. Create, append, list, get, rename,
search, delete, clear. Persistence follows the `saveConversationHistory`
setting, and `persisting` is readable so nothing claims a conversation was
saved when it was not.

`search` returns **summaries and a snippet**, not conversations. The point is
finding the one you mean without loading them all into context, and returning
whole conversations would defeat it. A title match ranks above a message match;
the snippet shows the matched words so the user can see why something matched.

## Recall: what was said before

`src/conversations/Recall.ts`. Before Victor answers, the question is matched
against every message in every saved conversation, and up to three relevant
passages are put in front of the model as **quotations with their date and
conversation attached**.

Without this the model saw the last six to twelve turns of the conversation in
front of it and nothing else — so Victor genuinely could not remember
something said last week, not because the messages were gone but because
nothing looked at them.

**A cache, not a search per turn.** `ConversationStore.search` reads the whole
archive out of IndexedDB each call, which is fine for a search box and wrong
before every reply. The text is indexed once, held in memory, and dropped
whenever a conversation changes.

**Quotations, never summaries.** A summary is a text nobody wrote, it drifts
from what was actually said, and a model reading one cannot tell which parts
are quotation. Everything recalled is verbatim, truncated only when very long,
and labelled as being from an earlier conversation so the model does not
present it as part of this one.

**What it matches, and what it misses.** Significant-word coverage: a passage
must cover at least half the question's substance. An absolute floor of two
shared words was the first attempt and rejected "what was the problem with the
supplier" against the line that answered it, because they share only
`supplier`. Questions with one significant word recall nothing — "the
supplier" would match everything that ever mentioned one. A paraphrase with no
shared words is missed, which is the honest limit of lexical matching and the
reason recalled text is shown as quotation rather than asserted as fact.

At most one passage per conversation, because three lines from one chat crowd
out three different chats and the one being reached for is usually elsewhere.

## Knowledge

`src/knowledge/` plus `src/vault/` and `src-tauri/src/vault.rs`. Text is
extracted once and stored in the `knowledge` namespace so files stay searchable
without re-indexing — the extracted text is the index, so there is no second
copy of the corpus. PDFs go through `pdf.ts`. The Rust vault walker is
**read-only** and confined to configured roots, refusing anything outside them
and anything that is not a text or note extension.

Semantic search is **not implemented**. The design leaves room for it — content
is already extracted, chunked per document and addressable — but no embedding
provider exists and none is pretended at.

## The model

Mistral is the primary provider and is **unchanged by this phase**. Routing
lives in `src/ai/AIRouter.ts`: it picks by capability, prefers local when asked
to, and reports every fallback rather than quietly substituting.

**The model ids are now pinned, and the main brain has changed.** See
"THE BRAIN IS FLASH NOW" at the end of this document. In short: the seeds are
`mistral-5-flash`, `mistral-5-nano` and `mistral-large-4-0`, read off Mistral's
own model pages rather than guessed, and the live `/v1/models` list still
replaces them on startup once a key is set.

## The interface

The palette is five values defined once in `src/ui/styles/victor.css`, and the
tokens are **named by role rather than by hue** — `--victor-accent`, not
`--victor-gold`. That matters because the accent has now changed twice (red →
gold → crimson), and renaming several hundred usages each time is work with
nothing to show for it. The hue is one line.

| Role | Value |
|---|---|
| Background | `#000000` |
| Surface / charcoal | `#1a1a1a` |
| Text | `#ffffff` |
| Secondary text | `#b8b8b8` |
| Accent | `#c8102e` rich crimson |
| Secondary accent | `#6b0a1c` dark red |

The accent lives in **light, not fill**: glows under panels, a line around what
has focus, the sphere's own illumination. Nothing is filled with it, because it
is the colour of the thing meant to hold the eye.

**Liquid glass** is three things together, all needed: a translucent fill with a
backdrop blur so what is behind reads as light rather than detail; a hairline
sheen on one edge only, because light catches an edge and an even border all
the way round is what makes a translucent rectangle look like a flat box; and a
shadow with crimson in it so panels sit in the same light as the core. Where
`backdrop-filter` is unsupported the fallback is a more opaque fill — losing
the depth and keeping the readability, which is the right way round.

Three rules govern where it is applied, each learned by getting it wrong.

**One light, not one per panel.** `useAmbientLight` writes the pointer's
position into `--vg-px` / `--vg-py` as a share of the *viewport*, and every
glass surface draws its sheen from those with `background-attachment: fixed`.
The gradient is therefore anchored to the screen, so a pointer crossing the
window lights each surface in turn, as one lamp in one room. This replaced a
per-element hook that measured the pointer against each element's own box —
which nothing ever imported, so no highlight was drawn at all, and which would
have given every panel its own private sun had anything used it.

**Blur is spent, not sprinkled.** `backdrop-filter` blurs what is behind, so it
earns its cost only where the interface actually passes behind a surface: the
navigation, the object menu, the floating panels, the top bar, the composer.
Panels and buttons — `.hx-panel` and `.hx-btn` alone appear 67 and 68 times —
get translucency, a lit rim, a bevel and the shared sheen instead. A backdrop
pass each would be dozens of compositor layers to blur a background that
barely varies behind any one of them.

**The shell's backdrop exists so there is something to refract.** Blurring
black returns black. `.hx-app` carries three wide, weak pools of colour — a
crimson one under the sphere, a colder one low on the left — which are there
to be seen *through* glass rather than in their own right.

Two traps in this stylesheet, both of which have already cost a round:

- `.vg` sets `position: relative`, which it needs for its highlight layer.
  `glass.css` loads last, so adding `.vg` to an element that was already
  `position: absolute` silently drops it into normal flow. The object menu was
  given `vg vg--3` and stretched across the whole stage. **A positioned
  surface takes the glass properties directly**, as `.hx-objmenu` does.
- **There are two class families.** The rename left `hx-` and `victor-` side by
  side — the settings screens are built from `victor-panel`, the rest of the
  application from `hx-panel`. Styling one and not the other produces exactly
  the inconsistency the glass pass exists to remove. Grep the markup; do not
  guess a class name.

**The sphere moves with measurements, never with an oscillator.** While
listening, the microphone level. While speaking, the loudness of the audio
actually playing — ElevenLabs reports no word boundaries, so its element is
routed through an `AnalyserNode` and the core follows the waveform. Failing
that, word onsets, which is what the browser synthesiser gives. With neither,
the core stays still while Victor talks: that is the honest failure, and an
oscillator would look identical and mean nothing.

**The sphere** runs a three-stop ramp from a hot near-white centre through the
accent to a dark red rim, so it reads as black and dark red with light inside
rather than as a glowing ball. The middle stop *is* `--victor-accent`, so the
interface and the core are lit by one colour; the stops are numbers in
`Core.tsx` rather than read from CSS because that loop runs per particle per
frame. Seven states drive density, speed, depth and heat independently —
`MOTION` in `Core.tsx`. There are no rings, no status ring, and no text beneath
it; the only text on that line is a real failure notice.

## ElevenLabs: one key, one voice

There were three keys, tried in turn as each ran out of credit, with a voice
for each. Vice asked for the spares to go, and the rotation went with them.
The key is `ELEVENLABS_API_KEY`. The voice id is the `elevenLabsVoice1`
setting, which keeps its old name so an id already entered survives. Both are
edited in Settings, Keys, and nowhere else.

**The voice id is used exactly as entered.** It is not looked up in the
account's list first. ElevenLabs keys are restricted by default and reading
voices is a separate permission from speaking, so checking the list meant a key
that could speak produced silence.

**The speech rate is a percentage.** An audio element wants a multiplier. For
as long as ElevenLabs existed here, the default of 100 was passed straight
through, the browser refused a hundred times normal speed, and every reply was
fetched and discarded unheard. The test's stand-in audio accepted any number;
it now refuses what a browser refuses.

**The shell rejects with a plain `{ message }`, not an Error.** Read it with
`messageFrom`. Two providers and the voice manager have each got this wrong
once.

**Only a call is spoken.** Typed messages are answered in text. "Test voice" in
Settings, Keys, speaks one sentence through the same path and shows
ElevenLabs' own words if it is refused.

**Unverified.** The live ElevenLabs API is unreachable from the authoring
environment. Playback was checked in Chromium with real audio from a stand-in
shell.

## Acting on this computer

`src-tauri/src/computer.rs` and `src/actions/computer.ts`. Nine actions, all
behind `SYSTEM_ACTIONS` — high risk, always confirmed, with a second gate the
operating system holds.

**There is no command that runs a string, and that is the design rather than
an omission.** The shell's own rule is named commands with narrow shapes, not
a filesystem and not a terminal, and "control the computer" is precisely the
request that tempts you to break it. Every process started has a fixed program
and a fixed argument shape; only a validated value varies.

The reason is where the text comes from. Not all of it is typed by the user —
a web page Victor summarised, a document it read, a model's own output can all
propose a program name or a path. A command assembled from any of those is
remote code execution with extra steps.

Confirmation is necessary and not sufficient: a prompt reading
`run: notepad.exe & del /s C:\` is one nobody can evaluate. So a program is a
**key into a fixed table**, never a path, and a folder is checked against the
roots Victor may read — the same list the indexer uses, so what it may *open*
and what it may *read* cannot disagree.

Path checking happens on the **canonical** path, because `C:\Victor\..\Windows`
sits inside a permitted root right up until it is resolved. A path that cannot
be resolved is refused: an unmade check has to fail closed.

**Window focus** is the one place with a platform dependency: Tauri can focus
its own window and nothing else, so asking the OS about another application's
window needs Win32. The `windows` crate is declared under `cfg(windows)`, so no
other platform fetches or builds it. Matching is by title substring — the only
handle Windows offers — which means "notes" can match a browser tab about
notes, so the command answers with the title it *actually* raised. And
`SetForegroundWindow` can be refused outright: a process without foreground
rights gets a flashing taskbar button, which is reported rather than called
success.

**The clipboard needs no Rust.** `navigator.clipboard` is already in the web
view and already used by the copy button on a code block; a Tauri plugin would
have added a dependency to do what the platform does, and a second clipboard
implementation is a second thing that can disagree about what is on it.
Reading is the half that matters — a clipboard holds whatever was last copied,
routinely a password — so the text travels in `data` and never in the message,
which is the field the action runner logs. The confirmation says so in those
words rather than "read the clipboard", which sounds like nothing.

### Window management

Windows are addressed by handle, not by title. `computer.focusWindow` matches
a title substring, which is right for "bring up my browser" and wrong for
moving one: a hand dragging a window issues many calls a second, and
re-matching a substring can land on a different window between one frame and
the next. A handle names one window or no window.

The handle crosses into the web view as a number, so it comes back as a number
anyone could have written. It is never used without `IsWindow` first, and
never if it belongs to Victor's own process — a gesture that could fling
Victor off the screen would take the thing recognising the gesture with it.

Geometry is clamped in the shell, not in the caller, and asymmetrically. A
window may hang off the left, right or bottom edge keeping an 80px strip on
screen, because dragging a window partly off an edge is ordinary. It may never
start above the desktop, because a title bar past the top cannot be grabbed at
all. It may not be shrunk below 120px, because a window dragged down to nothing
cannot be grabbed again by hand or by mouse.

Those same rules exist a second time, in TypeScript, in `src/windows/
geometry.ts`, for Victor's own floating panels. Two copies is a cost taken
deliberately: the desktop clamp must run in the shell because the shell must
not trust geometry handed to it by the web view, and the panel clamp must run
in the web view because panels never reach the shell. Sharing one would mean
one of them trusting the other. They are written to the same numbers and
pinned by a test in each place; if one drifts, one of the two suites goes red.

### A pinch the tests believed in and no hand could make

Worth keeping, because the tests passed throughout and the feature was dead.

Separating a pinch from a fist needs some test that the index finger is not
folded into the palm — in a fist the thumb rests beside the index too, so the
thumb-to-index gap alone says nothing. The first attempt measured the index
tip's distance from the palm centre and required 0.8 of a hand span. That
figure was read off the synthetic hands in `src/gestures/hands.ts`, where a
pinch is drawn with the index **fully extended** and the thumb moved across to
meet it.

Nobody pinches like that. A real pinch curls the index down, so its reach
falls well below 0.8 and **every pinch a human made was rejected**. On the
machine it shipped to, only open palm worked.

The model of a hand was wrong in exactly the same way the code was, so the
suite agreed with it. The gate is now `fingerExtended(INDEX_TIP, INDEX_PIP)` —
is the tip further from the wrist than the knuckle — which is rotation-
invariant and invents no ratio.

**The lesson is about what the suite can be asked.** A fixture built from the
same belief as the code tests nothing. Hand geometry cannot be validated in a
container with no camera, so `src/gestures/diagnostics.ts` exists to report
what a real hand actually measures — span, pinch gap, index extension, and
which shapes were recognised — behind "Show the numbers" on the spatial
screen. When a gesture misbehaves, read the numbers off a real hand first.

### Outstanding: gestures do not reach desktop windows yet

**This is the one piece of the window work that was deliberately left
undone, and it is expected to stay undone for a while.** It is recorded here
rather than anywhere else because nothing else survives between working
sessions.

What exists: the three shell commands above, their actions, and
`GestureBridge`, which already moves and resizes Victor's *own* floating
panels by pinch and by two-handed pinch (`src/spatial/GestureBridge.ts`, see
`#trackPanel` and `#beginManipulation`).

What is missing: nothing routes those same gestures to real desktop windows
through `computer.listWindows` / `computer.placeWindow`. The shape it wants
is the one the panels already have — a thing that can be asked where its
windows are and told to put one somewhere — with a desktop implementation
calling the action runner beside the existing panel one, so the bridge does
not learn which kind of window it is holding.

Two things to decide when it is picked up, neither of them settled:

- **Rate.** A drag issues a call per camera frame. Every one going through
  the action pipeline means a permission check and a log line per frame.
  Throttling to something like 20/s, or acquiring permission once per grab
  and streaming, are both defensible; neither is implemented.
- **What a listing costs.** `EnumWindows` on every frame to find what is
  under the hand would be wasteful. A listing taken when the grab starts, and
  trusted for the length of that grab, is probably right — handles are
  revalidated in the shell anyway, so a window closing mid-drag fails safely.

**Verification.** The Win32 module is type-checked against
`x86_64-pc-windows-gnu`, so it genuinely compiles for Windows — that is more
than the last report could claim. What is still unverified is runtime: the
process calls and the focus behaviour have not been executed on a Windows
machine, and whether `SetForegroundWindow` succeeds depends on which process
Windows thinks owns the foreground.

## The relay protocol, and renaming it

Two literal strings cross the boundary between Victor and the phone:
`victor-key:` leads a message sent *to* Victor, and `victor-do:` leads a line
Victor sends *to* the phone for an iOS Shortcut to act on.

Both were `helix-` before the rename, and this is the one rename Victor cannot
perform. The other end is not code that ships here — it is a Shortcut the user
built by hand and notes they may have written down. So `src/relay/protocol.ts`
holds every generation in one place and the changeover is three separate
promises, each failing in a different direction on purpose:

| Half | Covers | Why |
|---|---|---|
| Reading an inbound key | **Every generation** | Widening what is accepted cannot break anything that already worked |
| Scrubbing model prose | **Every generation** | A phone still obeying the old name is still at risk from prose carrying it, so this list widens first and narrows last |
| Writing a directive | **Exactly one, chosen by a setting** | A Shortcut matches one literal string, and sending the other makes the phone do nothing at all |

That last row is the whole reason this is a setting rather than a rename. The
failure is silence: the automation never fires, no error is raised, no mail
bounces, and nothing on either device says why. So `relayDirectiveMarker`
defaults to `helix-do` — the generation an existing Shortcut was built against
— and the Relay panel prints the exact strings the phone must match, including
which directive marker is currently in force. The safe order is written on the
panel: change the Shortcut first, then the setting.

Retiring a generation later is one edit: drop it from the list in
`protocol.ts`. `src/relay/protocol.test.ts` covers each half, including the
case the arrangement exists for — prose carrying the *old* marker is still
scrubbed while the *new* one is being written.

### What the Shortcut can rely on

This was never written down, which was the problem. The scrubber removed lines
that **began** with a marker and left mentions inside a sentence alone, on the
reasoning that a Shortcut reads a line starting with the marker — so an answer
quoting the format stayed readable. But nothing in Victor ever told the user
how to build that Shortcut, so this was an assumption about software on
someone else's phone, and a Shortcut matching "contains" would have executed
the surviving sentence. Asking Victor a question about itself would have been
a remote command channel.

So the assumption is gone, and these are guarantees instead:

- A directive is always the **last line** of the reply, always at the
  **start** of that line, and there is never more than one.
- Any *other* line beginning with a marker is removed from the model's prose.
- Any marker mentioned *inside* a line is replaced with `[directive]`, so the
  sentence survives and the literal does not.

Matching "contains" and matching "line begins with" are therefore both safe.
The cost is a replaced word in the rare answer that quotes the format, which
is a better trade than a channel that depends on how someone built a Shortcut
two years ago.

## Known limitations

1. The passcode gates the interface and does not encrypt the database.
2. Semantic search is absent; all matching is lexical.
3. ~~Mistral Large 4 is not yet pinned by a verified API id.~~ Resolved:
   Mistral's own model page gives `mistral-large-4-0` (v26.10), and the
   catalogue now uses it. Large 4 is no longer the main brain - see below.
4. Image generation does not exist and reports so.
5. Windows control is **named doors and no general one**: lock the screen,
   open an application from a fixed table, show a folder inside the roots
   Victor may read, read and write the clipboard, and manage windows — list
   them, move and resize one, minimise, maximise or restore it. There is no
   "run a command" action and there is not going to be one — see below.
   Still absent: keystroke injection.
6. The ElevenLabs transcription request has never been exercised against the
   live API.
7. The Tauri crate cannot be built in the authoring environment, so Rust
   changes are verified by standalone compilation of their pure parts, by
   review, and by the TypeScript suite — not by running the desktop app.
8. Hand gestures move Victor's own floating panels but **not** real desktop
   windows, although the shell commands for the latter exist. Left undone on
   purpose and expected to stay that way for a while — see *Outstanding:
   gestures do not reach desktop windows yet* above for what is missing and
   the two decisions it is waiting on.
9. Gesture recognition accuracy, false-activation frequency and latency have
   never been measured against real hands. There is no camera in the
   authoring environment, so every gesture is tested against synthetic
   landmarks; the stability rules are verified, the recognition of an actual
   hand is not.

---

## THE SPHERE, AND TWO RULES THAT NO LONGER HOLD

The original brief said two things about the sphere that later instructions
reversed. They are written down here because a rule that was dropped on
purpose looks exactly like a rule that was forgotten, and the next person to
read the brief will otherwise "fix" this back.

**"Keep VICTOR's sphere permanently positioned on the side."** Superseded.
The sphere is now centred and large on the home screen, and moves to the side
only when the conversation has started, when the window loses focus, or when
any workspace other than home is open. The word that mattered in the original
rule was *permanent* - the sphere had been a feature of one screen, and
lifting it into the shell was the fix. It is still in the shell; it is no
longer always in the same place. `sphereAside` in `App.tsx` is the whole of
the condition, and `coreSizeFor` in `CoreDock.tsx` the whole of the size
difference.

**"No rings. No text underneath."** Half superseded. There is still no text
underneath. The orbital strands now change speed with the voice - faster
while either party is talking, easing back over about ten frames afterwards -
and the sphere brightens with them. The mark on the sphere is a V, drawn on
the body itself rather than set beneath it, so the "no text underneath" half
stands. What the original rule was guarding against was decoration that says
nothing; strands that track who is speaking are a readout of state, which is
the opposite.

## THE BODY IS NOT A MESH

The sphere was once nothing but a point cloud, and the points on its far side
were drawn faintly so it would not read as a bowl. It has a solid shaded body
now, and that comment outlived the thing it described: a far-side point
painted over solid material is not depth, it is the body being transparent.
The back hemisphere is culled (`if (depth < 0) continue;` in `Core.tsx`), the
grain is scaled to 45% because at full strength it read as a golf ball, and
the orbital arcs and spirals were already split front/back around the body.

## THE LIGHT IN THE ROOM, AND THE EDGE OF THE SLAB

Two things carry the glass, and both are easy to get subtly wrong.

The light is *one* light. `useAmbientLight` writes the pointer's viewport
position to `--vg-px` / `--vg-py` on the document element, and every surface
draws the same two gradients anchored with `background-attachment: fixed`. A
surface passing under the light catches it; the surfaces around it stay in
the wash. Give each panel its own pointer-relative highlight and every panel
gets its own private sun, which is the single fastest way to make glass look
like plastic. There are two layers and not one because a single wide gradient
reads as a tint: the eye needs a core with a hard enough falloff to accept it
as a source.

The edge is four shadows, composed once as `--vg-edge`: the lit top face, the
dark exit face at the bottom, a continuous hairline all the way round, and
light pooled under the top face falling off within about a third of the
panel's height. The hairline is the one that is easy to leave out and the one
that is most missed - with only a top and a bottom line, a panel reads as two
rules with a fill between them rather than as an object with sides.

## FOUR RAILS, NOT A HAZE OF SCRATCHES

What surrounded the sphere was thirty-four short arcs and eighteen outward
spirals at random inclinations. At a glance that reads as scratches on the
lens: there is no structure in it, nothing travels along it, and four random
inclinations put two rails nearly parallel about half the time, which turns
two rails into one thick one. It is four tracks now, inclinations spread
evenly and then nudged, each carrying three beads. `Core.test.ts` asserts the
spread by comparing the orbits' poles, because "spread evenly then nudge" is
the kind of line someone simplifies back to `random() * Math.PI`.

A bead's angle is a base speed plus a slow sine, and the sine is added to the
**angle**, never to the speed. Position is speed multiplied by a clock that
has already run, so changing a speed teleports the bead; adding to the angle
is continuous whatever the numbers do. The same reasoning is why the voice
speeds the beads up through `clock`, which is integrated per frame, rather
than by scaling each bead's `speed`.

The first test written for that measured the gap between two beads at two
times and **passed with the wobble deleted** - two beads at different constant
speeds drift apart on their own. It measures the instantaneous rate now, which
is the property that actually separates a wobble from a clock mechanism.

## MATTE IS NOT THE ABSENCE OF SHADING

The sphere's body had a near-white stop at a four percent inner radius. That
is a specular highlight, and a tight bright desaturated spot is how you draw
wet plastic - which is why the result looked like every rendered AI orb there
has ever been. Two things fix it, and they pull in opposite directions:

Spread the light. The inner radius is a fifth of the sphere, so the lit area
has no point you can put a finger on, which is what a rough surface does with
a light.

Keep the falloff steep. The first attempt at matte spread the light over most
of the disc, and the sphere went flat: a ball needs a terminator, a visible
place where the lit side gives way to the dark one. A gradient still bright at
60% of the radius does not have one.

Every stop is the same red, including the rim and the V. A surface whose
highlight is whiter than its body has a reflection on it, and a reflection is
the glossiest thing there is.

## A WIRING TEST IS A DIFFERENT TEST

`src/routine` finds habits and spots preferences, and every one of its forty
unit tests passed while the orchestrator recorded **nothing at all**. The hook
was on `ConversationState.lastAction` changing, which sounded right: thirty-odd
places call `state.record`, so one hook at the choke point catches them all.

Almost nothing reaches those thirty-odd places. A tool in `#route` matches
first and returns, and tools do not record. The only way to find that out was
to put a real utterance through a real orchestrator and look at the store.

The label matters as much as the hook. The tool that handled "open the
notepad" is called `navigate`, and it routes every destination, so recording
the tool's name gives every habit the same label and the only habit anybody
can ever have is "uses Victor". The order is now: the capability the
understanding path recorded, else where the turn navigated to, else the tool.

## A DETECTOR THAT WRITES IS A DETECTOR THAT LIES

Preference detection proposes; the person confirms. That is not politeness. A
detector that writes straight to memory is one false positive away from Victor
permanently believing something that was never said, and there is no moment at
which the person would find out.

Three things it must not do, each because the obvious rule gets it wrong:

- **"Do you prefer dark mode?"** contains "prefer" and states nothing.
- **"I don't know", "I don't think so", "I don't mind"** are the commonest
  phrases in the language that a rule of the shape `/i don't \w+/` reads as
  dislikes. The guard is the narrow list of verbs after the negation. A
  stoplist of those phrases was also written, and deleting it broke no test -
  it was insurance against a widening that had not happened. The tests name
  the phrases instead, so a widening fails loudly.
- **"Don't open the sidebar unless I ask"** is a prohibition with a condition
  on it. The hypothetical guard matched "unless" anywhere in the clause and
  threw it away. A conditional that *opens* a clause makes the clause
  conditional; one that trails qualifies an assertion that still stands.

An unanswered question is dropped, never recorded as a refusal. Someone who
has moved on to the next task has not said no, and recording one would stop
Victor ever asking again.

## OBSERVED AND STATED ARE DIFFERENT KINDS OF KNOWLEDGE

They are stored apart and they stay apart in the prompt, under two headings,
with the observed half carrying the words "not something they said" and "do
not act on it unasked". A model given a guess and a quotation in one list
cannot tell which is which, and will defend the guess as though it had been
quoted back.

The rules for calling something a habit are in `habits.ts` and each exists
because of a specific way the naive version is wrong. The one that is easiest
to leave out: **separate days**. Opening the notepad six times in one
afternoon is an afternoon, and without that rule it is the strongest signal
in the data. The other one worth knowing: times of day are angles. 23:40 and
00:20 are forty minutes apart, and subtracting them as numbers hides every
habit that straddles midnight.

## STAYING RUNNING IS TWO PROBLEMS, NOT ONE

**The process has to survive the window.** Tauri exits when the last window
closes. The main window's close is intercepted and hides it, and
`ExitRequested` is prevented - but only when it carries no exit code, which
is exactly what separates "the last window closed" from "the person chose
Quit". Without that distinction Quit would not quit.

**There has to be something to click.** A second window, undecorated,
always-on-top, off the taskbar, docked to the right edge, showing the sphere
and nothing else. It is `index.html#dock` in the same bundle: a second HTML
entry point would be a second build target for one component.

Three rules the dock follows, each for a reason that bites:

- **It never takes focus.** `focused(false)` at creation and `set_focus` is
  never called on it. A window that steals focus while you are typing
  somewhere else is the fastest way to get an always-on-top widget removed.
- **It is placed from the monitor's own origin**, not from zero. A second
  monitor to the left of the primary has negative coordinates, and anything
  assuming an origin at zero puts the dock on the wrong screen.
- **It is small and tight to the edge.** A transparent window still swallows
  clicks everywhere its content reaches, and click-through-where-empty needs
  per-pixel hit testing Tauri does not expose. So the dead area is kept the
  size of the visible thing rather than made large and mostly empty.

**The tray is not decoration.** With the close button hiding the window, a
person who also hides the dock would have Victor running with nothing to
click and no way to stop him but Task Manager. The tray is the guaranteed
way back and the one unambiguous way out, and the dock's hide control only
exists because the tray does.

**Auto-start at login is deliberately absent, not disabled.** It writes a
registry key, which is a change outside Victor's own folder, and nobody has
asked for it. The command is not in the file at all: a disabled command is
one `if` away from running.

**What is not verified.** This container compiles the shell for Windows and
cannot run it. The dock window's contents are checked in a browser at
`#dock`; the close-to-hide, the tray and the monitor placement are checked
by the compiler and by reading.

## PUTTING IT BACK IS A DIFFERENT PROBLEM FROM SETTING IT

Anything Victor changes about the machine outside himself — a brightness, a
volume, a power plan — splits into two problems, and the second one is bigger.

Setting it is one call. Putting it back has four cases and they are not
variations on each other:

1. The reason ended. The film stopped.
2. Victor is quitting. The ordinary case, and the one people notice.
3. Victor already quit, badly. A crash, a kill, a power cut. There is no code
   running at the moment it matters, so the only thing that can carry the
   original forward is a record written to disk **before** the first change.
4. The person turned the feature off while it was applied. "Off" cannot mean
   "stop watching and leave the screen dim".

The design that follows from this: one plan function that takes the current
state and returns apply-or-restore, and four callers into it. Not four pieces
of restore logic. `src/display/BrightnessKeeper.ts` is the worked example.

Three further rules, each of which was a bug before it was a rule:

**The baseline is captured on the transition out of idle, never again.** A
second activity starting on top of the first must not re-record. Otherwise the
brightness the feature itself applied becomes "what it was before", and the
original is gone for good.

**Store what you set, not only what it was.** Without that you cannot tell your
own change from the person's. A value that no longer reads as what you wrote is
theirs now; drop your claim on it rather than yanking it back.

**The record is written before the change and deleted after the undo.** Both
orderings matter. Record-then-change means a failed write leaves the screen
alone. Undo-then-forget means a failed undo leaves the record for the next
attempt. Getting either backwards loses a brightness, and both are tested by
reversing them and watching the right test fail.

## A CAPABILITY THIS INVASIVE IS BUILT GATE-FIRST

Screen awareness was written in this order, and the order is not incidental:
the gate, then the loop, then the capture. The pixels came last. Anything
built the other way round ends up with a working capture and a policy bolted
on, and the policy is then the part with the holes in it.

Four rules fell out of it, and they generalise to anything that reads the
person's world rather than Victor's own:

**Every rule may only refuse.** The gate is a list of checks, each of which
can say no, and the first no wins. Nothing further down can permit what
something above refused. This makes the gate safe to extend: a new rule can
only ever reduce what Victor sees, and nobody has to re-reason about the whole
list to add one.

**"I could not check" is not "there is nothing there".** The password probe
has three answers, not two, and the third refuses. The alternative is a list
of applications that need checking, and such a list is wrong the day a new
browser ships. Collapsing an unknown into a safe default is how these features
fail silently.

**Refusing means letting go, not merely not adding.** When the gate says no,
whatever was already held is thrown away. A frame kept from thirty seconds
before a bank page opened is still a frame of that session.

**The indicator reflects what happened, not what was intended.** It is set
after a frame was actually taken. A light driven by configuration says "this
is switched on"; a light driven by the event says "Victor just looked", and
only the second is worth having.

And one that is about where code lives rather than what it does: the
computation that decides where to paint black is in `src-tauri/crates/redact`,
a crate with no Windows in it, specifically so that its tests run in an
environment that cannot run Windows. When the dangerous part of a feature is
unavoidably unverifiable, carve out the part that is not and test that one
properly, rather than accepting that none of it can be tested.

## ASK FOR THE STATE, NOT FOR THE NUMBER

The brightness preset shipped with no values in it, and the obvious next step
looked like "ask what numbers they want". It was the wrong question. Nobody
knows what brightness they want as a number. They know it when they see it.

So the control is a button that reads what the screen is at right now and
stores that. The person sets their screen the way they always do - the keys on
their keyboard - and then tells Victor to remember it. No translation step, no
sliding a control until it looks right, and no number anybody has to have an
opinion about.

The general form: when a setting describes something the person can already
see or feel, offer to capture the current state rather than asking them to
describe it. A slider that starts at a guess is a question in disguise.

## OLLAMA STAYS IN THE CODE, AND STAYS UNREACHABLE

Decided deliberately, so nobody undoes it in either direction.

Victor's brain is Mistral. "Answer only on my chosen model" is a filter,
not a preference, and it is on: the chosen provider answers or Victor says
why it cannot. Nothing reaches Ollama while a chosen model is set.

The Ollama provider, the hardware probe and the local model assessment all
remain in the tree. Asked whether to strip them out, the answer was leave
it. So:

**Do not delete them.** They are not dead code by accident; they are a
deliberate off switch away from being used, and the person who would have
to live with the consequences chose to keep them.

**Do not reinstate a fallback either.** This is the half that is easy to
get wrong with good intentions. Victor answered on a 1B local model for
days with a paid Mistral key saved in Settings, truthfully reporting the
local model whenever asked, because preferring a model is a thing that can
be outweighed and this one was. A substitution nobody was told about is
worse than a refusal. If the chosen model cannot answer, say so, name it,
and say which switch would allow a substitute.

The general form, and the reason this keeps recurring: a rule that ranking
can outweigh is not a rule. If something must always hold, it belongs in
the filter that builds the candidate list, not in the scoring that sorts
it. Three separate defaults - prefer local, local only, and a local model
pin - each looked reasonable alone and together made a paid key
decorative.

## THE BRAIN IS FLASH NOW

This reverses a rule that stood in this document: *"Do not replace my existing
AI model. Mistral Large 4 is Helix's primary intelligence model."*

It was reversed by the person who wrote it, in their own words, on
2026-12-22: *"I feel like replacing large 4 would be better because for price
and for smartness, Flash beats both of them. So I'll just take out large,
unless you have a better idea."*

That is recorded here in full because the old rule is written down too, and a
rule that quietly stops applying teaches everyone to distrust the rest.

**What changed.** `mistral-5-flash` is the default and the fallback for an
unrecognised id. `mistral-5-nano` sits beside it, and either can be chosen by
saying so. Large 4 is still selectable; it is no longer the default.

**Large 4 is kept rather than deleted, and this is the better idea that was
asked for.** Flash and Nano entered public preview on 2026-12-17 and carry no
stability or deprecation guarantee; Large 4 is generally available. Keeping one
GA model one sentence away ("go back to Large 4") costs nothing and is the
difference between a bad week and a Victor that cannot think. Deleting it is a
decision that can be taken later and cannot be untaken quickly.

**Three things this uncovered, none of them obvious from the outside.**

The catalogue in `src/models/catalog.ts` held only Claude models while the
stored `languageModel` setting was already a Mistral id. `getModelOrDefault`
falls through to its first entry, so Victor answered **"Opus 5"** when asked
what he was switching from - a model he has never once called. A test asserted
that behaviour and passed, reading the bug back to itself. The catalogue's
first entry is load-bearing and is now a model Victor can actually reach.

The catalogue and `src/ai/registry.ts` are two lists for two jobs - one
resolves what a person says into an id, the other says which provider can run
it. A model in one and not the other produces a switch that works and then
cannot be routed: adding Flash to the catalogue alone made Victor accept "use
Flash" and answer that no provider was implemented.

`flash`, `nano` and `large` are ordinary English words, unlike `opus` and
`sonnet`. Matched the usual way they turned *"use a large font"*, *"use the
flash on the camera"* and *"use my nano editor"* into model switches - all
three were tried and all three switched. Those three words now count only when
the sentence is the command and nothing else.

**Still true: Mistral only.** Nothing here reinstates a fallback to another
provider, and `answerOnlyOnChosenModel` still defaults on. The Ollama rule
above is unchanged.

## THE WINDOW CAN RUN CODE THAT WAS NEVER BUILT

This has now cost two long debugging sessions and it looks like a bug in
Victor every time.

`src-tauri/tauri.conf.json` hard-codes the desktop window to load
`http://localhost:5173`. In development that address is a Vite dev
server. A dev server left running from an earlier session keeps the
port and keeps serving the commit it started with. `strictPort` is set,
so the new dev server refuses to start rather than quietly moving to
5174 - which is correct, but it means the window silently loads the old
server instead.

The result is a frontend from one commit running against a Rust shell
compiled from another. The window opens. It looks right. The login will
not take, buttons do nothing, the whole thing feels glitchy. Every
symptom points at the application and none of it is the application.
**The code being read is not the code being run.** No test can catch
this, because nothing is wrong with the code.

Victor now detects it himself. `vite.config.ts` stamps the frontend with
`git rev-parse HEAD` when the server starts; `src-tauri/build.rs` stamps
the shell when it compiles; `src/platform/mismatch.ts` compares them and
a red banner at the top of the window says so, above the lock screen,
because a mismatch can stop Victor starting at all.

When Victor misbehaves after a pull, look at the top of the window
first. If there is no banner, it is a real bug. To clear a stuck port:

    Get-NetTCPConnection -LocalPort 5173 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

STILL OPEN: Victor has no single-instance guard. Nothing stops several
copies running at once, each with its own always-on-top sphere, and the
sphere's window takes clicks across its whole 132-pixel square rather
than just the circle. Two copies can therefore eat each other's clicks.
The fix is a single-instance check and a click-through region; neither
is written yet.

## FOLDERS ARE A SETTING NOW, NOT A CONSTANT

Victor's readable folders used to live in `REAL_VAULT.roots` in
`src/vault/config.ts`. They are the `vaultFolders` setting, edited under
Settings, "Folders Victor may read". One list governs both what he
indexes and which folders he may open files from, deliberately: the
folders he can read and the folders he can reach must not drift apart.

A whole drive is refused. Indexing `C:\` would take hours, bury real
files under system folders, and widen what Victor may open to
everything.

**The vault mode default contradicts its own documentation.** The header
of `config.ts` used to say "The default is DEMO" and that reading real
folders must never happen "because a default was left unset".
`vaultMode()` returns real for anything that is not the exact string
`demo`, and nothing sets `VITE_VICTOR_VAULT`, so unset is the only case.
Recorded rather than resolved: flipping the default would stop Victor
reading the folder he reads today, and softening the comment would erase
a deliberate safety intent. **Vice's call.**

## THE MAIN THREAD IS NOT A PLACE TO DO WORK

A synchronous `#[tauri::command]` runs on the thread that pumps the
Windows message loop. Blocking it freezes the window - no keys, no close
button, "Victor is not responding". This froze Victor on every launch
once, via a WMI brightness query polled from startup.

Everything that reaches the platform now goes through
`src-tauri/src/offload.rs`. `src/core/main-thread.test.ts` holds the
list, and records which three commands may stay synchronous and why.

Non-obvious members of the list: `GetWindowTextW` against another
process's window sends it a message and waits for the reply, so reading
window titles hangs Victor for as long as some *other* application is
hung. `tailscale_address` waits for the CLI to exit, over several paths
in turn.

## WHAT VICTOR MAY READ, AND WHAT HE MAY NOT

File content reaching the model goes through `src/core/readRedacted.ts`.
Credential values are replaced by `[set, 51 characters]` or `[not set]`
- the name and whether it is filled survive, the value does not. Victor
says out loud when something was hidden, because redaction you cannot
see looks exactly like Victor having missed it.

`credentials.status` reports which providers have a key. It is handed a
yes/no question and nothing else, so a key cannot leak through an
interface that cannot express one.

**This is not a guarantee.** The detector is a list of shapes, and an
unlabelled password in prose looks like a word. Not indexing folders
full of credentials is still the protection that actually holds.

## BACKGROUND WORK IS PULLED, NEVER PUSHED

`src/agent/BackgroundWork.ts`. A job finishing does not write into the
conversation, open a screen or speak - it changes state and stops.
`work.list` and `work.show` are how a result is seen. Failures are quiet
too: a quiet mode that only holds while things go well is no use.

A job cannot ask a question, so anything needing confirmation is refused
by the runner and reported as `needs-you`, not as a failure.

The only visible part is a count in the top bar: jobs running, and
finished jobs not yet seen. No titles, no results.

## LOCAL MODELS: AVAILABLE, NEVER AUTOMATIC

Vice: "make the ollama models available for usage now. But he does not
use them unless I ask."

Three parts, and all three are needed:

1. **`preferLocalInference` defaults to OFF.** It shipped on, which is
   why Ollama won whenever it was running - the "I connected Mistral but
   it's still on Ollama" complaint.
2. **A migration clears the stored value** (schema version 3). Changing a
   default does nothing for an existing install; the record still says
   true. Precedent: `localInferenceOnly` at version 2.
3. **The router EXCLUDES local models rather than ranking them last.**
   Ranked last, a local model still answers the moment the cloud fails,
   and the handover is invisible.

A local model is a candidate only when prefer-local is on, local-only is
on, or it is named outright. `preferredLocalModel` is deliberately not a
way in - it answers "which local model fits this machine", a sizing
question, not a request.

**Asking by name**: "use llama", "use deepseek 7b". Matching runs
backwards from the usual: `src/models/localNames.ts` asks whether what
was said picks out exactly one *installed* model, because which models
exist is a runtime fact. **Ambiguity is a refusal** - two llamas means
Victor asks which, rather than committing gigabytes on a coin flip.

When only a local model could answer, Victor says so and says he will
not switch on his own. "No model is available" would be false in a way
Vice can see.

## ALL YOUR FILES: TWO SCANS, NOT ONE BIGGER ONE

Vice: "i need him to be able to save ALL my files in its database in
its galaxy. So if i say 'bring up my passport' he will."

`vault_documents` reads note CONTENT (.md/.txt, under 2MB, UTF-8) for
the graph's prose and links. `vault_catalogue` reads NO content - name,
size, type, modified - with **no size limit and no extension filter**.

A passport is a PDF or a photograph. There is no text in it to index,
and its filename is the only handle anyone has on it. A 40MB scan
Victor cannot read is still a file he must be able to find.

Keeping them apart is what makes this affordable: names for tens of
thousands of files cost little; reading all their bytes would cost a
great deal and would pull private documents into memory for nothing.

**Matching is on words, never fuzzy distance.** Edit distance ranks
`password` as a near-miss for `passport`. Opening a password export
when asked for a passport is far worse than finding nothing, so every
word said must appear in the path.

**A close second stops Victor and makes him ask.** Opening the wrong
file puts a document on screen, possibly in front of someone else.
"Tax return" with 2023 and 2024 present gets "which one?".

**A truncated or failed scan is admitted**, because "not found" from a
partial list is a weaker claim than from a complete one.

**In the galaxy**, files are arranged by FOLDER - files have no links of
their own, so without the folder tree they would be dust rather than a
graph. Off by default, capped at 1500, most recent first, and the
screen says what it is showing against what exists.

**"All my files" is Documents, Desktop, Downloads and Pictures** - one
button in Settings. Not C:\, which is Windows and every cache on the
machine. Not AppData, which holds credentials and which nobody means.

## ONE VICTOR, AND A SPHERE SHAPED LIKE A SPHERE

**Single instance** (`src-tauri/src/instance.rs`): a named mutex claimed
in `run()` before the Tauri builder and before any window, so a second
instance cannot write to the settings file at all. `Local\` not
`Global\`, so two users on one machine are independent.

The second instance raises the first window and exits - quitting
silently would make double-clicking the icon look broken. A check that
*fails* starts anyway: a duplicate is a smaller harm than a Victor that
will not open.

**The sphere's corners**: the circle is painted in a 132px square
window, and the square used to take every click. Transparency is about
what you SEE; hit testing is separate. An elliptic window region is the
only level that works - CSS runs after the OS has chosen the window, and
`set_ignore_cursor_events` would take the sphere with it.

**A shaped window needs its frame really gone.** `decorations(false)` only
hides the title bar; the windowing library leaves the caption and its buttons
in the window style. Cutting the window to a circle made Windows draw them
across the top of the sphere. `strip_the_frame` removes the styles themselves,
before the cut and again after every show, because showing puts them back.

**THE TRAP**: the dock window GROWS to 368x236 for the right-click menu.
A region cut for the sphere clips that menu out of existence. The shape
is dropped before the window grows and restored when the menu closes;
`src/core/dock-shape.test.ts` fails if that order is reversed. The
region is built from the PHYSICAL inner size, never the logical
constant, or it clips the sphere on any scaled display.

## WHAT STILL SAYS HELIX, AND WHY IT MUST

The rename sweep is done. Everything cosmetic now says Victor: prose,
test fixture names, temp directories, the launch config, the env
example. What is left is **every occurrence that is load-bearing**,
and renaming any of it would break something silently:

- **`src/relay/protocol.ts` and `relayDirectiveMarker`** — `helix-do:`
  is matched by an iOS Shortcut Vice built BY HAND. Renaming it makes
  the automation stop firing with no error, no bounce, and nothing on
  either device saying why. Change the Shortcut first, then the
  setting. This is the one rename Victor cannot perform for you.
- **`portable.rs`** — the `Helix` and `Havoc` literals are the old
  folder names a test proves are IGNORED. Renaming them would make the
  test assert that a *Victor* folder is ignored.
- **`backup.test.ts`** — asserts a `helix.backup` archive is refused
  rather than half-read.
- **`ConversationStore` / orchestrator message tests** — assert that
  messages stored under the old `helix` and `havoc` roles still read
  back.
- **`KeyValueStore.test.ts`** — drops the old `havoc` and `helix`
  databases. Renaming would stop them being cleaned up.
- **`.gitignore`** — `/HelixData/` is kept alongside `/VictorData/`, so
  an old folder still on disk stays ignored instead of suddenly
  becoming tracked.
- **This document** — the record of the rename, including a verbatim
  quote of Vice's own words. Altering a quote to match a later
  decision would be falsifying it.

**Outside this repository**, and Vice's to do: the Windows folder
`C:\Users\selam\Helix`, and the GitHub repository name. Renaming the
folder breaks the clone path until the shortcut is re-pointed.

## THE EIGHT CODES ARE AN OPERATIONAL LANGUAGE, NOT A THEME

`src/status/` — the engine, the reporter, the codes and the sphere
motion. Every subsystem reports conditions to one engine; nothing else
computes or displays a status.

**Priority**: red, purple, orange, black, yellow, green, blue, white.
Not severity order. Orange outranks black and yellow because it is the
only state that never clears on its own — Victor is stopped, waiting
for a person, and burying that under a warning means waiting forever.

**Three rules the engine exists to enforce:**

1. **Acknowledging is not resolving.** Reading an alert records that
   you looked. The condition stays live and the sphere stays coloured.
   Only whatever raised it can say it is over.
2. **Lower-priority events do not disappear.** The sphere shows one
   colour; everything else stays live and returns to the sphere when
   the louder thing clears.
3. **White is an absence, not an event.** Nothing raises it. There is
   no call that produces it, which is what makes it impossible to
   display falsely.

**Conditions versus incidents.** A condition has an inverse event
(offline → online) and clears itself. An incident happened once and
has none, so it waits for a person to mark it *dealt with* — which is
a different statement from *seen*.

**Seven codes have live sources.** Green comes only from genuine
detected ambiguity (Victor refusing to choose between matching files).
Blue comes from a generation finishing — never from background work,
because Vice asked for that to run "without showing me". Nothing
raises white.

**The sphere's AURA carries the colour; the body keeps its 3D look.**
Each code also has a distinct motion, because colour alone fails for a
colour-blind person. Orange and black hold completely still — both
mean Victor has stopped.

**The alert says only "We have a code X."** No explanation, by design:
an alert that explains itself is read instead of opened. Victor speaks
it once, never for white, never over a reply in progress.

## TWO PLACES TO WORK, AND THE PERSON SAYS WHICH

Victor works inside himself, in the background, or on the person's real
desktop. `src/desktop/route.ts` decides which, from the instruction, by rules
and never by a model. A search with no place named is done in the background
because that is never in the way. Where either would do and one of them takes
the screen, he asks, and a reply that is not an answer drops the question.

Everything on the desktop goes one way, whoever asked:

    sentence -> route.ts -> tool.ts -> ActionRunner -> actions/desktop.ts
             -> Desktop.ts -> port.ts -> the shell

In the shell: `desktop.rs` windows, applications, monitors and Chrome;
`hands.rs` mouse, keyboard and the stop; `sight.rs` what is in a window, by
name; `screen.rs` pictures, and text read from them; `frame.rs` Victor's own
window; `browser.rs` his own browser.

Rules that hold here, each in one place:

- **Nothing moves outside a session** (`hands.rs`). Ctrl+Alt+Esc, the person
  taking the mouse, or the stop button kills it, and the next key or click
  finds out for itself.
- **Name first, picture last** (`Desktop.ts`). Words in the picture are used
  only for a window that describes nothing, and only if the place still looks
  the same at the moment of clicking.
- **Look again before saying it worked.** Every action reports what it saw
  afterwards, including nothing.
- **Some buttons are asked about every time** (`risk.ts`, `escalate`). Quick
  actions do not skip them. The question names the button.
- **The screen does not reach a model without a yes** (`discloses`,
  `Audience`). The runner asks before a model on the internet is given
  anything read off the screen. Add `discloses` to any new action that hands
  back what it saw.
- **No typing into anything that runs what is typed**, no password boxes, and
  no application on the never-look list. In the shell, so no caller can skip it.
- **Background work has no hands** (`connectAgent({ background: true })`).

Chrome is worked from outside: its tabs and address bar by name, and its own
shortcuts. An extension with native messaging would see more of a page, and
would mean installing something in the person's browser and a registry entry,
so it was not done without asking. A debugging port was ruled out: anything on
the computer could use it.

## THE SHELL'S TESTS CAN BE RUN NOW

`scripts/windows-tests.sh` builds them for Windows and runs them under Wine,
including tests that drive real windows. Before it, none of the Windows code
had been executed here. The first thing it found was that Tauri refused every
built-in command, listening for events among them, for want of a file in
`capabilities/`: the small sphere could be pressed and nothing heard it. The
code had been written to take that refusal for "no shell here".

What Wine cannot show: what is inside a window, text read from a picture,
Chrome, and more than one monitor. Those are in `docs/REQUESTED.md`.

## CHECK IT THE WAY IT IS RUN

Victor is run with `npm run tauri:dev`, which is React in development, which
mounts everything, takes it down, and mounts it again. A built page does not.
Browser checks were made against built pages for months, and this was missed:
the queue that holds approval questions closed itself on the way down, for
good, and answered "no" to every permission from then on with nothing on
screen, and the "no" was saved. Floating panels lost their place the same way.

- Check the interface against `npx vite`, not only `npx vite preview`.
- What an effect's cleanup undoes, the effect must do again. If a ref or a
  store outlives the component, look at what the cleanup does to it.

## THE SIDE CHAT IS A WINDOW ONTO VICTOR

`side.rs` and `src/ui/side`. A third window with no kernel in it, like the
sphere. The main window holds the conversation and goes on running while it is
hidden; `SideBridge` tells the side chat what to show and does what it asks,
through the same turn and the same question box. So the two always show one
conversation, and it works with everything closed.

It is also where he asks when the main window is put away. Before it, a
question asked while he was only a sphere was on a hidden window, and he waited
on it for ever.

It stands beside the sphere and never over it, because the sphere is the only
way to the microphone. Locked, it is told nothing. When he has to click
something that one of his own windows is lying over, that window steps aside
for the click.

## WHAT HE NO LONGER ASKS ABOUT

Vice said he does not have to ask. Seeing the screen, and using windows, the
mouse, the keyboard and Chrome, are allowed from the start
(`allowWithoutAsking`), and a no or a "Take back" in Settings still stands.

Two questions are left on purpose. Buttons that send, buy, delete, install,
agree or lower a guard, every time: that is Vice's own standing rule. And
sending words from the screen to a model on the internet, which the brief said
needs consent: that question has a "Yes, and stop asking" on it (`standing`),
so ending it is Vice's to do and not something read into a sentence.
`standing` belongs on nothing that cannot be undone, and a test holds it to
the one action that has it.

## SEARCHING THE WEB: ONE REAL SEARCH, NOT FIVE CORNERS OF IT

Every source used to be asked about everything and shown together: Wikipedia,
an instant-answer endpoint, two news feeds, a technology forum, and Brave,
which stopped being free and so failed every time and said so. The news source
handed back whatever headlines it had when none matched, and a test held it to
that. Between them, a question about laptops came back with an election.

`WebResearch.search` now asks general searches one after another until one has
results: Tavily if there is a key, then Victor's own hidden browser window
(`browser_search`), then Brave if it was turned on. The narrow sources are for
the news, and for when no search answered, and `isAbout` drops what is not
about the question. The best three pages are read in full, because a snippet is
not an answer. A provider nobody asked for is `wanted() === false` and is never
mentioned.

`results.js` reads a results page by headings and links and not by class names.
When a site asks for proof of a person he says so and stops. He does not try to
look like something he is not.

Not seen working here: the search sites cannot be reached from the container,
so the reader was tested on pages of the same shape.

## TALKING OR TYPING, AND NEVER BOTH

A left click on either sphere is a call, and another hangs up. The side chat is
for typing. It opens from the right-click menu and from nowhere else, and
opening it hangs up: the microphone closes, whatever he was working out is
written down and not spoken, and a question he was asking goes with it. Calling
him shuts the side chat.

`Call.ts` is the call. It is one object for the whole application, held by
`useCall`, because both spheres start and end the same one. It holds no window
and no kernel, so all of it is tested with a made-up telephone line.

ON A CALL HE ASKS OUT LOUD. There may be no window to put a question in. A yes
has to be the whole of what was said; any word of refusal is a no; two answers
he cannot make out are a no, and so is hanging up. A question he could not say
aloud is shown beside the sphere before an answer to it is taken. With no call
and no side chat, the sphere says there is a question and a tap hears it.

What he says is not what he writes. `speech.ts` drops links, source numbers and
code, and when a reply only says that something is on screen it adds the first
three things that are. The time is said, not shown.

`steady.ts` keeps the listening at pace while the main window is hidden, where
a browser may slow a page's timers to one a second.

AN ORDER BELONGS TO WHAT IT NAMES. With the clock up, every order that named no
part of Victor was carried over to the clock, so asking the time and then for a
search gave the time again. `carry` in `understand.ts` now lets a thing that is
only shown take an order only when the sentence names nothing else, and lets
nothing that is open take a search of the web.

## TALKING OVER HIM

On a call the microphone is open while he speaks, so talking is enough to stop
him. It is the same microphone that hears the answer afterwards. The door is
still `beginSession`: no call, no microphone. Nothing is recorded until
somebody might be talking, and if they were not it is dropped unread.

HIM OR THEM. On loudspeakers the microphone hears both. The browser removes
most of his voice and `OverlapDetector` learns what is left: how loud the
microphone is for how loud he is. Somebody talking is well above that for about
a quarter of a second. It leans towards letting him finish, and after four
stops for nothing in one reply he finishes it regardless. This needs his voice
to be played by the page, so it works with ElevenLabs and not with the voices
that come with the browser.

WHAT THEY MEANT. `interruption.ts` decides, after he has stopped. A cough, a
"yeah" or his own words coming back: he goes on, from just before where he was.
"Wait": he is quiet and listens, and "go on" picks it up again. Anything else is
the next thing said to him.

A QUESTION IS DIFFERENT. A no counts at once. A yes counts only when he has got
as far as "Shall I?", which is always the last thing he says, so that nobody
agrees to something from its first three words and his own voice saying "yes"
is never an answer.

The voice check does not run while he speaks. It would be checking whether
Victor sounds like the owner.

`cancel` on the ElevenLabs voice now ends the sentence for whoever was waiting.
It did not, so cutting him off left the call waiting for ever.

## UNDERSTANDING WHAT CAME BEFORE

Read alone, half of what people say is not an order at all. "Open the second
one" was typed into Google, "search for his wife" searched for those three
words, and "close it" right after opening something was answered with "which
one?". Three things settle it now, the cheapest first.

WHAT IS AT HAND. `Recent` keeps the pages he found, the last thing he opened
and where web pages have been going, for six messages. `resolveHere` uses it to
say an order in full with no model and no guessing. What was found is picked up
again from the stored conversation after a restart. Everything he does goes
through `#act`, so it is kept whether a sentence or the model chose it. What
Chrome calls a tab is used to close the right one and is never sent anywhere.

A FOLLOW-UP SAID IN FULL. "What about cheaper ones" needs the conversation, so
the model is asked for the same message with nothing left out, and what comes
back goes through the same tools, permissions and questions as if it had been
typed. `inFull` checks it first: it may not add anything weighty, such as
sending, deleting or buying, that the person did not say, nor an address that
is not already at hand. Page titles are in what the model reads, and one of
them could be written to be obeyed. Sending and deleting are never rewritten,
and neither is anything a part of him already understands, so "send it" is
still the message that is waiting. Not done with a model on this computer,
where it would be seconds of silence.

ANSWERS. Search answers and pages he reads used to be written from the evidence
alone. They now have the conversation too. Every answer has the date. Ordinary
replies are told what is at hand, as a turn and not in the prompt, and are told
that their tools are real: the prompt was written before there were any and said
he could only talk.

Several orders in one sentence are done in turn, each with what the last one
found, and if he has to ask something half way he finishes the rest afterwards.

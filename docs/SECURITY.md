# Victor Security

> **Status.** The secrets baseline and CSP are in place; `PermissionManager`,
> guardrails and action confirmation are implemented. The passcode that locks
> Victor, what it protects and what it does not, is in
> [FOUNDATION.md](FOUNDATION.md#the-passcode) — including the fact that it
> gates the interface rather than encrypting the database.

## Secrets

- **No API keys exist in this repository, and none may ever be committed.**
- `.gitignore` was the first file created in this project, before any config
  file existed that could leak. Its secrets block is intentionally first.
- Keys belong in environment variables or OS credential storage — never in
  source, never in frontend-reachable code, never in a committed config file.
- Passwords, API keys, tokens and private keys must **never** be written into
  normal memory records or logs. This is enforced, not advisory: `core/secrets.ts`
  holds one pattern list, `Logger` redacts matches before they reach a sink, and
  `MemoryManager` refuses to store them at all. Both consumers share the list so
  they cannot drift apart.

`C:\Users\selam\.claude\.credentials.json` belongs to Claude Code, not Victor. It
is not a Victor credential source and must not be read or copied into this project.

## Content Security Policy

`index.html` ships a restrictive CSP: `default-src 'self'`, no remote scripts,
`connect-src 'self'`. No service is in it, and none has to be: every
request to one is made by the shell, which has its own list of where it may go.

## Filesystem

The AI gets **no unrestricted filesystem access**. Victor operates inside a
controlled workspace: its own data directories plus files the user has
explicitly authorised. Uploaded files are never executed. File type and size are
validated on upload.

## Tools

Every capability is a registered tool with a declared input schema. Arguments are
validated **before** execution. Generated text is never executed as code, and a
model-produced command is not authorisation to run it. Destructive operations
require confirmation.

## Sensors

Camera and microphone are the highest-sensitivity surfaces in Victor:

- Access is **always explicit** and never silent.
- A visible active indicator is mandatory whenever a device is live.
- Nothing is recorded or stored by default — not camera frames, not microphone
  audio.
- Neither may appear in logs in any form.

The `CAMERA_STARTED` / `CAMERA_STOPPED` and `MICROPHONE_STARTED` /
`MICROPHONE_STOPPED` events exist so the indicator is driven by actual device
state rather than by UI bookkeeping that could drift out of sync.

## Logging

Levels: `ERROR`, `WARN`, `INFO`, `DEBUG`, with debug disableable and automatic
rotation. Never logged: passwords, API keys, tokens, private file contents,
camera frames, microphone audio.

## Dependencies

The dependency tree is kept deliberately small (currently 148 packages with those for
building, 0 known vulnerabilities on 2 January 2027). The initial Vite 5 toolchain carried 5 advisories
rooted in `esbuild <=0.24.2`; rather than suppress them, the toolchain was
upgraded to Vite 8 — which resolved all five and halved the dependency count.
Prefer removing a dependency over auditing around it.

## Camera

The camera is governed by the same rule as the microphone: the indicator must
follow the device, never the UI's belief about the device.

- **Never started implicitly.** `CameraManager.start()` is reached only from an
  explicit button press. Nothing opens the device on load or on navigation, and
  leaving the camera workspace releases it.
- **`CAMERA_STARTED` is emitted only once a live `MediaStream` exists**, so the
  indicator cannot appear before capture begins. A test asserts nothing is
  emitted when the device fails to open.
- **The indicator follows the device out of Victor's hands.** A track ending
  outside the application - an unplugged webcam, a privacy shutter, another
  application taking the device - runs the same teardown path, so the indicator
  cannot keep claiming the camera is live after it has stopped.
- **The active indicator is rendered in the top bar**, not on the camera screen,
  so it stays visible on every workspace while the device is on. Clicking it
  turns the camera off.
- **Nothing is recorded.** There is no `MediaRecorder` and no frame buffer. A
  still exists only when the user presses Capture, and it is handed to the caller
  rather than retained; it reaches storage only if the user then saves it into a
  project.
- **Audio is never requested.** The camera workspace has no use for it, and
  asking would widen the permission beyond what is needed.

## Pictures

A picture is given to Victor with the button beside the chat box, by pasting it,
or as one still from the camera when he is asked what he sees. He does not turn
the camera on for it.

- **Drawn afresh first** (`vision/prepare.ts`), at 1,540 pixels at most. What a
  photograph carries besides, such as where and when it was taken, is not in it.
- **Asked about before it is sent**, for each picture and each model, with the very
  picture beside the question. "Yes, and stop asking" and "Never" are in Settings,
  under Privacy.
- **Sent to the one that was named and to no other.** If that one cannot answer,
  nobody else is tried.
- **Written nowhere.** It is held until Victor is closed. The history has its name.
- With "Only a model on this computer", none leaves it, and he does not ask.

### Your own pictures

Photos looks through the folders that Victor has been given, and only reads.

- **When and where** a picture was taken is read on this computer, from the start of the
  file (`photos/taken.ts`), and the nearest city from a list that comes with Victor.
  It is never looked up.
- **How sure** is said: what the camera wrote, then the name, then the folder, and the
  date of the file only as a guess.
- **Understanding** them sends a small copy of each to the model that is in use, without
  when or where. He asks first, and says how many and to whom. At most sixty at a time.
- **What came of it** is kept with Victor's other things on this computer. The pictures
  are not copied, and nothing is changed, moved or deleted.

## Victor working his own screens

Victor can look at, press and fill in what is on his own screens (`self.look`,
`self.press`, `self.fill`; `src/ui/ownScreen.ts`). What he cannot reach is decided
by the screen and not by the model:

- The question whether he may do something, the lock, passwords, keys, his own text
  box, the microphone and calls, and the way to stop him are never offered.
- Settings, the Outbox, the Inbox, Take It With You and the camera screen are only
  for the person. He has narrower tools for what he may do there.
- Whatever deletes, sends, buys, installs or agrees is asked about every time.
- Background work has none of it, and what is on the screen goes to a model only
  under the same setting as any other words from the screen.

Deleting a file, a project, a conversation or an experiment, and replacing all that a
file or a note says, are asked about every time. Saving onto the computer needs the
permission to create files, goes only into the folders that were given, takes only
text files, and never writes over anything (`src-tauri/src/save.rs`).

## The review

Phase 12, January 2027. What was looked at: every command that the shell has, every place it
starts a program or takes a path, every request it makes, what listens, what the page may
load, the whole history of the repository for keys, and every package. What was wrong, and is
mended:

- **The key for Google's search came back to the page.** It is put into the address at the
  last moment, and the address with it in was what was reported, as well as what an error
  said. Now the one without it is.
- **This computer by its other names.** The check for private addresses knew `127.0.0.1` and
  not `::ffff:127.0.0.1`, which is the same. A web page could have sent Victor there.
- **A name that changes its mind.** It was looked up once to be checked and again to be
  fetched, and could have been somewhere else by then. It is looked up once.
- **Anything could be any size.** A page or a picture was read to its end and then cut. It
  is cut while it is read.
- **Keys on a redirect.** Mistral's, ElevenLabs' and the others' are not followed anywhere.
- **The listener for a phone** read a line of any length before it had seen the key, could be
  given keys as fast as they could be sent, and said that it was listening when its port was
  taken. All three are mended.
- **Taking Victor with you** took the folder that the program is in, with a file of keys if
  there was one. See [PORTABLE.md](PORTABLE.md).
- **The server used while developing** had a fault with which a page in a browser could run
  anything on Windows (Vite 8.2.0 to 8.2.4, by way of `launch-editor`). It is a later one
  now, the way in is shut besides, and no file that could hold a key is given out. Packages
  with known faults that others bring along are held at mended ones, in `overrides`.

Looked at and left, because it is how it is meant to be:

- Keys are in a file of their own on this computer, in plain text, as `.env` files are.
  Whoever can read your files can read them. They are not in the page, the log, a backup, or
  a copy on a stick.
- The passcode shuts the interface and does not encrypt what is kept.
- Folders are given to the shell by the page. What keeps the page honest is that nothing from
  outside runs in it.

The Rust packages were held against the RustSec list on 2 January 2027. Eighteen known
faults were in versions that Victor had, four of them in `rustls`, which is what makes every
connection of his private. All but the first of these are updated. What is left:

- **SQLite** (RUSTSEC-2026-0459) can give away bytes of memory when it opens a file together
  with a second one beside it that was made to. Victor reads Chrome's list from a copy held
  in memory, with no second file, so it cannot be reached. The mended one needs a newer Rust.
- Two that are only on Linux, and seven packages that nobody looks after any more but that
  have no known fault. Tauri brings most of them.

## Pictures, 3D objects and maps

- What a model draws is words from outside. A picture is cut down to a list of harmless
  shapes, and an object is a list of shapes and sizes, each checked. Neither is code.
- A file of an object from outside is read as numbers, with an end to how many.
- Maps are asked for by the shell, by number, from three places with fixed names. Which
  places you look at is known to whoever serves them. Your home town is kept in Settings,
  on this computer.
- Painting costs money, so it is off, only you can turn it on, and it is asked about every time.

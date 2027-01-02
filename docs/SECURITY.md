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
`connect-src 'self'`. When cloud providers are added in phase 3, their origins
must be added explicitly and individually — never by widening to `*`.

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

The dependency tree is kept deliberately small (currently 54 packages,
0 known vulnerabilities). The initial Vite 5 toolchain carried 5 advisories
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

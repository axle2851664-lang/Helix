# Victor Security

> **Phase 1 status:** the secrets baseline and CSP are in place. `PermissionManager`,
> `ToolRegistry` validation and sensor indicators arrive in phases 3 and 5.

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

The dependency tree is kept deliberately small. The initial Vite 5 toolchain
carried 5 advisories rooted in `esbuild <=0.24.2`; rather than suppress them,
the toolchain was upgraded to Vite 8 — which resolved all five and halved the
dependency count. Prefer removing a dependency over auditing around it.

**Audited state, measured rather than asserted — and it moved again.** As of
22 December, `npm audit` reports **1 moderate advisory in production
dependencies** and **3 in total**. 124 packages.

Production: `semver` (ReDoS in range parsing), reached only through
`@huggingface/transformers -> onnxruntime-node` and `-> sharp`. Victor uses
`onnxruntime-web`, not the Node build, so the path is present in the dependency
graph and not on any code path the browser or the shell executes. It is counted
honestly all the same, because "we think it is unreachable" is the sentence
that precedes most of these.

Dev: `vitest` and `@vitest/mocker` (manual-mock code injection, and a Windows
backslash traversal that bypassed the first fix). **Fixable at `vitest@4.1.12`,
a patch — and not yet applied**, because npm 10.9.9 crashes resolving that
version's peer set (`Cannot read properties of null (reading 'edgesOut')`,
while fetching `@vitest/browser-playwright`). Worth retrying on a newer npm.
Neither advisory affects anything that ships: the test runner is not in the
bundle.

What *was* cleared, the same day: Vite 8.2.2 carried a **critical** advisory
(network-exposed dev server permitting remote code execution, plus three
`launch-editor` command-execution issues and two file-disclosure issues) and
the **high** `source-map-js` event-loop DoS. Both went with a non-major bump to
Vite 8.4.5 — tests and build green, build time slightly improved. That is the
same pattern as the `esbuild` and `adm-zip` cases above: the fix was a version
number, not a suppression.

The lesson is about this file rather than about the packages: a hard-coded count
in prose is a claim that rots silently. It has now rotted twice, in both
directions — once because the tree grew, and once because new advisories were
published against a toolchain that had not changed at all. Re-run `npm audit`
before trusting the numbers here, and prefer `npm audit --omit=dev` for the
figure that describes what ships.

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

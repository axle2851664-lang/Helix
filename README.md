# Victor

A modular, portable Windows AI assistant.

Victor is designed to run from a portable SSD or USB drive, operate within a
configurable storage ceiling, combine local and cloud AI, remember only what the
user approves, and — as later phases land — see through a permitted camera,
understand hand gestures, display interactive 3D projects, and provide a spatial
geographic environment.

> **Status: phase 7 of 12.** The kernel, persistence, settings, the reference
> interface, the orchestrator, conversations and projects are built and tested.
> Voice, vision, camera, gestures, memory, 3D, web and computer control are
> **not yet implemented**. This
> README describes what is actually here, not what is planned. See
> [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the roadmap.

**To run it:** double-click `start.cmd`, or see [docs/RUNNING.md](docs/RUNNING.md).

## What works today

| Subsystem | State |
|---|---|
| Build system (Vite 8 + React 19 + TypeScript 5.9, strict) | Working |
| `EventBus` — typed pub/sub, error-isolated, generic over its event map (spec §20) | Working |
| `Logger` — structured, leveled, redacts secrets before writing | Working |
| `VictorError` — separate user-facing and technical messages (spec §17) | Working |
| `PathManager` — portable paths, survives a drive-letter change (spec §13) | Working |
| `KeyValueStore` + IndexedDB backend — durable, namespaced persistence | Working |
| `SettingsManager` — typed, validated, migrating, **actually persists** (spec §15) | Working |
| `VictorKernel` — DI container and lifecycle (spec §19) | Working |
| Workspace navigation — six workspaces, real capability gating | Working |
| Settings UI — schema-driven, survives reload | Working |
| System UI — measured hardware, storage, capabilities, live log | Working |
| `ActivityManager` - drives ACTIVE OPERATION from real work | Working |
| `ConversationStore` - real conversations, privacy-gated persistence | Working |
| `VictorOrchestrator` - tool registry; navigation and project tools | Working |
| `ProjectManager` - projects, assets, validation, search (spec 7) | Working |
| `MemoryManager` - long-term memory, refuses credentials (spec 6) | Working |
| `KnowledgeIndex` - file text indexing and keyword search (spec 12) | Working |
| Vault graph - canvas, force-directed, hubs, shortest path | Working |
| `VoiceManager` + browser speech - listen, speak, interrupt (spec 9) | Working |
| `CameraManager` - real device, capture, honest indicator (spec 10) | Working |
| Hand tracking - pinch to move, palm to reveal actions (spec 11) | Working |
| Spatial stage with full mouse fallback | Working |
| Vision provider interface | Interface only, no provider |
| Victor persona - one module owning every user-facing sentence | Working |
| Claude model selection and switching by command | Working |
| Reference three-column UI, 11 navigable workspaces | Working |
| Upload Project - real import, validation, originals vs generated | Working |
| Web, Coding, Image Gen, Earth, Storage | Not implemented |

## Requirements

- **Node.js 20+** (developed against v24.20.0)
- A Chromium-based browser for development

On this machine Node is installed at `C:\Program Files\nodejs` but is **not on
PATH**. Either add it to PATH, or prefix commands:

```bash
export PATH="/c/Program Files/nodejs:$PATH"
```

## Running Victor

Install dependencies:

```bash
npm install
```

Install the on-device hand tracking assets (model and WASM runtime, served
locally, never committed):

```bash
npm run fetch:models
```

Start the dev server:

```bash
npm run dev
```

Run the full verification pass (typecheck, tests, production build):

```bash
npm run verify
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Typecheck, then production build to `dist/` |
| `npm run typecheck` | TypeScript project-references build, no emit of JS |
| `npm test` | Run the test suite once |
| `npm run test:watch` | Tests in watch mode |
| `npm run verify` | typecheck + test + build |

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — module map, shell strategy, phase plan
- [PORTABLE.md](docs/PORTABLE.md) — portable mode and path resolution
- [STORAGE.md](docs/STORAGE.md) — the storage ceiling and its real constraints
- [SECURITY.md](docs/SECURITY.md) — permissions, secrets, sensor indicators
- [PROVIDERS.md](docs/PROVIDERS.md) — local / cloud / hybrid provider model
- [DEVELOPMENT.md](docs/DEVELOPMENT.md) — conventions, testing, troubleshooting
- [Axum.md](docs/Axum.md) — Axum, the portable companion: boundaries, the shared-package layout, phase plan
- [packages/core/README.md](packages/core/README.md) — `@hx/core`, the primitives Victor and Axum share
- [packages/storage/README.md](packages/storage/README.md) — `@hx/storage`, portable paths, key-value stores and the room-left arithmetic
- [packages/platform/README.md](packages/platform/README.md) — `@hx/platform`, the host boundary and what it will and will not claim
- [packages/settings/README.md](packages/settings/README.md) — `@hx/settings`, field descriptors and a schema-generic manager
- [packages/guardrails/README.md](packages/guardrails/README.md) — `@hx/guardrails`, the standing-rule descriptor and the untrusted-text scanner
- [apps/axum/BROWSER.md](apps/axum/BROWSER.md) — running Axum in a browser, with no drive
- [apps/axum/README.md](apps/axum/README.md) — `@hx/axum-app`, Axum's wiring and the seven-step startup
- [packages/ollama/README.md](packages/ollama/README.md) — `@hx/ollama`, finding a local runtime and telling three failures apart
- [packages/tailnet/README.md](packages/tailnet/README.md) — `@hx/tailnet`, joining a private network without overstating it
- [packages/persona/README.md](packages/persona/README.md) — `@hx/persona`, keeping a voice when the words come from a model
- [packages/axum-persona/README.md](packages/axum-persona/README.md) — `@hx/axum-persona`, who Axum is: the vocabulary and the prompt
- [packages/portable/README.md](packages/portable/README.md) — `@hx/portable`, what was left on a host machine and what may honestly be removed
- [packages/modelfit/README.md](packages/modelfit/README.md) — `@hx/modelfit`, whether a model runs on this machine and which of several should start
- [packages/link/README.md](packages/link/README.md) — `@hx/link`, the Axum↔Victor protocol: signed envelopes, replay window, scopes that default to none

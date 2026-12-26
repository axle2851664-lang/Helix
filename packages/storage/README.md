# `@hx/storage`

Storage primitives shared by Victor and AXUM: portable path algebra, key-value
persistence, and the arithmetic of how much room is left.

## What is in here, and what is not

| In | Out |
| --- | --- |
| `PathManager` — every path derived from one runtime root, with containment enforced | `StorageManager` — Victor's wiring, which reaches into projects, conversations, memory and the knowledge index |
| `KeyValueStore` / `MemoryKeyValueStore` / `IndexedDbStore` | Anything that decides *what* is worth storing |
| `budget.ts` — ceiling, headroom, admission, pressure | The settings screen that shows it |
| `pressure.ts` — when it is safe to clear up after yourself | The categories Victor knows how to clear |
| `volume.ts` — `VolumeStats`, the shape a host reports | The platform adapters that fill it in |

The dividing line is whether the code would mean the same thing to a second
application. `PathManager` would; `StorageManager` would not, because half its
fields are Victor's own subsystems.

## The package does not know whose it is

Three things here used to say "Victor", and each would have shown the wrong
product's name to AXUM's users:

- **Messages.** `PathManager` and `IndexedDbStore` take `appName` and
  interpolate it. It is required, not defaulted: a default is the leak,
  deferred to whichever caller forgets.
- **The database.** `IndexedDbStore` took no arguments and opened a database
  literally named `victor`. Two applications served from one origin would have
  shared one database *and one namespace table* — each listing, overwriting
  and deleting the other's records, with every call reporting success. The
  name is now required. Victor passes `'victor'`, which is the database already
  on users' machines and must not change.
- **The prose.** `BudgetState` carries `appName`, so every sentence derived
  from one budget names one application.

Two tests hold this. `src/core/source-hygiene.test.ts` scans `packages/` for a
hard-coded product name — comments excepted, because explaining a boundary is
not the same as leaking across it. `identity.test.ts` here proves the other
half: that a name a caller supplies actually reaches the sentences a user
reads, so a message cannot pass the scanner by naming nothing at all.

`VictorError` is the one name left, and it is a wart rather than a decision: it
is the error class every package throws, renaming it touches hundreds of call
sites, and a type name is not something a user reads.

## Dependencies

`@hx/core`, for `VictorError`. Nothing else, and nothing from the application.

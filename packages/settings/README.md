# `@hx/settings`

The settings machinery, not the settings.

## The line

A settings key is a product decision. Victor has a camera, gestures, a relay and
a spatial mode; AXUM will not have that list. What both applications need is
identical: declare a field once and get a TypeScript type, a default, runtime
validation of untrusted persisted data, a migration seam, and somewhere for a
screen to read its label from.

So the field descriptors, the coercion rules and the manager are here. Each
application declares its own schema — Victor's is `src/settings/schema.ts` — and
binds its own manager.

## The schema is a parameter, and that is the point

Everything in `validate.ts` takes the schema as an argument. It used to be a
module constant, which is exactly what made the file one application's rather
than shared: a second product would have validated its settings against the
first product's keys and repaired every one of them to a default it had never
declared. `settings.test.ts` pins that with two schemas side by side.

`SettingsManager` is generic over the schema for the same reason `EventBus` is
generic over its event map. Victor binds a subclass:

```ts
export class SettingsManager extends SchemaSettingsManager<SettingsSchema> {}
```

A subclass rather than a type alias, because `SettingsManager` is used both as
a value and as a type annotation across the application. That is what let the
extraction change no call site: `settings.get('theme')` is still checked
against Victor's keys, and `src/settings/SettingsManager.test.ts` — 308 lines
written against Victor's real schema — passed unchanged, which is the proof the
binding is transparent.

## Sections

`BaseField` takes the section vocabulary as a type parameter, defaulting to
`string`. Victor narrows it to its own ten screens, which keeps the compile-time
check that a field is filed under a screen it actually renders. That check is
the only reason the union exists, so it would have been a real loss to flatten
it to `string` in the name of sharing.

## One behaviour change

`coerceSetting` with a key the schema does not define used to fail as
`TypeError: Cannot read properties of undefined (reading 'default')`, from
inside the function. The key type makes that unreachable from a typed call
site, but it is reachable from a cast, from JavaScript, and from a key read off
persisted data by a caller that skipped `validateSettings`. It now throws a
`VictorError` that names the key.

## What stayed in the application

- `src/settings/schema.ts` — Victor's 548 lines of actual settings, plus the
  schema-bound wrappers (`getDefaultSettings()`, `coerceSetting(key, value)`)
  so the call sites inside Victor do not thread the schema through every one.
- `src/settings/SettingsManager.ts` — the binding, which also translates the
  package's `onChanged` callback into `SETTINGS_CHANGED` on Victor's event bus.
  The package takes a callback rather than a bus so that a shared module does
  not oblige both applications' event catalogues to carry one event name.

## Dependencies

`@hx/core` for `VictorError` and `Logger`, `@hx/storage` for `KeyValueStore`.

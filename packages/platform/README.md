# `@hx/platform`

The host boundary: what a browser or a Tauri shell can actually do, reported
rather than assumed.

## Why this is shareable at all

The questions are the same for both applications — how much memory is there,
is there a real filesystem, can this machine render WebGL2, how much room is on
the volume — and so are the answers. Nothing here depends on who is asking.

What is deliberately **not** here is any judgement about what to do with the
answers. `@hx/storage` decides whether a file fits; each application's own AI
layer decides whether a model does. This package only reports.

## Contents

| File | What it is |
| --- | --- |
| `PlatformAdapter.ts` | The interface, plus `PlatformCapabilities` and `HardwareProfile` |
| `BrowserPlatform.ts` | What a browser can genuinely do, and an explicit refusal for the rest |
| `TauriPlatform.ts` | The shell: real volume figures, real memory readings, `detectTauri()` |

## Three honesty rules, held in the shape of the interface

- Capabilities are *reported*, never assumed.
- Anything unavailable says why, so a screen can explain rather than grey out.
- A value the host cannot determine is `null`, never a guess. A fabricated
  "8 GB VRAM" is worse than an honest `null`.

## What moved back out

`TauriPlatform.test.ts` used to assert about `src-tauri/tauri.conf.json` — the
content security policy and the dev server URL. Those assertions are about
*one application's* shell, so they live in `src/platform/shellConfig.test.ts`
now. A shared package reaching up into an application's config directory would
be reaching into the wrong one half the time.

## The name

`BrowserPlatform` and `TauriPlatform` both take a required `appName`, for the
two capability reasons that need a subject. The WebGL2 refusal used to name
Victor features by hand ("the 3D viewer, Spatial Mode and Victor Earth cannot
render") and now says what is true for any caller. `src/core/source-hygiene.test.ts`
fails the build if a product name reappears here outside a comment.

## Dependencies

`@hx/storage`, for `VolumeStats`, which it re-exports. Nothing else.

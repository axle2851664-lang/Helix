# `apps/axum`

AXUM's own wiring. Nothing here is shared with the other assistant — what is
shared lives in `packages/`, and this binds it.

## The seven steps

The brief asks for: detect drive → launch → authenticate → unlock encrypted
profile → load config and memories → start interface and AI engine → close
safely.

What is implemented is six stages, and the missing one is the point.

```
resolve-root → read-config → derive-key → load-profile → start-interface → start-engine
```

**`authenticate` is absent on purpose.** If a passphrase is checked against a
stored hash and the profile is then read, the passphrase is a *gate* — and
anyone holding the drive walks round a gate by reading the files directly. The
only version that means anything is one where the passphrase is the input to the
key derivation and the proof of a correct passphrase is **that the profile
decrypts at all**.

So there is no stage that compares a passphrase to anything, because there is
nothing stored to compare it to. A wrong passphrase surfaces as
`profile-undecryptable`, which is indistinguishable from a damaged profile — and
AXUM says so, because to the cryptography they are the same event.

## Why a sequence and not one long function

AXUM starts on machines it has never seen, from a drive that may be slow,
half-full, or missing a build for the host. Most of the ways it fails are
ordinary and expected, and the user is standing there waiting.

**What it says while starting, and what it says when it cannot finish, is most
of the product.** A thrown error cannot say "I got as far as reading the drive's
configuration, so I know I am AXUM 0.1.0 and I know nothing else about you yet."

## Two properties made structural

### A status may never claim more than the sequence has reached

Before the profile loads, AXUM knows its own name and version and **nothing
whatever** about the person. The interesting failure here is not a crash; it is a
greeting that reads as though the drive had been unlocked when it has not.

`describe()` derives `knowsUser` and `canThinkLocally` from the stage reached
rather than from a sentence written per screen, so a screen cannot overstate it.
`open()` is split from `unlock()` precisely so the unlock screen can carry
AXUM's name and version — the drive's config is non-secret on purpose, because
the only alternative honest unlock screen is a blank one.

### A machine with no engine still starts

This is the easy mistake and the wrong one. A borrowed machine with no build for
its architecture, or too little memory for the smallest model on the drive, is
**not a failed start**. AXUM still holds the profile, still writes notes, still
syncs when it gets home. It simply cannot think locally, and says so — using the
sentence `@hx/modelfit`'s `planForHost` already composes, which explains why.

Treating that as a failure would turn a usable program into a refusal on exactly
the machines the drive exists for.

## Failures are sentences, not codes

Every entry in the failure table is something AXUM can say to someone standing at
a borrowed computer. None says "error", "unknown" or "failed", and a test
asserts that. A newer drive in an older launcher, for instance, is refused rather
than guessed at — guessing a format risks writing a profile the newer launcher
cannot read, which damages the drive rather than merely failing to start.

A wrong passphrase leaves the drive *open*, not shut: `retry()` returns to the
unlock screen rather than to a drive-detection step that already succeeded. It
declines to do so for failures that retrying cannot fix.

## No assumption about where the drive is mounted

The root comes from the running executable's own location and is passed through
unexamined. The same stick is `E:\` on one machine, `/Volumes/AXUM` on the next
and `/run/media/user/AXUM` on the third, and nothing here parses its shape.

## Testing

The sequence is pure; the seven effects that touch a drive, a keyboard, a
filesystem or a GPU are injected. 22 tests, including the fault-injection ones
proving nothing after a failed stage runs.

## Dependencies

`@hx/axum-persona`, `@hx/modelfit`, `@hx/persona`, `@hx/platform`,
`@hx/portable`.

# Victor's voice

ElevenLabs is the voice. When it cannot speak, one on this computer says the
same reply, and he goes back by himself: `src/voice/allowance.ts` decides when.

## The one on this computer

Kokoro-82M, by hexgrad, in the ONNX form published by onnx-community. Apache-2.0,
free, no account, and nothing is sent anywhere. The voice is `bm_george`, one of
its two best-graded British men. `npm run tauri:dev` fetches it if it is not
there, as does `npm run fetch:models`: 165 MB, one pinned version, checked by its
fingerprint.

Words become sounds with the `phonemizer` package. It is Apache-2.0 itself and
has eSpeak NG inside it, which is **GPL-3.0**. That matters only if Victor is
ever given to other people.

It is made in a worker (`kokoro/maker.worker.ts`), so the window is never held
up, and leaves memory five minutes after it was last used. It starts with a call
only when it will be needed: ElevenLabs is resting, or has under 2,000 credits.

If it is not there, will not start, or the computer is too busy, one of the
voices Windows came with says what is left.

He begins when he can finish without stopping (`kokoro/pacing.ts`). Begun as soon
as there was anything to say, he was silent for a second and a half in the middle
of a sentence. Whisper listens in a worker as well: in the window's own thread it
stopped everything for a second each time somebody finished speaking.

## When it is not right on somebody's computer

Settings, "If something is wrong", copies what the computer is, which voice he
has and why, how often the window stopped, and recent errors.

## Several cores

On one core it takes 1.8 seconds to make a second of speech. On four it takes
0.6. A browser allows that only to a page which says it keeps to itself, so
`vite.config.ts` and `src-tauri/tauri.conf.json` both send:

    Cross-Origin-Opener-Policy: same-origin
    Cross-Origin-Embedder-Policy: credentialless

Without them it is made on one, and if that is too slow Windows' voices are used.

## Measured, on a four-core server with no graphics card

| | |
|---|---|
| Half precision (used), 4 cores | 0.59 s for a second of speech |
| Full precision, 4 cores | the same, and twice the download |
| Smallest, 92 MB, 4 cores | 1.6 s: too slow to talk with |
| First sound after they stop talking, once started | 4.4 s |
| The one time it has to be started in the middle of a call | 7 s |

1.4 seconds of that is waiting to be sure they have finished, and one is Whisper
hearing them. What it says was written down by Whisper word for word.

Not measured: how it sounds to a person, and how fast it is on Vice's computer.

## Which voice is used here

**Settings → Voice on this computer.** Fast, a Windows voice, is what it starts
as: George needs about five seconds a sentence on four cores, and that was too
slow to talk to. ElevenLabs still comes first where it has credits. Windows can
add a British voice that is just as fast: Settings, Time & language, Speech, add
English (United Kingdom).

## When George does not speak

Settings → **Voice on this computer** → **Test George**. It walks the whole
chain and says which step failed: the three model files (by asking for their
first bytes, with their sizes, so a download that stopped half way is caught),
the speech runtime beside them, whether this computer can make sound and run a
thread, and then it makes him say a sentence and reports what reached the sound
card. **Copy this** puts the lot on the clipboard.

Two things that used to silence him without a word:

- **His own speed limit.** He switched himself off for ten minutes whenever he
  needed more than 2 seconds of work for a second of speech. A plain four-core
  machine with nothing else running needs about 1.75, so anything else going on
  pushed him over and a Windows voice took the call. The limit is 3.4 now, the
  rest is two minutes, and choosing him in Settings ignores it altogether.
- **A file that stopped downloading.** Present on disk, useless, and reported
  as installed. Sizes are checked now.

Measured here, on four cores with no graphics card: 9.8 s for the first
sentence (which includes loading the 163 MB model) and 4.8 s a sentence after
that, for 2.8 s of speech.

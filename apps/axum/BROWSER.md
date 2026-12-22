# Running AXUM in a browser

```
npm run dev:axum      # development server
npm run build:axum    # production bundle into dist-axum/
```

No stick, no Tauri, no Tailscale account. Open the page, choose a passphrase,
and AXUM is running.

## Verified, not asserted

Driven end to end in a real Chromium against real origin-private storage:

| | |
|---|---|
| Names itself before unlock | `AXUM 0.1.0 — Ready. The profile is locked.` |
| First run asks to *create* | `Choose a passphrase…` |
| Unlock at 600,000 rounds | 236 ms on this machine |
| On disk | `{"version":1,"kdf":"PBKDF2-SHA256","iterations":600000,"salt":…}` |
| Passphrase in the stored file | no |
| After reload asks to *open* | `Passphrase` |
| Wrong passphrase | *"Either the passphrase is wrong or the profile is damaged — from here the two look identical."* |
| Right passphrase after a wrong one | opens |
| Console errors | none |

236 ms is this machine. A phone will be several times slower, and that is the
derivation doing its job rather than a problem to tune away.

## The bug that only showed up by running it

The unlock screen kept offering to *create* a profile that already existed. It
was inferring "first run" from `state.profile === null` — which is true before
**every** unlock, by design, since the profile has not been decrypted yet.

Three passing test suites did not catch it, because each one was right about
its own layer. The fact moved to `DriveConfig.profileExists`, which is the
non-secret pre-unlock layer and the place that genuinely knows. Nobody should
type into a box that means something other than what they think it means.

## What this build is honest about

**"On this computer, in this browser."** That sentence is on the screen, not in
a tooltip. Origin-private storage is not a drive: it does not travel, another
browser on the same machine will not find it, and the browser may clear it to
free space. `navigator.storage.persist()` is a request, and the page reports
what the browser actually answered rather than the fact that it asked.

**No local model.** A page carries no weights and cannot load a 5 GB GGUF. The
engine stage reports that plainly, and the sequence treats it as a working
start rather than a failure — which it is: notes, settings and the profile all
work. Where a local runtime is already on the machine, AXUM can reuse it.

## The passphrase is the whole of the protection

The ciphertext sits in ordinary storage. Anyone with the computer has it.
Reading the file was never the hard part — that is why the passphrase *derives*
the key rather than gating a window, and why the derivation is deliberately
slow.

- **PBKDF2-HMAC-SHA-256 at 600,000 iterations**, OWASP's current figure.
  Argon2id is better and is not in WebCrypto; shipping a WASM build for it is a
  dependency the brief rules out. Naming the trade rather than burying it.
- **The key is never stored** and is derived non-extractable, so it cannot be
  read back out even by this code.
- **A salt is not a key.** The salt and IV sit beside the ciphertext, which is
  correct: they are not secret and are useless alone. A fresh IV every write,
  without exception — reusing one with the same key does not weaken AES-GCM, it
  breaks it.
- **The stored iteration count is authenticated by being an input to the key.**
  Discovered by writing a bad test helper: editing the count in the file does
  not give an attacker a faster crack, it gives them a profile that no longer
  opens. The floor in `vault.ts` covers the other case, where the envelope is
  rebuilt rather than edited.

## Why OPFS rather than a folder you pick

`showDirectoryPicker()` would write to a real folder — closer to the drive
story, and a path to an actual stick later. It is Chromium-only; Safari and
Firefox do not implement it, and the brief names iPhone, Mac and Chromebook in
one sentence. So OPFS is the default and the picker is the upgrade.

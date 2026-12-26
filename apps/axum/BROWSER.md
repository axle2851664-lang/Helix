# Running Axum in a browser

> Served on **port 5174**, fixed. The browser keys Axum's encrypted profile
> to the address it was created on, so a port that moves is a profile that
> vanishes. It refuses to start elsewhere rather than start empty.

```
npm run dev:axum      # development server
npm run build:axum    # production bundle into dist-axum/
```

No stick, no Tauri, no Tailscale account. Open the page, choose a passphrase,
and Axum is running.

## Verified, not asserted

Driven end to end in a real Chromium against real origin-private storage:

| | |
|---|---|
| Names itself before unlock | `Axum 0.1.0 — Ready. The profile is locked.` |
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
work. Where a local runtime is already on the machine, Axum can reuse it.

## Conversations are kept, encrypted, and separate from the profile

Verified in a real browser: two exchanges, reload, re-unlock, reopen.

```
on disk          : index.json, 76c8036d-….json
"ferry" visible  : false      "raining" visible : false
saved list       : "when is the ferry"
reopened turns   : when is the ferry
                   The ferry leaves at 06:40, sir.
                   and the weather
                   It is raining.
after Forget all : conversations []  profile still there: true
```

Note the second turn. The model had actually said *"Absolutely! The ferry
leaves at 06:40, sir."* — what is stored is the **repaired** text, because that
is what Axum said. Keeping the raw reply would let a reload resurrect a
sentence the character layer had already rejected.

### Why they are not in the profile

The split is the one `PROFILE_KEEPS` already draws, and this is the first thing
on the other side of it. The profile is small, bounded, and the thing that
makes Axum itself. A conversation log is **accumulated data**: it grows without
limit, it is what "clear everything out" is actually about, and it is what Exit
wipes. One file holding both would make that distinction unenforceable.

### One file per conversation

In order of how much it matters: a corrupt file loses one conversation instead
of all of them — on a drive pulled out mid-write that is not hypothetical;
deleting one does not mean rewriting the whole history; opening one does not
mean decrypting every one.

### Write ordering, so an interruption leaves the safer state

Save writes the conversation **then** the index; delete removes from the index
**then** the file. Both orders are chosen so that whichever step happens alone
leaves the recoverable state: a conversation the list does not show is
invisible and harmless, while a list row whose file is gone opens onto nothing.

Saving happens after every turn, and the question is written before the model
is even asked, so a question survives a reply that never comes. `beforeunload`
is not relied on — it does not fire reliably on mobile at all.

### What the encryption does not hide

Contents and titles are sealed, including the index. **File count, sizes and
modification times are not**, and cannot be without padding that would cost
more than it buys here. Someone with the computer but not the passphrase can
tell Axum has been used, roughly how much and roughly when — not what about.
That is the honest boundary.

### The key never enters the component tree

The journal needs the profile key, and a secret in React state is a secret in
every dev-tools inspector and every error report that serialises props. The key
stays in the closure where the derivation put it; components receive a
`Journal` that holds it. `onUnlocked` fires only *after* decryption succeeds —
a key that did not open the profile is not one the conversations were sealed
with either.

## It asks every launch, and locks itself

Verified in a browser: unlock, chat, press Lock, and the conversation is off
the screen and the passphrase box is back — asking to *open*, not to create. A
wrong passphrase is refused; the right one brings the conversation back.

**Both keys are inside the sealed profile.** The link key that authenticates
messages to the other assistant and the network key that joins the private
network are fields in the profile ciphertext, so neither exists in readable
form until the passphrase has derived the key. A test writes a profile with
both populated and asserts that nothing resembling either appears anywhere in
storage.

There is no "remember me", and there is no code path that reaches a running
Axum without a passphrase — a test launches three times over the same storage
and checks it each time.

### Locking throws the host away rather than setting a flag

The derived key lives in the host's closure, out of the component tree, so the
only way to stop holding it is to stop holding the closure. Lock rebuilds the
host and the startup sequence, dropping the old pair along with the key and the
journal that wrapped it. A flag would have left the key in memory behind a
boolean, which is a lock only until somebody reads the heap.

### And it locks on its own after fifteen minutes

A drive has a natural end to its session: it gets pulled out. **A browser tab
has none** — left open on a borrowed computer it stays unlocked for days, and
the next person to use the machine is the one who benefits. So the page locks
itself after fifteen minutes with no pointer, keypress or tab switch. That
figure is a default, not a finding.

The watcher only runs while unlocked; arming it on a locked page would be a
timer watching a screen with nothing on it.

### There is no "Start Axum" button any more

There was, and Lock exposed it as pointless: locking landed you on the button
rather than the passphrase box, one press between a person and the thing they
came to do. **Loading the page is plugging the drive in.** Nothing secret is
read by opening — the config is non-secret precisely so the locked screen can
name a version — so there was nothing for a button to guard.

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

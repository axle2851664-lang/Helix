# VICTOR IN THE FIELD

> "I want you to do all of them. Credits is not a problem. Just run them
> all. And I also want you to like run the Linux and the Mac updates. So
> that they could all fit on the same storage, I mean on the same stick.
> And when the stick is plugged in into the computer, it should be able to
> scan out what type of computer it is, like what model, and it should send
> out the model that fits that computer best."

Four or five months. Three workstreams. This is what each one needs, what
is already there, and the four things that cannot work the way they were
described.

---

## THE SHORT VERSION

**Already built, more than expected.** The PC as home base with the phone
reaching it over Tailscale is not a new project: `listen.rs` is a
Tailscale-only listener with a shared key, and pairing, the phone protocol
and the relay watcher all exist. What is missing is the thing you hold in
your hand.

**One decision is now answered.** Cross-device hand-off has been blocked
for weeks on "where does the shared state live". Saying no cloud, the PC
is home base, answers it. That item can move.

**Four things cannot work as described.** They are listed at the bottom.
The important one: a USB stick cannot run anything by being plugged in.

---

## 1. THE PC AS HOME BASE, THE PHONE AS A WINDOW

### What exists

- `listen.rs` - a listener bound to the tailnet only. Three independent
  guards: the peer address must be in Tailscale's 100.64.0.0/10 range,
  checked before a byte of the request is read; a shared key compared in
  constant time; and the command goes through the same orchestrator as the
  chat box, so it gets the same guardrails. No second path with weaker
  rules.
- `tailscale.rs` - finds this machine's own MagicDNS name, so pairing does
  not depend on anyone copying a hostname between apps correctly.
- `src/relay/` - pairing, the wire protocol, readiness, the phone listener
  and the relay watcher, all tested.

### What is missing

The phone end. There is a protocol and nothing that speaks it from a
pocket.

**The recommendation: a web app served by the PC over the tailnet, not a
native app.** It needs no Apple developer account, no App Store review, no
separate codebase, and it works on the phone, a tablet and someone else's
laptop. Over Tailscale it is reachable from anywhere and still never
touches a cloud. The cost is that it cannot put itself on screen when the
phone unlocks - but as already recorded under item 6, no iPhone app can do
that either, so nothing is actually lost by not building one.

### Tailscale goes inside Victor, not beside him

Asked for it built in, and it can be - but not in-process. `libtailscale`,
the obvious route, cannot build for Windows at all: its C shim passes file
descriptors with `recvmsg`/`SCM_RIGHTS`, which Windows has no equivalent
for. tsnet as a bundled helper does work, and was built for Windows to
prove it. Full workings in `docs/TAILSCALE-EMBEDDED.md`.

So there is nothing to install on the PC. The phone still needs the
Tailscale app, which is ordinary and free.

### Needs from you

A Tailscale account, and whether to sign in once interactively or with an
auth key. Nothing connects without it. **Not done without your say-so.**

---

## 2. MEMORY THAT GROWS

### The rule that has to change

`MemoryManager` enforces, deliberately and in writing: *"Nothing is
remembered unless the user asks. There is no code path that turns a
conversation into a memory."*

That is the opposite of learning your routine over months. So it changes -
but carefully, because the rule was not arbitrary. An assistant that
silently accumulates claims about you is one you cannot correct, because
you never find out what it thinks.

### The design

**Observed memories are a separate class, never mixed with what you
said.** The groundwork is already in the types: `MemorySource` has a slot
for it and `confidence` exists so an inferred memory can be "stored at
lower confidence and surfaced differently, rather than being
indistinguishable". Adding `observed` uses that as intended.

- Victor proposes what he has noticed. You confirm, correct or bin it.
- Every observed memory shows what it was inferred from, and when.
- A screen that lists them, so "what does Victor think he knows about me"
  has an answer you can read in one place.
- Anything that looks like a credential is refused, as now.

### The part that does not scale

Search is literal keyword scoring - no model, works offline, which was the
right call for a few dozen memories typed by hand. Over months it degrades:
"what do I usually do on Tuesdays" does not share keywords with "gym at
7pm, Tue/Thu". Semantic search needs embeddings. **Mistral has an
embeddings endpoint and your key already works**, so this costs nothing new
- but it means memory search reaches the network, and the offline guarantee
goes with it. Suggested: embeddings when online, keyword scoring when not.

### Needs from you

Nothing to install. One decision, at the bottom.

---

## 3. ONE STICK, THREE OPERATING SYSTEMS

### What exists

`portable.rs` already copies Victor to a removable disk, and refuses three
things structurally rather than by checking: it will only write to a disk
the OS reports as removable, only inside one `Victor` folder, and it has no
access to the token file at all - not a rule it enforces, a capability it
does not have.

What it copies today is data, not a runnable Victor, and it is
Windows-shaped.

### What gets built

- A layout holding three builds - Windows, macOS, Linux - plus one shared
  data folder, so your memory and settings follow you rather than being
  three separate Victors.
- A launcher that reads the machine - OS, architecture, model, how much
  memory it has - and starts the build that fits.
- Model choice follows the same reading: a 16GB laptop and a workstation
  should not be told to run the same local model. Note this is the one
  place Ollama still earns its keep, since a borrowed machine has no
  Mistral key.

### Needs from you

A decision about the Mac build. See below.

---

## THE FOUR THINGS THAT DO NOT WORK AS DESCRIBED

**1. A stick cannot run itself when plugged in.** Windows disabled AutoRun
for removable drives in 2011, after Conficker spread by exactly that
mechanism. macOS never had it. Linux desktops mount but do not execute.
This is not a limitation to engineer around - it is a security fix, and
anything that defeated it would be malware by definition. What is possible:
you plug in the stick, it opens as a folder, you double-click one thing.
Everything after that double-click is automatic, including reading the
machine and picking the model. **Victor will not pretend otherwise**, per
your own rule about faked USB detection.

**2. A Mac build cannot be produced from Windows or Linux.** Apple's SDK
and code signing require macOS. Either it gets built on a Mac, or on a
hosted macOS runner, which costs money for a private repository. Without
one of those the stick holds two builds, not three.

**3. An unsigned app warns on every machine it touches.** macOS Gatekeeper
and Windows SmartScreen both stop an unsigned binary from a stick. Signing
certificates cost money yearly. Without them, Victor runs, but every
borrowed machine shows a scary dialog first.

**4. The phone cannot launch Victor on its own.** Unchanged from item 6,
and the reason the web app is the better answer than a native one.

---

## ORDER

1. **Observed memory** - needs nothing from you, is the "completely smart"
   half, and every month it runs makes it more valuable. Starting now.
2. **The stick launcher and the machine reader** - self-contained, and the
   Windows and Linux halves need no decision from you.
3. **The phone web app over the tailnet** - once Tailscale is installed.
4. **The Mac build** - once there is a way to produce one.

## WHAT IS NEEDED FROM YOU

- Tailscale on the PC and the phone, free account. Say when.
- The Mac build: a Mac you can borrow, a paid runner, or leave macOS off
  the stick.
- Observed memory: how forward should Victor be? Propose what he notices
  and wait for a yes, or keep it quietly at low confidence and show you the
  list when you ask.

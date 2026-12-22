# TAILSCALE INSIDE VICTOR

> "I want it built into Victor."

Meaning: Victor joins the private network by himself, with no separate
Tailscale install on the PC, so AXUM on any computer and the phone can
reach him at home.

**It can be done, but not the way it is usually described.** The obvious
route does not work on Windows, and that was established by trying it
rather than by reading about it.

---

## WHAT WAS TRIED, AND WHAT HAPPENED

### Route 1: embed the library in the Rust shell. Does not work.

Tailscale publishes `libtailscale`, a C library wrapping tsnet, and there
are Rust bindings on crates.io (`libtailscale` 0.2.2, `libtailscale-sys`).
In-process, no extra executable: exactly the shape "built in" suggests.

Cross-compiled for Windows, it fails:

```
tailscale.c:5:10: fatal error: sys/socket.h: No such file or directory
```

That is not a missing include path. The library's C shim hands sockets
from Go to C by passing file descriptors over a Unix domain socket, using
`recvmsg` with `SCM_RIGHTS` ancillary data:

```c
if (recvmsg(ld, &msg, 0) == -1) { ... }
struct cmsghdr* cmsg = CMSG_FIRSTHDR(&msg);
```

Windows has no `sys/socket.h`, no `cmsghdr`, and no file-descriptor
passing. This is the mechanism the library is built around, not a detail
at its edge, so there is no small patch. The Go half cross-compiles fine;
the C wrapper is POSIX-only.

### Route 2: a tsnet helper, bundled inside Victor. Works.

tsnet itself is pure Go and cross-compiles to Windows with no C compiler
involved at all:

```
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build
→ victor-link.exe, 33 MB, built clean
```

Victor ships that binary inside himself and starts it. It joins the
tailnet and forwards to the listener in `listen.rs` that already exists.

**From the user's side this is identical to "built in".** Nothing to
install, nothing to sign into separately, no second icon, no service. It
is one more file inside Victor's own folder, started and stopped with him.

### Route 3: a pure-Rust Tailscale. Not viable.

Two crates exist. Both describe themselves as work-in-progress
implementations. This is the thing holding the private link to a home
machine; it is not where to take that bet.

---

## WHAT IT COSTS

**About 33 MB on Victor's size.** tsnet links most of Tailscale. That is
real but not alarming on a PC, and it matters more for the USB stick,
where the same binary would be needed for each operating system on it.

**A Tailscale account, and one sign-in.** Unavoidable and not something
any amount of engineering removes: a private network needs an identity
service to decide which machines are yours. The free tier covers this
comfortably - it allows far more devices than are in play here.

What the sign-in looks like depends on a choice:

- **Interactive, once.** Victor shows a link, it is opened, the account
  approves the machine. Nothing secret is stored by Victor. Has to be
  redone if the machine's state is wiped.
- **An auth key.** Generated once in the Tailscale admin console and
  pasted into Victor, which stores it in the vault with the other keys.
  Unattended, survives a reset, and is a credential to look after.

Interactive is the recommendation: it stores no secret, and this is a
machine that sits at home and is set up once.

---

## WHAT IS ALREADY DONE

More than this needs, which is why the finding above is the main thing
missing rather than the code:

- `listen.rs` - listens on the tailnet only. The peer address must be in
  Tailscale's `100.64.0.0/10` range, checked before a byte of the request
  is read; a shared key is compared in constant time; and the command goes
  through the same orchestrator and guardrails as the chat box.
- `tailscale.rs` - reads this machine's MagicDNS name for pairing.
- `src/relay/` - pairing, the wire protocol, readiness, the phone
  listener, the relay watcher.

The helper replaces the assumption that a Tailscale install put the
machine on the network. Everything downstream of that stays as it is.

---

## WHAT WAS THEN BUILT

The helper exists: `sidecar/victor-link/main.go`, cross-compiled to a
33 MB `victor-link.exe` and run here to watch its states.

It turned out not to need the account to be *written*, only to be
finished. Interactive sign-in stores no secret and needs no decision in
advance, so it is the only mode implemented: there is no code anywhere
in this that reads, stores or passes an auth key. If an unattended key
is ever wanted, that is an addition, not a setting that was left off.

**The helper does the peer check now, and it is a stronger one.**
`listen.rs` refuses any peer outside `100.64.0.0/10`, which is what
keeps it unreachable from a coffee-shop network. Forwarded through the
helper, every remote peer would arrive from `127.0.0.1` and sail past
that check - so the helper asks Tailscale who the peer actually is and
refuses anyone outside your own tailnet, including a node shared in from
someone else's account. It refuses when it cannot tell, which is the one
case where failing open would turn the guard into decoration.

This does mean anything already on the machine can reach the loopback
port and needs only the shared key. That was true before the helper too
- `listen.rs` has always allowed this machine - so it is not a
regression, but it is the reason the key still carries real weight.

Victor stops the helper when he quits, and only then: closing the window
to the dock leaves Victor running, so his link stays up too.

## WHAT IS STILL UNPROVEN

**It has never reached a real tailnet.** This shell cannot reach
`controlplane.tailscale.com`, so what was verified is that the program
builds for Windows, starts, reports its states as readable JSON, and
says plainly when it cannot reach Tailscale - a gap found by running it:
it sat silent on "starting" for as long as it was left, which on a PC
behind a firewall would tell the person nothing at all.

What remains for the first real run: a Tailscale account, approving the
machine once, and confirming the phone can reach Victor through it.

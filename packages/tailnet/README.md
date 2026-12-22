# `@hx/tailnet`

Joining a private network from a drive, without overstating it.

Transport only. What travels over the connection is `@hx/link`'s business and
stays separate — that package is pure and testable without a network, and this
is the part that cannot be.

## ⚠️ Not yet verified against a real tailnet

**No connection has ever been made with this code.** There is no Tailscale
account, no auth key, and no second machine in this container. The protocol, the
state machine and the helper all compile and are tested against a fake helper,
and that is all that can honestly be said.

The brief's rule applies to this package more than any other: *do not fabricate
successful transfers or claim that the two systems are connected until a real,
authenticated connection has been implemented and tested.* It is implemented. It
is not tested against a real network, and nothing here should be read as saying
it is.

## Being on a network is not being able to reach the other side

This is the whole reason the package exists, and merging the two is the exact
failure the brief forbids.

A node can be fully up on the tailnet while the other assistant's machine is
asleep, offline, or simply not running it. **"My node is up" is a fact this
process can establish alone. "The other side answered" is a fact only the other
side can establish**, and no amount of local success implies it.

So there are two states and no single boolean that merges them:

| | What it means | Who can establish it |
|---|---|---|
| `NodeState` | this node's own position on the network | this process |
| `PeerReachability` | whether the other side answered | only the other side |

A caller that wants to say "connected" has to say which it means. `notePeer()`
refuses a verdict while the node is down, and a clean stop clears `answered` —
a stale "answered" outliving the connection that earned it is the same lie
arriving later.

`unknown` is the honest default and **is not a synonym for unreachable**. Before
anything has been sent there is nothing to know, and calling that "offline"
would be as wrong as calling it "online".

## Three corrections to the approved plan

### 1. Revoking the key is the remedy for a lost drive; removing the device is not

The plan said: remove the device in Tailscale, and the key then stops working.
Both halves are the wrong way round.

Tailscale's [auth keys documentation](https://tailscale.com/docs/features/access-control/auth-keys)
is explicit that revoking a key blocks only *future* use and leaves existing
nodes alone — and conversely, deleting a node does nothing to the key that
enrolled it. **Whoever has the drive can enrol again.**

The key is the thing stored on the drive, so revoking the key is the mechanism.
And because this design keeps no node state on the drive, there is usually no
device to remove between sessions at all: the ephemeral node is reaped once it
goes offline. The step named as the remedy is the one that does nothing; the one
that does the work was described as a side effect.

This is in `LOST_DRIVE_REMEDY` rather than in a comment, so it reaches a screen.

### 2. Ephemeral nodes and persistent state pull in opposite directions

tsnet persists node state and **ignores the auth key whenever it finds existing
state** — the [tsnet docs](https://pkg.go.dev/tailscale.com/tsnet) say the key is
ignored unless `TSNET_FORCE_LOGIN=1`. Persisting state on the drive would mean
the same node re-enrolling every session and sitting in the device list between
sessions, which is the opposite of "nothing stays in the device list".

So the helper writes state to a **fresh temporary directory each run** and
removes it on exit. Which makes it host residue — and that is the composition
point: the helper emits the path as its very first line, *before* it has tried
the network, so the caller records it in `@hx/portable`'s residue ledger and can
clean it up even when the helper is killed rather than exiting.

### 3. The bundled helper is about 20 MB per target, not 33

Measured by building it, not estimated:

| Target | Size |
|---|---|
| `windows/amd64` | 21.9 MB |
| `windows/arm64` | 20.0 MB |
| `darwin/arm64` | 20.0 MB |
| `darwin/amd64` | 21.5 MB |
| `linux/amd64` | 21.7 MB |

About 105 MB for all five — roughly half a percent of the 20 GB drive budget,
against the 10.3 GB already committed.

Worth noting: **`windows/arm64` builds without complaint.** The Windows-on-ARM
gap recorded earlier is in the Tauri desktop build, not the network helper.

## Why a separate process, and why stdio

`libtailscale`, the C library that would let this be linked in directly, is
effectively Unix-only. Its API hands connections to the caller as file
descriptors passed over a Unix socket with `SCM_RIGHTS`, and Windows has neither
`socketpair(2)` nor ancillary data on its `AF_UNIX` implementation — see
[tailscale/tailscale#7649](https://github.com/tailscale/tailscale/issues/7649).
The gap is structural rather than an unfinished port, so a bundled pure-Go
`tsnet` helper is the version that works on all three desktop systems. (A
relayed claim, verified before building on it, since it decides the architecture.)

**The auth key goes on stdin and never into the arguments.** On a borrowed
computer the process list is readable by every other user on the machine, so a
key in `argv` is a key handed to anyone with a terminal — and a key on a drive
that gets plugged into other people's machines is precisely the key that must
not be. A local TCP port would be worse again, since any process on the host
could connect to it. A test asserts the key never reaches `spawn`.

## What it will not believe

- An `up` event carrying **no address** is not up. Believing it would put the
  caller on a network it has no address on, and every send would then fail for a
  reason the status had already denied.
- A line it cannot parse is ignored rather than reported as a network fault.
  Both ends of this protocol are ours; an unreadable line is a bug to find in
  testing, not an event to show a user.
- An unrecognised error reason names **both** likely causes rather than guessing
  one, because Tailscale's error text is not a contract and will change.

## Still needed from the user

An account, an ephemeral auth key, and a first real connection. None of it can
be done from here.

## Dependencies

None.

# `@hx/portable`

Running from a drive that is not the machine's own: what was left behind, and
what can honestly be removed.

## The request, and the half of it that was already solved

*Press Exit, have it clean up in ten seconds or less, then pull the drive out.*

The impossible half was solved by the person asking. A program cannot clean up
**after** its drive is removed, because the program is on the drive. Cleanup
happens on the way out, before removal — which is exactly what they described.

## A ledger, not a sweep

**Artifacts are recorded when they are created, never discovered at exit.**

Discovering what to delete by looking around a stranger's machine means
guessing, and a guess that deletes is the worst kind of guess there is. If it
was not recorded, it is not removed. The cost of that rule is that an unrecorded
file survives; the cost of the alternative is deleting someone else's data from
their own computer, which is not a trade worth making.

The ledger lives **on the drive**, not the host, for the case that matters
most: the drive pulled out without Exit, or the power lost. The host then still
holds whatever was there and nothing on the host knows it. A ledger on the
drive lets the next run on that machine finish the job.

Its limit, stated rather than hidden: **if that machine is never used again,
what is on it stays.** A drive cannot reach a computer it is not plugged into,
and a design claiming otherwise would be lying.

## "Leaves no trace" is not the claim

The claim is narrower and it is kept: the application removes **its own** data.
It does not pretend the machine has no memory of it having run.

Operating systems record that a program ran — prefetch entries, registry usage
counters, event-log lines, the record of a drive having been attached. Those
are never touched, for two reasons, the second being the stronger:

1. A user-level program has no business rewriting the system's own logs.
2. **A program that erased the evidence of its own execution would be behaving
   exactly as malware behaves**, and would be detected as such.

The brief is explicit that the operating system is not to be interfered with,
and this is where that rule bites. `os-record` is therefore a category rather
than an exception, so every caller has to account for it — and such entries stay
*in* the cleanup plan, with their reason, rather than being quietly omitted. A
person who asks what is being deleted gets the full answer, including the part
that is not.

## The ten seconds can be kept, by design rather than luck

Nothing large is written to the host in the first place: the web view's data
folder is pointed at the drive. What remains is caches and scratch measured in
megabytes, and deleting megabytes is instant on any disk made this century.

Where that redirection has not happened — an older build, or a host that
refused it — the figure is gigabytes and the promise breaks. So `estimateCleanup`
answers **from the plan** rather than asserting, using a deliberately
pessimistic 20 MB/s (slower than any internal disk, about right for a tired
USB 2 stick). Being wrong in that direction costs a cautious message; being
wrong in the other costs a countdown that reaches zero while files are still
going.

## Safe to remove ≠ cleanup finished

Two conditions, and the second is the one people forget: the host must be
clean, **and** the drive's own writes must be flushed with every handle closed.

An open handle is precisely why a computer refuses to eject, and refusing to
eject is why a person pulls the drive out anyway — which is how a profile gets
corrupted. So an unfinished write outranks an unclean host in the message,
because it is the one that costs data.

## The exit handoff: send home, *then* delete

The other half of the request: on Exit, push everything accumulated to the home
machine, then wipe the drive's copy, so nothing builds up on a drive that also
has to hold the models.

`handoff.ts` is one rule, and it is the rule the request does not state because
nobody thinks to: **nothing is deleted until its arrival has been
acknowledged.**

Send-then-delete is one network failure away from destroying the user's data,
and that failure is the normal case rather than an exotic one — a borrowed
computer with no route home, or the home machine switched off, is exactly where
a travelling drive spends its time. So `sent` and `acknowledged` are separate
states, and only the second permits deletion. Collapsing them is precisely the
fabricated success the brief forbids.

There is no `markAcknowledged` that takes the sender's word, because the
sender's word is what is not evidence here. A receipt for something never sent
is ignored — that is a bug or a forgery, and either way not a reason to delete
someone's only copy. A failed item cannot be rescued by a late receipt either;
the honest route is to send it again.

`wipeable()` is the function that would have to be wrong for data to be lost,
so it is three lines, and a test asserts that **exactly one** of the four
states permits deletion, by enumerating all of them.

The ledger has no method that deletes. It reports what is safe to delete and
the caller acts, which keeps the dangerous operation in one place.

### What the user is told

Never "synced" when it is not. Three sentences for three situations: everything
home and clearing; *N* of *M* sent with the rest staying on the drive; or the
home machine unreachable, nothing cleared, everything stays and goes next time.
A person who reads the third and unplugs has lost nothing. A person who read
"done" would have.

### Where "delete all its data" stops

Short of the data that makes the application itself — preferences, the persona,
the key that authenticates the link. Wiping those would reset it to a stranger
on every use, which is not what anyone means by clearing out logs.

The distinction is **accumulated** data (logs, history, notes — unbounded, and
what the request is actually about) against the **profile** (small, bounded,
and the thing that makes it itself). Only the first is handed off and cleared.

There is also a cap, because the observation behind the request was that logs
eat room on a drive that must also hold models: 256 MB, which is 2.4% of the
drive's 10.3 GB use. A cap turns that from a thing to remember into a thing
that cannot happen.

## Nothing here deletes anything

This package decides and reports; the host adapter acts. That split is what
lets every decision above be tested without a filesystem to ruin.

## Dependencies

None.

# `@hx/modelfit`

Will this model run on this machine, and which of several should start.

Two questions, one package, because the second is built out of the first.

## The question that was asked, and the one that got answered

The brief was: *scan what type of computer it is, and send out the model that
fits that computer best.*

The first half of that sentence is a trap, and it is worth naming rather than
quietly working around. **What a machine *is* predicts almost nothing about
what it can run.** The five largest PC makers each sell machines from four
gigabytes of memory to a hundred and twenty-eight. Two laptops with the same
badge, the same line and the same year can differ eightfold in the only number
that matters here. A lookup table keyed on make and model would be wrong the
week a new one ships, and could not be corrected from a drive that is offline.

So the choice is made on the specifications actually measured — free memory
first, then total memory, then the instruction set — and never on a name.

There is exactly one place the machine's identity does matter, and it is about
the **binary** rather than the model: an Apple Silicon Mac and an Intel Mac need
different builds. That is a real architectural fact, not a brand, and
`buildFor` handles it.

## Free memory, not total

This is the correction the package was rebuilt around, and it came from a real
failure. A 7B model assessed as "tight" on a 7.8 GB machine ran at **0.2 tokens
per second** because it was swapping. The machine had 7.8 GB; it had 2.3 GB
free, and five to seven gigabytes were already spoken for by the operating
system, its services and a browser — with nothing open that the user would
think of as open.

Hence two separate questions, and the distinction between them is the most
load-bearing thing here:

- **`will-not-fit`** — the machine does not have the memory at all. Closing
  things will not help. A fact about the hardware; it does not change.
- **`not-right-now`** — the memory exists but is currently in use. A fact about
  this moment. It will be different in a minute and must never be treated as
  permanent.

Collapsing these is not a cosmetic error. Taken at the wrong second, free
memory on that machine read 1.1 GB, and on that basis every installed model was
marked unavailable — which would have left the assistant unable to speak for
the rest of the session because of a momentary spike, with two perfectly
serviceable models sitting on the disk.

And the other way round: telling someone to close applications when it would
not help is worse than saying nothing, because they will do it and it will not
work.

## `tight` is a yes

A model assessed as tight runs; it runs with less headroom than one would like.
`selectModel` accepts it, because a drive carrying a larger model carries it in
order to use it, and stepping a machine down to the smaller one for want of a
margin wastes the reason the larger one is there.

`not-right-now` is not accepted. Starting a model into memory that is spoken
for is how a machine appears to hang.

## Measured sizes beat estimates

`estimateResidentBytes` prefers a real file size over an arithmetic guess from
the parameter count, and a declared catalogue is the one place a real size is
available *before* loading anything. That is most of why `DriveCatalogue`
exists rather than discovering what is on the drive by trying it: a drive that
found out by loading would spend minutes and gigabytes learning what it could
have been told.

`largestComfortableModel` is the other function and answers a different
question — what size of model *would* suit this machine, for recommending a
download. Both are wanted. Collapsing them would lose the measured figure,
which is the better one wherever it exists.

## `unknown` is a real answer

Returned whenever the machine cannot be measured or the model cannot be read.
Claiming a model fits on the strength of a guess is the failure this package
exists to prevent, and the figures here are either derived from measurements or
reported as unknown. There is no "probably fine".

One instance is worth its own note: a page on a Mac **cannot** tell Apple
Silicon from Intel. Safari reports an Intel platform string on Apple Silicon
deliberately, to resist fingerprinting. So `cpuArchitecture` comes back
`unknown` there, a universal build is offered because it is correct either way,
and a single-architecture build is refused rather than guessed. Guessing wrong
means either a binary that will not start or one running under emulation at a
fraction of the speed, with nothing on screen to explain why.

## Nothing here touches a model

No loading, no downloading, no runtime. It is arithmetic over a hardware
profile and a declared catalogue, which is what makes it testable without a
machine of each kind to hand — and why the tests can assert what a 4 GB
netbook, a busy 16 GB laptop and a 32 GB desktop each get.

## Dependencies

`@hx/platform`, for the hardware profile. Nothing else.

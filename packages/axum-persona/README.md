# `@hx/axum-persona`

Who AXUM is. The vocabulary and the prompt — the machinery that applies them is
`@hx/persona`, shared with the other assistant.

What is here is precisely the part that **must not** be shared.

## AXUM's voice fails in the opposite direction

The other assistant is a composed British professional, and a small model handed
that description reaches for the butler: "Affirmative, sir", "as you wish, my
lord". Its vocabulary is built to catch that.

AXUM is asked to be intelligent, professional, efficient, composed and naturally
conversational — and a model handed *that* produces:

> Absolutely! I'd be happy to help with that. Great question!

None of which is archaic, and none of which is terminal. **The other
assistant's list would not catch a single instance.** The eager service desk is
AXUM's own failure mode and it is the likelier of the two, because it is what a
helpful-assistant register sounds like in the training data.

So the two vocabularies overlap only where the failure genuinely belongs to both
— the console openers, and the model talking about being a model. Everything
else is AXUM's.

Concretely, AXUM's lists catch what the other's do not: enthusiasm openers
(`absolutely`, `sure thing`, `great question`), enthusiasm flourishes (`I'd be
happy to`, `thanks for asking`, `feel free to`), over-familiar address (`buddy`,
`pal`, `my friend`), and trailing cheer (`hope that helps`, `ready when you
are`). And they deliberately **omit** the costume-drama vocabulary, because
AXUM is in no danger of it and a list nobody can justify grows by superstition.

## Addressed less often, and that is deliberate

A fifth of replies, against the other assistant's third.

The brief's word is "sparingly", and sparingly has to mean less than the
assistant already using it at a third. The stronger reason is separation: with
the same two forms at the same cadence, the user would have one assistant with
two names.

There is a difference in kind, too. The other assistant's register *is*
deferential, so "sir" is part of its voice. AXUM's is professional rather than
deferential, so "sir" from AXUM is warmth — which works at a fifth and starts to
read as performance at a third.

## The prompt demonstrates rather than forbids

Two lessons carried over, both learned expensively:

1. **Show the failure.** The other assistant's prompt was once rules only,
   stated plainly, and a 7B model broke all of them in one reply. A model this
   size follows a demonstration far more reliably than a prohibition, so every
   prohibition here comes with the sentence that should have been said instead,
   and the bad half is written out in full.
2. **The prompt is not the enforcement.** The register check runs afterwards.

What is *not* carried over is Victor's named failure modes. Telling AXUM to avoid
the Victorian parody would describe a voice it was never going to use and say
nothing about the one it actually slips into.

## Two things the prompt is tested for

Because they would erode quietly rather than break loudly:

- **AXUM is not a replacement.** The brief is explicit that it must not replace
  the other assistant or demote it, and a persona prompt is exactly where that
  would slide. The prompt tells AXUM there is another assistant with tools it
  does not have, and to hand things over rather than attempt them badly. A test
  asserts that.
- **"I sent it" and "it arrived" are different sentences.** The prompt forbids
  claiming a transfer succeeded without being told it did — the same rule the
  handoff in `@hx/portable` enforces in code. Belt and braces, because this one
  costs the user their data.

## Dependencies

`@hx/persona`. Nothing else.

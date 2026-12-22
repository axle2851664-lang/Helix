# `@hx/persona`

Keeping a voice, when the words come from a model.

## The thing this exists to say

**A prompt is a request, and a small model is free to decline it.**

That is not a theory. An earlier version of one assistant's persona prompt
stated every relevant rule plainly — no terminal register, no archaic address,
address the user about a third of the time and never twice in a reply. Given it
in full, `qwen2.5:7b` answered a plain greeting with:

> Affirmative, sir. Ready to assist.

Every rule, broken at once, in six words. A 3B follows a persona instruction
less reliably still.

So the register is **checked in code as well as asked for in the prompt**. The
prompt is still worth writing; it is simply not the enforcement.

## The line this never crosses

Deletion and fixed substitution from a closed set. **It never adds a claim, a
fact, a number, or a sentence of its own.**

Removing "Affirmative," from the front of a reply changes how an assistant
sounds. Writing a new sentence would change what it *said*, and that is the one
thing a personality layer must never do.

And when a repair would leave nothing behind, the original is kept. A reply
consisting only of "Acknowledged." is entirely fault, but returning an empty
string turns a bad answer into no answer, which is worse.

## Why the vocabulary is a required parameter

Two assistants share this machinery and must not share a character. The
mechanism — strip an opener, collapse a repeated address, drop a trailing offer
of service, never empty the reply — is the same for any voice.

*Which* phrases count as wrong is the entire difference between one character
and another, and the failure modes genuinely diverge:

| Assistant | Described as | Fails toward |
|---|---|---|
| One | a composed British professional | the console, and the costume-drama butler |
| The other | professional, efficient, conversational | the cheerful service desk |

"Absolutely! I'd be happy to help!" is neither archaic nor terminal. One
assistant's list would not catch a single instance of the other's problem. A
default vocabulary would therefore be one character leaking into the other —
the exact failure the shared packages exist to prevent — so there are no
defaults, anywhere, and a missing field is a compile error.

## The address cadence is part of a character

`AddressWindow` enforces a target rate over a rolling window, because a rule
applied by feel drifts — and because a model *given the rate in words* used the
address in five replies out of six.

Two details that are the whole of why it works:

- **Alternation, not randomness.** Random choice produces runs, and the same
  form three times running reads as a tic. Strict alternation is the simplest
  thing that never does that, and being deterministic it keeps tests
  predictable.
- **Never twice in succession, checked before the rate.** At a high target rate
  the arithmetic alone would permit a run, which is exactly the effect being
  avoided.

The rate is a constructor argument, not a constant, for a reason beyond
configurability: **if two assistants address the user at the same cadence with
the same two words, the user has one assistant with two names.** The rate is one
of the few levers that separates them in ordinary conversation.

## Tested against a vocabulary belonging to nobody

The suite here uses a fixture vocabulary from no real assistant, on purpose.
Testing the mechanism through a real character's list would make this suite fail
whenever that character changed its mind about a phrase, which is not what it is
checking.

## Dependencies

None.

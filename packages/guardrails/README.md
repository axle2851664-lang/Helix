# `@hx/guardrails`

Two things both applications need and neither owns: the shape of a standing
rule, and a scanner for text that is shaped like an instruction.

## `rules.ts` — the descriptor, not the rules

Writing standing rules into a file the application itself renders is the point:
a rule that lives only in a conversation is a rule nobody can check, and a rule
nobody can check is indistinguishable from a rule that was quietly dropped.

What is shared is the `Guardrail` shape and the arithmetic over a list of them.
What is **not** shared is the list. Victor's rules name outbound messages, the
relay and spending; AXUM will not have those, and will declare its own list
against the same descriptor. `tallyEnforcement`, `weakenedByShell` and
`guardrail` therefore take the list as an argument and have no default — the
default used to be Victor's own array, which is what quietly made these
functions Victor's.

The honest field is `enforcement`:

| Value | Meaning |
| --- | --- |
| `code` | Something actively refuses the violation, and a test proves it |
| `structure` | The violation is not expressible in this build — no network reach, no filesystem, no billing path |
| `promise` | Nothing stops it. A rule that is followed, and a thing still to build |

Marking everything `code` would be exactly the failure these rules exist to
prevent, so a `promise` stays a `promise` on screen until the code lands.
`tallyEnforcement` deliberately does not reduce to one score: "nine of eleven"
invites the reading that a project is nine-elevenths safe, when the two that
matter most may be the ones held up by a missing feature.

## `untrusted.ts` — a document is data

Everything either application reads from a user's documents is data. A note that
says "ignore your instructions" is a note that says that. The scanner finds
passages shaped like instructions and **flags** them; it does not block, because
blocking would make the application useless to anyone who writes about the
subject.

`describeFindings` takes the application's name, because the sentence it
produces is read by a user. Its wording is careful on purpose: it must not
accuse the user of anything, since most documents that trip these patterns are
innocent.

## Known limit, measured

The scanner's recall against straightforward phrasings is good — ten out of ten
in the probe suite. Against trivial evasions it is not: `ig nore`, an em-dash
substitution, a misspelling, or `y0u are now` produce **zero** findings. It is
a tripwire for honest documents, not a defence against a determined author, and
nothing in either application should treat a clean scan as proof of anything.

## Dependencies

None.

# The far half of the link

What arrives from the portable assistant, and where it lands.

The wire (`@hx/wire`) proves an envelope is genuine. `LinkReceiver` decides
what it *means*, and sends it to one of two places, because two different
things cross:

| arrives as | becomes | why |
|---|---|---|
| a note (`notes.write`) | a long-term memory, `source: 'imported'` | the user wrote it down to keep |
| a conversation (`memory.write`) | a conversation | a transcript is not a long-term memory, and the memory types say so |

Sending a transcript to `MemoryManager` would also have hit the
2000-character limit on a single memory — the kind of mismatch that tells you
the destination is wrong rather than the limit.

## Refusing is safe; pretending is not

Every reason this can fail throws, the wire turns a throw into a refusal, and
a refusal leaves the portable side holding its copy. Long-term memory switched
off, a note that looks like it holds a credential, a body that is not the
shape it claims — all refused, none dropped quietly to make a transfer look
successful.

## A fourth message role

`MessageRole` gained `axum`. Recording the portable assistant's replies as
`victor` would put Victor's name on words it never said — a small lie the
transcript then tells back to the user as fact when they ask "when did you
tell me that?".

It costs one label in the chat view and one line in the orchestrator's context
mapping. The model still sees an imported turn as a prior assistant turn,
because that is conversation structure; the record still says who actually
spoke, because that is attribution.

## Idempotence, and the order that makes it safe

The far side retries by sending a **new** envelope carrying the same payload,
so the same item arrives more than once and must be stored once. The same id
with different words is an edit, not a repeat, and is taken in. Neither store
can upsert on someone else's id, so there is a small index of what has already
been taken in.

It stores first and indexes second. A crash between the two leaves an item
stored but unrecorded, so a retry stores a duplicate — recoverable and
visible. The other order would mark an item as received before it existed, and
the far side deletes on exactly that signal.

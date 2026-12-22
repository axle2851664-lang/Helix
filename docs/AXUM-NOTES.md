# NOTES BETWEEN AXUM AND VICTOR

> "I want Aksum to be the one that shares notes with Victor, while Victor
> does not share anything with Aksum. Unless specific things that I ask."

One way, by default and by construction. This is Victor's half; AXUM's
half has to agree with the format below.

## THE DIRECTION IS THE DESIGN

AXUM sends its notes to Victor every time it is used. Victor sends back
only the notes tagged by hand, and nothing else.

That asymmetry is the safe direction and it is worth saying why, because
"sync" usually means both ways and somebody will eventually try to make it
symmetrical for tidiness. Victor's machine holds mail, a calendar,
long-term memory and keys. AXUM lives on a stick that gets plugged into
borrowed computers. A sync that ran both ways by default would quietly
turn the stick into a copy of the most sensitive of those, and the day it
is lost is the day that matters.

## WHAT AXUM SENDS

```json
{
  "id": "axum-7f3c",
  "title": "Ferry times",
  "content": "Leaves 06:40 from the north quay.",
  "updatedAt": 1766371200000,
  "tags": ["travel"]
}
```

- `id` - AXUM's own identifier, and it must be **stable across syncs**.
  It is the only thing that tells a repeat from a new note. An id that
  changes each time turns every sync into a pile of duplicates.
- `updatedAt` - epoch milliseconds. Used only to tell an edit from a
  repeat; Victor does not trust it for anything else.
- `title` and `tags` are optional.

Sent as a batch. The envelope around it - signing, the replay window,
scopes - is the link protocol's business, not this format's.

## WHAT VICTOR DOES WITH IT

| Case | What happens |
|---|---|
| Unseen `id` | Written as a new note, source `axum` |
| Seen, `updatedAt` newer | The existing note is updated |
| Seen, `updatedAt` same or older | Skipped |
| Seen, but deleted here | Skipped, and stays deleted |
| Looks like a credential | Refused, not stored, content never logged |
| Empty | Refused |

A note from AXUM is marked `axum` rather than `imported`. The two answer
different questions: an import happened once and is finished, while AXUM
keeps sending and its notes keep arriving.

**A deletion sticks.** Delete a note here and the next sync does not bring
it back. A deletion that does not survive the next plug-in is not a
deletion, and the alternative is deleting the same note once per use
forever.

**Credentials are refused on the way in.** The sender's word that the
content is safe counts for nothing, because a stick that has been in a
borrowed machine is exactly where a stray key ends up.

## WHAT GOES BACK

Only notes carrying the tag `share-with-axum`, put there by hand.

A tag rather than a hidden setting, so the notes AXUM can read are visible
in the same list as the notes themselves - "what can the stick see" is
answered by looking, not by opening a settings screen.

Notes that came *from* AXUM are never sent back, which would be a loop
rather than a share.

There is deliberately **no option to send more**. The one-way rule is not a
caller remembering to pass the right argument; there is no argument to
pass, and no second function that skips the filter. The same reasoning
`portable.rs` uses for never touching the token file: a capability that
does not exist cannot be misused by mistake.

## STILL TO DO

The transport. This is the intake and the outbound filter; what calls them
when the stick is plugged in is the link work, and it needs AXUM's side to
exist first.

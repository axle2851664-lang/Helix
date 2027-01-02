# HOW QUICKLY HE ANSWERS

Ask "how long did that take?" after any answer. He tells what he measured on your computer:
the first word, all of it, how long the looking up took, how often a model was asked and how
hard it was told to think (`src/core/Took.ts`).

## Where the time went, and what was done about it

| What was waited for | Now |
|---|---|
| The model thought as hard as it can about everything, "hello" too | It is told how hard: not at all for small talk and for what it reads off a page, a moment for most things, longer for code, sums and comparisons, and as hard as it can when you ask it to (`src/ai/effort.ts`) |
| The whole answer had to be written before any of it was seen | Words are shown as they are written (`inference_stream` in `inference.rs`, `reply.rs`) |
| Every message carried a description of all hundred things he can do, 55,000 letters | The everyday ones, about 11,000. The rest is in drawers, which your words open, or what is on the screen, or the model itself (`src/agent/toolbox.ts`) |
| A question for the web was put to the model first, which asked for a search | When it is plain from the words he looks at once (`src/understanding/fresh.ts`) |
| One search engine after another, looked at four times a second | The second is asked as well when the first takes longer than 1.3 seconds, and the page is looked at every 60 ms (`browser.rs`) |
| The slowest of five pages, up to seven seconds | Three pages are enough. With any at all he goes on after a second and a half (`src/web/WebResearch.ts`) |
| Forty thousand letters of those pages were read by the model | Only the parts that bear on the question, about twelve thousand at most (`passages`) |
| The line to the model was opened anew for every question | It stays open, and is opened while you type (`Ready.ts`). Nothing is sent with it, no key and no words |
| The first message waited a second for the name of his own voice | It is not waited for |
| The same search twice | Kept for ten minutes, and news for a minute and a half |

Mistral remembers the beginning of what it was given, if the next question begins the same
way, reads that part no second time, and charges about an eighth for it. So what is the same
for every message now comes first, and the hour comes last. The name it is kept under is a
number drawn when he starts, and says nothing of anybody.

## Before and after

Against a pretend model and a pretend web, which took as long as I would expect the real
ones to. So these say how much was saved, and not how long it will take for you.

| | Before | Now, to the first word |
|---|---|---|
| "hello there" | 8.1 s | 0.9 s |
| "why do cats purr" | 7.3 s | 1.8 s |
| "who won the match last night" | 23.1 s | 2.9 s |
| "thanks", after a search | 8.0 s | 1.1 s |

## What was not given up for it

- The model is the one you chose. It is still Mistral 5 Flash.
- Nothing he can do is out of reach. If he is about to say that he cannot, he first gets
  everything he can do and looks again, and you never see that he was about to.
- Mistral does not say in writing whether Flash can be told how hard to think. He tries it,
  and if it is refused he asks without, remembers that, and does not try again.
- Every check is where it was: what other people wrote is never taken for an order, what
  cannot be undone is asked about, and keys stay in the shell.
- An answer that turns out to repeat his instructions, or to read your details back at you,
  is still taken away. It may now be seen for a moment first, as it is being written.

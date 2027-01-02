# MAKING PICTURES

"Draw a lighthouse at night", "paint a picture of a fox in the snow", "make it brighter",
"crop it square", "save it to my computer". `src/images/`, `src/ui/paint/`.

- **Draw it.** The model that answers you writes the picture as shapes (SVG). It looks like
  an illustration and costs what a page or two of its writing does. What it writes is
  words from outside, so only what is on a list of harmless shapes is kept (`svg.ts`).
  Nothing in it can run, and nothing in it is fetched. Tested against seventeen ways of
  trying.
- **Paint it.** Mistral's own painter, which can look like a photograph. It costs about 10 US
  cents each on your account, so it is **off until you turn it on**, Victor cannot turn it
  on, and he asks before every single one with no way to stop him asking. Only the words
  go. Not every Mistral model has the painter: one that refuses has charged nothing, and
  the next is asked; one that has answered is never followed by another.
- **Change it.** Lighter, warmer, sharper, black and white, turned, cut to shape, on this
  computer (`edit.ts`), for these and for your own. The file a picture came from is not
  touched. He cannot put things in a picture or take them out, and says so.
- Everything made is kept in Files, under Pictures, by itself.

Mistral's pages show the painter's answer in more than one shape, so all of those are read
(`painting.ts`). It has been tried against a stand-in and never against Mistral itself.

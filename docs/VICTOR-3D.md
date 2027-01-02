# VICTOR 3D

"Make me a 3D model of a mug", "open bracket.stl", "what would it weigh in steel",
"cut it in half", "save it as an STL". `src/solid/`, `src/ui/solid/`.

- **Opens** GLB, glTF, OBJ with its MTL, STL and PLY, by dropping them in, from Victor's
  Files, or by name from the folders he was given (`open.ts`). Everything read is checked
  first. A file that names another somewhere on the web does not get it fetched. Draco and
  Meshopt compression, bones that bend, and FBX are not read, and it says so.
- **Measures** it: how large, how much of it there is, what it weighs in eighteen
  materials, between two places that are pressed, and whether its skin is closed, as a
  printer needs (`measure.ts`). STL, OBJ and PLY do not say what their units are, so that
  is asked and not assumed in silence.
- **Makes** things (`recipe.ts`). The model that is in use writes a list of simple shapes,
  added together and cut from one another. It is data, every number of it checked, and
  never a program. The skin is found by dual contouring, which keeps edges sharp: a box
  comes out with its volume right to a hundredth. It can be told what to change. It is
  plain work, and nothing has tested how strong it would be.
- **Stands up a picture** as a relief, light for high. It is not what the things in the
  picture look like from the side, which no one picture shows, and it says so.
- **Saves** as STL for a printer, or GLB with its colours, in Victor's Files or in a folder
  that was given (`keepMade.ts`, `save.rs`). Nothing is written over, and nothing is
  written under a name that it is not.

Not built: finding thin walls and overhangs, and slicing for a printer.

## When a design did not come

"No inference provider could answer ... a response with no text in it" was the answer to
"give me a 3D simulation of a skull". Mistral's models think before they write, and what
they think is taken out of the length that an answer is allowed. That was 4,096 tokens for
both, so a skull was thought about until there was nothing left to write it with. Now there
is room to think besides the answer, a design is asked for with a middling amount of
thought, and where nothing but thought comes back it is asked once more, to think less
(`OpenAICompatibleProvider.ts`). The same held for drawings and for long answers.

- **Eggs and mirrors.** A ball can be an egg, and any part can be there again on the other
  side. Heads, bones and animals could hardly be made without.
- **Kept designs** (`ready.ts`). A skull is there at once, with no model asked. It was made
  and looked at by hand, is right in its proportions, and is no scan of a real one.
- It is put together on a thread of its own, and only the parts that are near to a place are
  looked at there: two seconds for a skull, and not twelve with the window standing still.

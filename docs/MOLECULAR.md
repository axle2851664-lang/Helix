# VICTOR MOLECULAR

Molecules, crystals, proteins and elements in 3D, and what is known of them.
Open **Molecular**, or ask: "show me caffeine", "why is water polar".

## Where things are known from

Everything on the screen, and every fact given to the model, says which:

| Said | Means |
| --- | --- |
| Measured | X-ray diffraction or spectroscopy, by somebody |
| Database | As a database gives it, with a link |
| Computed | By a program. PubChem's 3D shapes are MMFF94 force field, not measured |
| Theory | Textbook reasoning: VSEPR, electronegativity, symmetry |

Anything can be typed in, not only what is listed. The order of asking:

1. What is kept here (about 46 molecules, the elements, common crystals): at once.
2. **PubChem** compounds, by name or formula.
3. **ChEBI**, asked at the same time as PubChem, because it keeps what is not one
   molecule: xanthan gum, guar gum, pectin, carrageenan, gelatin. It also says
   what a thing is used as.
4. The **open web**, through Victor's own search, when no chemical database has
   it. Read for what the thing is, never for a structure, and marked as
   somebody else's writing.

Where nobody has a 3D shape, one is **worked out here** from how the atoms are
joined (OpenChemLib, MMFF94 force field), in a worker so the window does not
stop. That is a computed shape, said to be so, and not a measurement. Something
that is a mixture or an endless chain has no one molecule, and then there is no
model and it says why.

- **PubChem**: names, formulas, structures, measurements, uses, hazards. One
  question at a time, 0.22 s apart, three tries while it says it is busy, and
  then it is left to the others.
- **RCSB Protein Data Bank**: `pdb 1CRN`. PDB files up to 2 MB, whole or not at all.
- **Elements** (`data/elements.json`): PubChem's periodic table; iron and lead by
  IUPAC; isotopes from NIST through `chemical-elements` (MIT); covalent radii from
  Cordero 2008. What an element is like and used for is general reference
  knowledge written for Victor, and is labelled so.
- **Crystals** (`crystals.ts`): PubChem has no 3D for salts and metals. Common ones
  are built from their measured cell. Ions are drawn at ionic radius (Shannon).

What has no 3D shape is shown as a flat drawing that says it is one, and nothing
can be measured on it. What is not found is not made up.

Hazards come from the record most companies' reports stand behind, with the
share that agree. The first will not do: a dye is filed under table salt.

## Safety

`safety.ts`. What a dangerous substance is, how it looks and how people are kept
safe is explained. How to make anything is not. The rule goes with every set of
facts a model is given.

## Drawing

`ui/molecular/painter.ts`. Atoms are perfect spheres worked out by the graphics
card for each dot. Changing style changes four numbers and not the model. It
paints only while something changes.

## Reactions

"What happens when sodium and water react?", or type `sodium + water`, or a
whole equation to have it balanced. `molecular/reactions.ts`.

Products are given only where a rule chemists rely on gives them: burning, acid
with base or carbonate, a metal with acid, water, oxygen or a halogen, one metal
or halogen pushing out another, two salts that leave a solid, and a short list of
textbook ones. Each answer is one of: **well established**, **balanced, not
vouched for** (the person wrote the products), **nothing happens**, **not known**,
or **not worked out** on purpose. It is never filled in.

Energy is from measured enthalpies of formation, and not given if one is missing.
The moving picture shows which atoms end up together. It is not a simulation.

**Speed.** All of it is worked out here in under a millisecond, with no model and
no internet, so a plain question is answered at once (`molecular/ask.ts`). One that
asks why goes to the model a single time, with the facts already in the message.
Looking something up waits on PubChem for 1.5 s at most before answering; the
screen fills in the rest.

## Simulating one thing in another

"What happens when xanthan gum is put into hydrogen", "simulate salt in water",
or type `oil in water`. `molecular/md/`.

It is real molecular dynamics: every atom moved by the forces on it, 2.5
femtoseconds at a time, live on the screen, on this computer and in a thread of
its own. About a minute, or three when it is asked to be most accurate.

- **Finding them.** Misspellings are mended (`spelling.ts`). Gums, starches,
  gelatin and plastics are chains with no structure on record, so a repeating
  unit is used (`polymers.ts`), whose sugars the tests take apart and compare
  with ChEBI. Then PubChem and ChEBI. A mixture such as honey is stood in for by
  its main part: the AI model gives only its name, and a database the structure.
- **The physics.** `md/core/src/lib.rs`, in Rust, compiled for the browser.
  OPLS-AA where it has numbers for every part of a molecule (`opls.ts`), since it
  was fitted to real liquids; otherwise GAFF and AMBER sizes with charges after
  MMFF94, and the panel says which. SPC/E water, held stiff, and ions fitted to it.
  A liquid finds its own size at the pressure it is under. After a change to
  `lib.rs` run `node src/molecular/md/core/build.mjs`; a test fails until you do.
- **How near it comes**, from runs of 24 picoseconds at 25 °C and ordinary pressure,
  against what has been measured. Density: water 0%, ethyl acetate 0, ethanol −1,
  benzene −2, toluene −2, methanol −3, hexane −3, heptane −3, acetone +3, acetic
  acid +4, glycerol −5, acetonitrile −7. The heat it takes to boil off: most within
  5%, acetone, acetonitrile and ethyl acetate 14 to 16% out. Water spreads 15 to 40%
  too fast, and glycerol far too fast.
- **Done again beside it.** Where the computer has cores to spare, up to three more
  are run unseen, each begun differently. What is said is the average, and how far
  they lay apart is the give or take.
- **How it is run** is chosen on the form, on the panel of one that was run, or in
  words (`ways.ts`): "at 80 degrees", "at 500 atm", "at the bottom of the ocean",
  "in an electric field", "lots of", "one molecule of", "as accurately as possible".
  Past where a liquid would boil or freeze it says so, since neither can begin in
  the time.
- **The answer** is counted from the run: hydrogen bonds, contacts, pull. Not by
  the pull alone, which said that water holds on to oil. By whether the liquid
  can give a thing the hydrogen bonds it gives itself.
- **What it cannot do.** Bonds do not break or form, so it never finds a
  reaction; those go to the rules. Metals, strong acids and dangerous things are
  declined. A gas is squeezed to about a hundred atmospheres, or there would be
  one molecule in the box. A salt will not finish dissolving in the time.

## Where the electrons are

"Show me the electrons in water", "homo of benzene", or **Electrons** on the bar.
`molecular/quantum/`.

A real quantum calculation, written here so that nothing has to be installed:
restricted Hartree-Fock in the STO-3G basis, in a thread of its own. Water is
instant, benzene about a second, caffeine several.

- **All, by charge** is the surface where the electrons thin out to 0.002 in
  atomic units, coloured by the exact electrostatic potential there. Red is rich
  in electrons and blue is poor.
- **Orbitals** are picked from the ladder of their energies. Their two colours
  are the two signs of the wave.
- **Tested** against published energies (hydrogen in Szabo and Ostlund; water and
  methane from the Crawford group, to a millionth of a hartree), against how many
  electrons there are, and against a dipole's field far away.
- **What to trust.** Shapes, and which end is which. Energies are rough, those of
  empty orbitals most of all, and sulfur and phosphorus fare worse.
- **Declined, with why:** elements past argon, crystals, proteins, flat drawings,
  anything with an unpaired electron (oxygen gas too), and more than 110
  orbitals, which is a little larger than caffeine.

## Knowing what is going on

`molecular/aware/`. Ask while one is on the screen, in the box there, in the chat
or on a call: "what's happening right now?", "is this a reaction or just
movement?", "which atoms are involved?", "what is the resulting molecule?",
"what happened so far?" And "pause", "go back 3 picoseconds", "rewind to the
start", "go on".

- **One state.** Where it is paused or gone back to is kept by the simulation and
  not by the screen (`Simulation.cursor`, `ReactionPlay.at`). The picture is drawn
  from it and `Lab.moment()` is made from it, so an answer is always about what is
  being looked at, and never about something that has not happened yet.
- **Kinds of change** are told apart by measuring. A molecule is laid over its
  earlier self: what that took is moving and turning, and what is left over is a
  change of shape (`motion.ts`). A chemical change is only ever bonds that differ
  between the two sides of a known reaction.
- **Events** are numbers that crossed a line and stayed there (`events.ts`).
- **Evidence.** A simulation is a computed prediction, and its bonds are fixed. A
  reaction's picture is an illustration of chemistry known from rules. Each says so.
- Anything else that is asked goes to the model with the state at that moment.

## What it is used for

`molecular/uses/`. "What can this molecule be used for?", then "what about in
medicine?", "could it be useful in electronics?", "why?" The compound is
remembered until another is asked about or opened, and "the resulting compound"
is what the reaction on the screen makes.

- **The standing is decided by what was found**, and is one of: established,
  experimental, early, theoretical only, unsupported, or not checked when the
  papers could not be reached. Used means that PubChem, ChEBI or the reference
  kept here says so. Papers alone never make it established.
- **Papers** are from Europe PMC, free and with no key. They are not counted but
  read, as far as the abstract: one sentence has to say that the one is for the
  other. Papers on removing, detecting or being harmed by a thing are kept apart,
  and where they are most of them, that is the answer. So are things only made
  from it.
- **Why** is from the structure (`fields.ts`, `traits.ts`), for and against.
- **The model** may throw a paper out and may put the answer into better words. It
  cannot add a paper, raise the standing, or give a reference: what it writes is
  checked, and dropped if it does (`kept`).
- **Everything about it** adds NIST's measurements, what it is being studied for,
  and what becomes of it outdoors, where there is any of that.
- Only a name that is known here is looked for in an ordinary sentence, so that
  "can my savings account be used for..." is not sent to anybody.

## In real life, in seconds and minutes

`molecular/real/`. "How long does salt take to dissolve in water?", "what happens
when... in real life", "what if I use hot water?", "what can I do to improve it?",
"it took 25 seconds", or **Real life** beside **Atoms**.

- **It is not the atoms sped up.** They can be followed for trillionths of a second
  and a minute is a trillion times longer than that. This is worked out from how
  grains sink, wear away and spread, with measured solubilities (`physics.ts`), or
  goes by usual times where there is no good law. Where there is neither there is
  no figure, and the model is asked for a rough one and to say that it is.
- **What it knows.** More than fifty solids with measured solubilities, over two dozen
  liquids, eighteen gums, and things that are no one substance but have a time of
  their own: tea, coffee, ice, yeast, plaster, cement, eggs, rust (`stuff.ts`,
  `stories.ts`). A test holds the solubilities against PubChem's own words, kept in
  `pubchem.fixture.json`.
- **What it does not know, it looks up** in PubChem (`learn.ts`), says that it did,
  and says what it had to take for granted. Nothing is taken from a record that
  contradicts itself, or of something that water changes. It is kept with your
  experiments.
- **A name that looks misspelt** is looked up as it was written first, since
  sucralose is not sucrose. If it was a slip, the answer says how it was read.
- **How sure** is said every time, as a range, and why.
- **How it is done** counts: how much, how warm, stirred or not, how fine.
- **Improving it** is the sum done again that way, so each says what it saves. Only
  for everyday things, and of those looked up only for what the FDA lists as added
  to food and carries no hazard. For anything dangerous it says how it goes and how to stay
  safe, and not how to push it. Pairs that must never meet, such as bleach and
  vinegar, are said to be so before anything else.
- **Timed by you**, it goes by that from then on, and **Forget my timing** undoes it.

## Every experiment is saved by itself

`molecular/saved/`. Whatever is put on the bench is written down, and so is
whatever is done to it after. **Molecular opens where it was left**, unless
something else was asked for or **New experiment** was pressed.

- **New experiment** and **Saved** are at the top left, above the box where a
  chemical is typed. Or say "start a new experiment", "open my last experiment",
  "open the salt experiment" or "show my experiments".
- **Names.** Each is called what it is of until you call it something else: press
  **Rename**, or say "rename this experiment to pasta test". What it is of is still
  shown under it, and it is found by either. An empty name gives the old one back.
- **Notes.** Press **Add notes** and write; it is saved as it is typed. The first
  lines are shown with the experiment and in the list, and it is found by them too.
  Or say "note that it went cloudy": with an experiment on the screen it goes there,
  and he says so. Anywhere else, or with the word "notepad", it goes to the Notepad.
  "What did I write about this?" reads them back. They stay on this computer, and
  are not given to a model unless you have them read out in the chat, which is part
  of what a model is sent.
- **Real world test.** Anything at all, put outside (`outdoors/`). The button is
  always at the left. It tests what is open, one of your experiments (**Test**
  beside it in the saved list, or "test my salt experiment in the real world"), or
  whatever is typed: "petrol in a storm", "2 kg of sand in the rain", "my phone at
  45 degrees". An experiment of one thing dissolved in another is tested whole.
  - *What can be pulled on* is strung up as a line (`materials.ts`, `weather.ts`),
    and its chain is pulled apart atom by atom with bonds that break (`pull.ts`).
  - *A liquid* is spilt: how fast it dries comes from a balance of the heat it gets
    and the vapour that gets away. *A powder* lies in a heap, and moves in the wind
    that Shao and Lu give for its grain. *A gas* is let go in a balloon. *A thing*
    stands on the ground, and slides, tips or flies (`yard.ts`).
  - Figures come from what is kept here (`stuffs.ts`), then PubChem, then two web
    pages that agree, and last a guess by the AI model. Only numbers within what
    can be are taken from a guess, and it is called one wherever it is shown.
  - Nerve agents, explosives, poisons and the like are not tested.
  - Left out: gusts, slopes, knots and chafing, and how strong a blend is.
- **Mixing.** Press **Mix ingredients**, at the left, or say "mix rubber cement,
  acetone and heptane" (`mix/`). A short form asks for up to eight ingredients in
  grams, what it should start as, what should change it and into what, how strong,
  how stretchy and how thick. It also opens before any simulation, unless **A form
  before each simulation** is off in Settings. On a call he goes straight ahead.
  - Products are taken apart into what is in them, by usual shares (`parts.ts`).
    What dissolves in what goes by Hildebrand's numbers, and exceptions are listed.
  - `blend.ts` says what it is in the pot, what air, water, heat, cold and sunlight
    each do to it and how soon, and how strong and stretchy what is left is, as a
    range. It is set beside what was asked for, and changes that would bring it
    nearer are tried out first and then offered (`Mix.ts`).
  - **Stretch it** pulls any material between two grips until it snaps.
  - **Hang weights**, beside it in every real world test and on the mix itself, puts
    a weight on the end of a piece of it (`outdoors/hang.ts`). Add some with the
    buttons, type any weight, or let it be added until it snaps. A gauge shows what a
    weak, a usual and the best piece go at, and what to trust it with, which is a
    fifth of what a weak one takes. In the chat: "hang 50 g on it", "add 20 g".
  - Mixtures that give off poison, and ingredients that are weapons, explosives or
    poisons, are refused. What burns is said to, and heating it is never advised.
- **Into Files.** Press **Add to Files**, or say "add all the stuff from molecular
  into files" (`saved/Filing.ts`). Every experiment is listed with a box for its
  name, and nothing is added before they have seen the names. Each becomes a
  document with what went in, what came of it, the real world test and their notes
  (`saved/paper.ts`). Those that are there already are marked and left out.
- **Two side by side.** Press **Side by side** at the top left and pick the other
  one, or say "compare my last two experiments" or "show them side by side". Two
  simulations are shown as atoms and two glasses as glasses, by one clock
  (`saved/pair.ts`), and turned together. Two of different kinds are each shown as
  what they are, by their own clocks. For atoms it says which is held harder by what
  is round it, for each atom, which is not how strong either is. For glasses
  it says which is quicker, by how much, whether that is sure, and what each thing
  that was done otherwise does by itself, by working it out again that way. Where
  either is dangerous it does not take that apart. Molecules are set side by side
  as any two are. What you wrote is shown on the screen and left out of the chat.
- **After New**, the bench stays clear until Victor is closed. The next time he is
  opened, the last experiment is there again.
- **What comes back:** the molecule with any atom that was changed, the reaction,
  the comparison, the glass with its sliders and its clock, and a simulation as a
  recording to play, without running it again.
- **One or two?** A glass and its atoms are one experiment, and so is moving its
  sliders. Asked again in hotter water it is another, and so is every simulation.
- **Recordings** are at most 120 frames, about two megabytes. The latest hundred
  simulations keep theirs; an older one is still in the list and is run again.
  One that was closed halfway is kept as far as it got.
- **"Saved by itself"** is only shown once it has been written. If it could not be,
  it says why.
- **Deleting** is by hand, and asks. Victor does not do it for you.
- A backup carries the experiments and your timings, and not the recordings.

## How deep it explains

Simple, Educational, Advanced or Technical, on the screen, in the chat, on a
call, and for the model. `molecular/levels.ts`, `molecular/explain.ts`.

- **Asking.** "Explain caffeine simply", "explain this molecule in extreme
  detail", "tell me everything about ethanol", and after one, "simpler" or "go
  deeper". That is for the one thing. The buttons, the setting, and "always
  explain chemistry simply" are for good. It starts at Educational.
- **What changes.** Simple is written separately, in everyday words, and a test
  keeps a chemist's words out of it. Educational brings the terms. Advanced
  reasons from atoms and electrons. Technical adds the maths, what is assumed and
  the references. "Everything" is always Technical.
- **Where it comes from.** Written here from the structure and the databases, with
  no model asked, so it is quick and nothing in it is made up. A question of why
  goes to the model, with the facts and the level to answer at.
- **Kept general.** For something made to do harm it stops at Educational.
- Side-by-side comparisons do not follow the level yet.

## Names on the molecule, and the colours

**Labels** on the bar turns them off and back on; the arrow says which: symbols,
element names, molecule names, bonds, or everything. `molecular/labels.ts`.
Kept between molecules, ways of drawing, reactions and simulations. They are
placed anew with every painting, from the positions the atoms are painted from.
None is put over another. An atom that is behind another is not lettered, one
that peeps out is lettered on the part that shows, and what has no room is
counted and said.

**Colours** have one source, `molecular/registry.ts`: the periodic table, every
way of drawing an atom, and every panel. A family has a colour and each element a
shade of it, since hydrogen, carbon, nitrogen and oxygen in one blue cannot be
told apart. Settings, Appearance, **Colours of the elements** has the classic
red oxygen and white hydrogen, which changes the table with the atoms.

## Comparing

"Compare methane and carbon dioxide", or type `caffeine vs theobromine`. Two to
four, elements too. `molecular/compare.ts`.

What two molecules share is found by laying one over the other
(`molecular/shared.ts`), and the second is turned so that it lies the same way.
What is left over is lit up. It stops after so many steps, and says so if there
may be a larger shared part.

Reasons are only given when the figures bear them out: if one boils higher and
neither its forces nor its size say why, he says that he has no reason to offer.
Melting and boiling points of some 26 common substances are kept here
(`wellKnown.ts`), so those are compared at once. Others come from PubChem.

About 46 common molecules are kept here with their shapes, so those need no
internet to be shown.

## What two elements can make

Open **Elements**, press **Combine two**, pick two. Or ask: "what compounds do
iron and oxygen make". `molecular/combine.ts`.

The formulas come from balancing charges and usual valences, which is
arithmetic: it says what would be even, not what exists. Each is then looked
for in PubChem, one at a time, and marked **PubChem has it**, **PubChem has no
compound of this formula**, or **PubChem would not answer**. The list is on the
screen in about 40 ms; the marks arrive afterwards. Clicking one opens it.

Two metals give an alloy and no formula. A noble gas gives nothing, bar the
xenon and krypton fluorides. Where a metal has no settled list of charges,
nothing is offered rather than a guess.

## Changing one atom

Click an atom and choose what it should be, or ask: "what if the oxygen in
water were sulfur". `molecular/change.ts`.

The swap is refused when the new element cannot hold the bonds that are there
(oxygen in place of a ring carbon), on a crystal, and on a flat drawing.
Hydrogens are added or taken away so the new atom has its usual number of
bonds, and a new one is put where there is most room.

**The result is a drawing.** The shape is the old one with an atom exchanged,
so its lengths and angles are not right, and nothing says the substance exists
or is stable. That is said on the screen, in the reply, and in the facts a
model is given. What follows is only what the structure settles: formula, mass,
pull on electrons, hydrogen bonding, polarity, functional groups, shape at that
atom, symmetry. **Put it back** undoes it.

## How real it looks

`ui/molecular/studio/`. The glass, the mix, the weights, the stretching machine and
the weather are worked out for every point of the screen by the graphics card: rays
bent by water and glass, light from two lamps or the sky, soft shadows, and a table
that shines. What is in the scene comes from the same numbers as what is said of it.

- **A line** is solved as it moves (`outdoors/rope.ts`): springs as stiff as the stuff
  is, its own weight, and a wind that comes and goes. A test holds it to within 10%
  of where the sums for a still one put it.
- **Drag** to go round it, scroll to come closer, double-click to put it back.
- **Only the picture**: threads are drawn thicker than they are, or a hair could not
  be seen. Colours of things that have none on record are a guess.
- It is drawn coarser where the card is slow, and flat, as before, where it is too
  slow or cannot. **Lifelike 3D** in Settings, under Appearance, turns it off.
- **Atoms** darken where they touch and shade one another. Their colours are the
  table's, as they were.

**Somewhere else** (`outdoors/places.ts`): a line or a weight can be tested on the Moon,
Mars, Venus, in Jupiter's clouds or in the sea, with the pull, the air or water, and
the sun that are there. How fast the sun fades things in those places is rough.

## When the graphics card drops the picture

It can at any time: Windows resets a driver that is slow to answer, the computer
sleeps, or too many pictures are open. `ui/graphics/keepDrawing.ts`, for this and
the galaxy, makes a new canvas and draws all of it again, with less asked of the
card from the second time. After five in two minutes it says so, with **Try
again**. Every view gives the card back when it is put away.

## Comparisons, at your level

A comparison has the same four levels as an explanation (`atLevel` in `compare.ts`). Simple
has what things are, what holds them together and what they are for, in plain words.
Educational adds bonds, shape and groups, Advanced symmetry and hydrogen bonds, and
Technical electrons, rings and multiple bonds. What is so does not change with the level,
and neither does what to be careful of. A button says how many more lines there are, and at
which level.

## Not built yet

The larger tools (RDKit, Psi4, ASE), which would have to be installed. Only what is under **Where
the electrons are** is a quantum calculation. The models themselves are not.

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

- **PubChem**: names, formulas, structures, measurements, hazards. One question
  at a time, 0.22 s apart, and again after a while when it says it is busy.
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

## Not built yet

Combining elements, reactions, comparing two molecules, changing an atom, the
four explanation levels, ChEBI and NIST directly, electron density, and
computation (RDKit, Psi4, ASE). A picture here is never a quantum calculation.

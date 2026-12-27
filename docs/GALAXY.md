# The galaxy

The Graph screen, over the whole window. Two views: everything, and the notes
with the links between them.

## What is in it

- **Files**: the newest 6,000 in the folders under Settings, Storage.
- **Chrome**: bookmarks in their folders, the 150 sites gone to most, open tabs,
  downloads that are still there, and extensions. `src-tauri/src/chrome.rs`.
- **Google**: 62 services, each opening in the person's own Chrome, where they
  are signed in. A list (`src/galaxy/google.ts`) and not a connection: Victor
  does not see what is in them. Gmail and Calendar can be connected properly,
  which is separate and was put off.

## What is read from Chrome, and what is not

Read when the galaxy is opened, from three files by name: `Bookmarks`,
`History` and `Favicons`, and the names of extensions. Only the profile last
used. History is read in memory, so no copy is left on the disk, and leaves the
shell as site names with a count: no pages, no titles, no searches.

Saved passwords, cookies, cards and forms are in other files. Nothing can ask
for those: the shell takes no path, only knows three names, and a test puts
secrets beside them and looks for them in what comes out.

Nothing is written to Chrome. None of it is sent anywhere by being shown. If the
person asks him about a bookmark, the names that match, and only those, go to the
model that is answering (`src/actions/library.ts`).

Settings, Storage has a switch for all of it.

## Deleting

`files.recycle`, and `src-tauri/src/recycle.rs`. It asks every time, by name,
whatever quick actions are set to. Files only, inside the folders he was given
after links are followed, to the Recycle Bin. A drive without one is refused.

Hiding is not deleting: it is out of sight here and stays where it is. For a
bookmark that is all there is, since nothing of Chrome's is changed.

## Drawing

In three dimensions, by the graphics card (`src/ui/graph/deep.ts`). Drag turns
it, the wheel comes closer, the right button slides it, a double-click goes to
something. Left alone it turns slowly, unless reduced motion or a game is on.

Places are worked out (`src/galaxy/space.ts`) and not simulated, so a thing is
always where it was. The card is given every star once and then only told where
the eye is. If it cannot keep up it is asked for fewer dots, and then for no gas.

The flat one is behind the 3D button, and is what there is on a computer whose
card cannot. Its small stars are on one sheet that is slid about.

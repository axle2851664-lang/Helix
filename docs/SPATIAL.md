# SPATIAL

Things that stand over the camera's picture and are moved by hand, by the mouse, or by
telling him. How accurately hands are read is in [SPATIAL-ACCURACY.md](SPATIAL-ACCURACY.md).

## What can be put there

3D models, molecules, simulations, reactions, real-world tests and pictures
(`src/spatial/SpatialDesk.ts`). "Put benzene in Spatial", "put this in Spatial", "make a 3D
mug in Spatial", "simulate salt in water and put it in Spatial". Or by **Put something in**
on the screen itself, or **Put in Spatial** on the Molecular, 3D and Pictures screens.

- **It is the thing itself** and not a picture of it. A simulation that is put there is the
  one that is running, and goes on when the Molecular screen goes on to something else
  (`Lab.hold`). It rests while nobody is looking, and ends when it is taken off.
- **The stage stays as it is** when the screen is left. It is empty again when Victor is
  started again.
- Everything in 3D is drawn by one artist (`StageArtist.ts`), with the graphics card asked
  for twice however many there are. A real-world test has a canvas of its own, so at most
  three of those are there at once.

## Layers

What is sent to the back goes all the way, behind everything, and stays there when it is
picked up. So does what is sent to the front. "One layer back" is one. The list at the top
right is from the front to the back.

## How large

- **Said**, or by the buttons: 15, 30, 45 and then 60 per cent smaller than it was when it
  was put there, and the same bigger. After that he says that it is as far as he goes.
- **By both hands or the wheel**: any size. What is said after is counted from that.
- "Make it 20% bigger" and "twice as big" are done as they are said.

## What he takes to be about the stage

`ask.ts`. Only while the screen is open, apart from putting something there, and only where
the words fit something that is on it. "Make the window bigger" is not for the stage unless
there is a window on it. Where it could be more than one he asks which.

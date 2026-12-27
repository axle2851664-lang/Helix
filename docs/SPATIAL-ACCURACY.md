# How accurate the spatial screen is, and how that is known

The camera's pictures go through MediaPipe's hand tracker, which says where 21
joints are. Everything after that is Victor's, and that is where the accuracy
was being lost.

## How it was measured

A jointed 3D hand (the WebXR generic hand) was lit, posed and drawn with camera
grain, and shown to the real tracker. The true place of every joint is known, so
what comes out can be marked. 420 poses: five shapes and a not-quite pinch, at
seven angles of roll, tilted and turned up to 35 degrees, near and far. And nine
movements: carrying, holding still, pointing, and two hands turning and
stretching. The old code and the new were marked on the same recordings.

A share of them is kept in `src/gestures/recorded/hands.json`, and
`accuracy.test.ts` fails if it gets worse. The hand in `hands.ts` is made up and
cannot do this: it agreed with every mistake in the code it was made for.

| | Before | Now |
| --- | --- | --- |
| Pinches recognised | 33% | 97% |
| Fingers an inch apart taken for one | 0% | 0% |
| Fist / point / open / two fingers | 91 / 99 / 100 / 76% | 97 / 99 / 100 / 99% |
| Carried across: picked up and kept hold of | 0 of 3 | 3 of 3 |
| How far from the hand, on a 1920 wide stage | - | 11 to 21 px |
| Shake, holding still | 5 px a frame | 0.6 px |
| Moved by letting go | - | 2 to 6 px |
| Turned by two hands that turned 0.86 | 0 | 0.86 |
| Stretched by two hands that went 1.57 times apart | 1.00 | 1.57 |

The tracker itself is out by 6 to 8 px a joint in a 1280 picture, which is about
11 on that stage, so there is little left to gain after it.

## What was wrong

- Distances were measured in the tracker's numbers, 0 to 1 across and 0 to 1
  down a picture that is wider than it is tall. The same pinch read 1.8 times
  wider in a hand on its side. `measure.ts` works in true proportions, and in
  3D where depth matters.
- A pinch had to have its index finger straight, to tell it from a fist. A
  finger that comes down to meet the thumb is bent. The other fingers, and where
  the thumb rests, are what differ.
- Nothing was smoothed, and nothing remembered which hand was which.
  `steady.ts` does both.
- What a pinch holds follows the fingertips, except while they are closing or
  opening, when it goes with the palm. `reader.ts`.
- Things were picked up within a circle that was not the size they were drawn.
  `SpatialScene.hitTest` uses the drawn size, turned as it is.
- Two-handed turning ignored anything under 14 degrees a frame, which is all of
  it.
- The picture is cut to fill the stage. `fit.ts` allows for it.
- A quick drag was also a swipe, a held fist paused and resumed by turns, and a
  palm over an object opened the navigation over its menu.

## What this does not say

It is one hand, and not a real one. Skin, sleeves, poor light, a slow webcam and
other people's hands are not in it. What the real one does is in the app:
Numbers shows each measurement and what it has to be.

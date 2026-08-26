# Ballpile Drawer

A figure drawing practice tool. It shows you a human figure built out of a pile of balls,
in one of 318 poses, from a random angle, and you draw it. Runs in any browser, supports
pen pressure, and is meant for a tablet.

The point is the angle. Anyone can copy a figure seen from the front. Being handed a pose
from an arbitrary viewpoint, with the camera swinging through an arc before it settles so
you can read the depth, is the part that actually teaches you something.

## Running it

```
npm install
npm run dev
```

`npm run build` produces a static `dist/` that can be served from anywhere.

## Controls

| action | input |
|---|---|
| draw | drag with pen or mouse |
| turn the model | hold space and drag, drag with the right mouse button, drag two fingers, or switch to Rotate mode |
| zoom | scroll wheel, pinch, or the Size slider |
| replay the intro orbit | Reset view |
| undo / redo | ctrl-z / ctrl-shift-z, or tap two fingers to undo and three to redo |
| clear the canvas | delete |
| previous, next pose | left and right arrows |
| random pose | r |

Flipping the pen to its eraser end erases. The barrel button turns the model, same as
space-drag. The drawing fades while you turn so it does not obscure the model, and the
angle you leave it at is the angle it keeps.

Once a stylus has been used, fingers stop drawing and only work the gestures above, so a
resting palm cannot leave marks. Uncheck Palm rejection if you want to draw with a finger
anyway.

## Features

- Pen pressure with adjustable stroke smoothing, plus the eraser end and barrel button of a stylus
- 318 poses, each shown from a random angle
- Unlimited undo and redo
- Model opacity, mirror, guide rings, practice timer, PNG export
- Resizes to fit, and works on a tablet

## Understanding the code

`ARCHITECTURE.md` is a full walkthrough of every file, the data flow, and the handful of
non-obvious decisions (why the zoom is computed the way it is, why the camera distance is
clamped, why pressure is smoothed at paint time). Read that before changing anything.

## Layout

```
src/core/          vec3, orbit camera, mannequin, renderer, framing
src/drawing/       stroke model and the drawing surface
src/apps/ballpile/ the app itself
src/index.html     the page, and Vite's entry point
src/ui/            stylesheet
public/data/       poses.json, the pose library
```

## Credit and provenance

The pose library is built from the
[CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), whose data "may be
copied, modified, or redistributed without permission". 318 poses were retargeted onto this
skeleton from 140 motion capture trials across 60 performers. The tools that did it are in
`research/tools/`.

This project began as a study of **AtarichanDrawer**, a Flash tool by
[Egg a Zyoutatsu](http://www.eggazyoutatsu.net/) from 2012.

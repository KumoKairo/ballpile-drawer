# How this thing works

About 1,300 lines of TypeScript plus a stylesheet. There is no framework, no 3D library and
no build magic beyond Vite bundling modules. If you read this document you should be able to
change anything in the project without hunting.

## The one-paragraph version

Two canvases sit stacked on top of each other inside a square `div`. The lower one draws a
jointed mannequin: sixteen 3D points get projected to 2D and painted as flat polygons, lines
and rings. The upper one is where you draw, and it never knows the mannequin exists. Neither
canvas knows about the other. The app class owns both, owns the camera, and wires the
buttons.

## The mental model that matters

Everything hinges on one idea: **a pose is sixteen points in 3D space, and drawing it is
just deciding where those points land on screen.**

There is no mesh, no skinning, no scene graph. A "sphere" is a filled polygon drawn at a
projected point, with a radius scaled by how far away that point is. That is the whole
renderer. Once you accept that, the rest is bookkeeping.

## Data flow, start to finish

```
poses.json
    |  loadPoses()
    v
Pose { joints[16], camera, target, fov, yaw, pitch }
    |  prepareCamera()      point the camera, clamp its distance
    |  rollViewAngle()      choose a random resting angle
    |  computeFit()         choose a zoom that works at every angle
    v
OrbitCamera + FitTransform
    |  renderer.render()
    v
pixels on modelCanvas
```

The drawing canvas runs completely parallel to this and shares nothing but the element size.

## The files

### `src/core/vec3.ts` (30 lines)

Plain 3D vector maths on `readonly [number, number, number]` tuples. Add, subtract, cross,
dot, normalize, clamp. Nothing surprising. Tuples rather than objects because they are
cheap and there is no need for anything else.

### `src/core/mannequin.ts` (147 lines)

The data definition of the figure. No behaviour, just facts:

- `JOINT_NAMES` fixes the joint order, and that order matches the order of lines in the
  pose file. Everything else indexes into it, so **changing this order breaks the data.**
- `JOINT_RADII` and `JOINT_COLORS` are parallel arrays, one entry per joint.
- `BONES` lists which joints get a connecting line.
- `RINGS` lists the cross-section guide rings: which bone, and how far along it.
- `loadPoses()` fetches and parses `poses.json`.
- `skeletonPoints()` returns eighteen points, not sixteen. The two extra are the armpits,
  which are not stored anywhere. They are computed on the fly at 58% of the way from the
  chest to each shoulder, and they exist so the torso lines have something sensible to hang
  from. Their spheres are never drawn, only their lines.
- `mirrorPose()` flips X and swaps left and right joint indices.
- `poseCentroid()` and `poseBoundingRadius()` are used for camera placement, described
  below.

If you want to change how the figure looks, you almost certainly want this file and nothing
else.

### `src/core/camera.ts` (88 lines)

An orbit camera. It stores a `target` it looks at, a `distance`, and a `yaw`/`pitch` pair,
and derives the eye position from those. `update()` rebuilds the three basis vectors, and
`project()` turns a world point into a screen point.

Two things worth knowing:

`project()` returns `visible: false` for anything at or behind the near plane, and every
caller must check it. Skipping that check is how you get points flying off to infinity.

`scale` in the returned `Projected` is the perspective divide for that point. It is what
makes a joint sphere shrink with distance: multiply a world-space radius by `scale` and you
get a screen-space radius. Same trick is used for the rings.

`setFromEyeTarget()` runs the projection backwards, taking a stored eye and target and
recovering yaw, pitch and distance from them. That is how a pose's authored camera becomes
something we can orbit.

### `src/core/framing.ts` (69 lines)

The zoom. This is the least obvious file, so it is worth being clear about the problem it
solves.

A naive fit measures the figure at the current angle and scales it to fill the canvas. That
looks great until you rotate, at which point the zoom pumps in and out on every frame,
because the silhouette changes as the figure turns.

So `computeFit()` does not measure the current angle. It sweeps 24 yaws by 7 pitches across
the entire range you could possibly rotate to, and finds the largest horizontal and vertical
reach any joint achieves at any of those angles. It then picks a scale that fits the worst
case. The result is a `FitTransform`: one uniform scale plus an offset, applied to projected
coordinates after the camera has done its work.

Because the camera always targets the pose centroid, the centroid always projects to the
exact centre of the viewport, whatever the angle. That is what lets the fit be a pure scale
about the centre rather than needing to re-centre. It is also why the fit is safe to compute
once and leave alone.

Two consequences:

- The figure is not maximised at the resting angle. It is sized so it still fits when
  turned. This is deliberate. A pose with one arm flung out reserves room for that arm.
- The fit is measured per axis rather than radially. Bounding the diagonal would reserve the
  circumscribed circle and waste the corners of a square canvas, about 40% at worst.

`withZoom()` composes the user's zoom slider on top, scaling about the viewport centre so
zooming does not drift the figure off-centre.

### `src/core/renderer.ts` (197 lines)

Paints the mannequin. Draw order is fixed and matters:

1. **Spheres**, sorted back to front by depth, as flat filled polygons. No gradient, no
   outline. Painter's algorithm, and it is enough because spheres are convex blobs.
2. **Bone lines**, drawn on top of every sphere rather than depth-sorted with them. This is
   intentional: it makes the skeleton read as a continuous armature instead of being chopped
   up wherever a sphere happens to be nearer.
3. **Rings**, on top of everything.

The rings are real 3D geometry, not drawn ellipses. For each ring, `paintRing()` builds a
perpendicular basis to the bone, walks a circle in 3D, projects every vertex and strokes the
resulting polyline. That is why they foreshorten correctly, collapsing to a line when you
look down a limb. Faking them with a 2D ellipse would not survive rotation.

### `src/drawing/stroke.ts` (93 lines)

A stroke is a list of `{ x, y, pressure }` in a fixed 1000x1000 logical space, plus its
tool, colour and size. Storing logical coordinates rather than pixels is what lets the
canvas resize without the drawing degrading, and what makes undo cheap.

`strokeWidths()` is the pressure smoothing. Widths are computed per point from pressure,
then run through a weighted 7-tap moving average. Doing this at paint time rather than at
capture time matters: it removes the stepping you get from a tablet's quantised low-pressure
range without adding any input lag, since we are not filtering the incoming events.

`paintStroke()` walks the points and strokes short segments, interpolating width between
each pair. The eraser is the same code path with `globalCompositeOperation` set to
`destination-out`.

### `src/drawing/surface.ts` (262 lines)

Pointer handling and history. It owns two canvases: the visible one, and an offscreen
`committed` canvas holding every finished stroke.

The loop is:

- finished strokes live baked into `committed`
- the in-progress stroke is repainted on top each animation frame
- undo pops a stroke and rebuilds `committed` from scratch

Rebuilding on undo sounds wasteful and is not. Strokes are vectors, so a rebuild is a few
hundred line segments, and it means undo depth is unlimited rather than the original's seven.

Input details worth knowing:

- `getCoalescedEvents()` recovers the input samples the browser batched between animation
  frames. Without it, fast strokes come out faceted.
- Orbit is triggered by space, middle button, or **`(e.buttons & 2)`** rather than
  `e.button === 2`. With a pen barrel button held, `pointerdown` reports `button: 0` and
  `buttons: 3`, so testing `button` alone silently misses it.
- The eraser end of a stylus sets bit 32 in `buttons`.
- `InputStatus` records the pressure range of each stroke so the UI can tell you whether
  your tablet is actually reporting pressure, rather than silently drawing flat lines.

### `src/apps/ballpile/app.ts` (446 lines)

The only file that knows what this particular app is. It owns the camera, the
renderer, the surface, and every DOM binding.

The camera sequence on a new pose:

1. `prepareCamera()` sets the camera from the pose's stored eye and target, then re-targets
   it at the pose centroid and **clamps its distance to 1.15x the pose bounding radius.**
   That clamp is load-bearing. Several poses store a camera closer to the figure than the
   figure's own radius, which is fine head-on but puts you inside the ribcage as soon as you
   rotate, where the fit has no finite solution.
2. `rollViewAngle()` picks the resting angle: yaw randomised across a 180 degree spread
   around the authored view, pitch between 20 degrees below and 30 degrees above eye level.
3. `refit()` computes the rotation-proof zoom.
4. `startIntroOrbit()` animates a 60 degree arc into that resting angle over 1.5 seconds.

The intro orbit is a plain `requestAnimationFrame` loop with in-out cubic easing. It does
**not** call `refit()` per frame, which is exactly why the zoom holds still. Any pointer
input on the stage cancels it.

`observeSize()` keeps the stage square and device-pixel-ratio aware, and is the only other
place `refit()` is called, since the fit's offsets are in pixels.

## Things that will bite you

**Joint order is load-bearing.** `JOINT_NAMES`, `JOINT_RADII`, `JOINT_COLORS` and the
indices in `BONES` and `RINGS` are all the same sixteen-element ordering, and it matches the
pose file. Reordering one without the others produces a figure that looks almost right,
which is the worst kind of bug.

**`refit()` is deliberately rare.** It is called on pose change, on resize, and on mirror.
If you add a call to it inside anything that runs per frame, the zoom pumping comes back.

**Radii are in world units, not screen units.** They are multiplied by `Projected.scale` at
draw time. A radius of 15 is 15 units in the same space as the joint coordinates.

**`tsconfig` has `noUnusedLocals`**, which also catches unused private class members. If you
delete a feature and leave a method orphaned, the build fails rather than rotting.

## Making common changes

| you want to | edit |
|---|---|
| recolour the figure | `JOINT_COLORS`, `LINE_COLOR`, `RING_COLOR` in `mannequin.ts` |
| change proportions | `JOINT_RADII` in `mannequin.ts` |
| add or remove guide rings | `RINGS` in `mannequin.ts` |
| make the figure bigger or smaller in frame | `margin` in `computeFit()` |
| change the intro animation | `INTRO_ARC`, `INTRO_DURATION` in `app.ts` |
| change the range of random angles | `REST_YAW_SPREAD`, `REST_PITCH_MIN/MAX` in `app.ts` |
| change pressure response | `MIN_WIDTH_RATIO` and `SMOOTH_WINDOW` in `stroke.ts` |

## Adding another app

`src/core` and `src/drawing` contain nothing specific to this app. A sibling app
would add `src/apps/<name>/`, reuse the camera, renderer and drawing surface, and supply its
own HTML and DOM wiring. The only thing that would need generalising is `mannequin.ts`,
which currently hardcodes one skeleton.

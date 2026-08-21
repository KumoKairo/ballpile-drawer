# AtarichanDrawer reverse engineering notes

Source: http://www.eggazyoutatsu.net/eng/atarichanDrawer.html (ver 1.10, (C) 2012 Egg a Zyoutatsu).
The live page now runs the SWF through Ruffle.

## SWF inventory

| file | size | SWF ver | fps | contents |
|---|---|---|---|---|
| AtarichanDrawer.swf | 125 KB | 38 | 30 | DoABC + one DefineBinaryData (127,614 bytes of text) |
| Atarichan.swf | 77 KB | 10 | 16 | DoABC only |
| TraceTrainer.swf | 74 KB | 10 | 16 | DoABC + one JPEG |

All three are pure ActionScript 3, no timeline artwork. Everything is drawn procedurally,
which is why a canvas port is realistic.

The ABC string pool shows the 3D work is done by **Papervision3D** (Camera3D, Vector3D,
Matrix3D, Sphere, TriangleMesh3D, the culling/render/draw packages). The app's own classes
are small: `Atarichan.as` defines `Point3D`, `Link` and `LinkedSphere`, plus a
`DefaultPoseText` class that wraps the embedded binary blob. So most of that 158 KB of
bytecode is library, not app logic.

## Pose data format (DefineBinaryData id=1)

Plain CRLF text, 320 brace-delimited blocks, matching the page's "Number of the current
models 320". Each block is exactly 22 lines:

```
{
x,y,z      <- 16 joints
...
x,y,z      <- camera position
x,y,z      <- camera target
<int>      <- field of view, degrees
<float>    <- unidentified
<float>    <- unidentified
}
```

Coordinates are right-handed with **+Y up**. Units are roughly millimetres of a ~1.7 m
figure (hip to knee is 125.0).

## Skeleton

Confirmed against the decompiled `Atarichan.as`. Line order inside a block is exactly the
order `getPoseParam()` writes and `setPoseByParam()` reads:

```
 0 base        8 waistL      16 camera x,y,z
 1 head        9 waistR      17 lookAt x,y,z
 2 shoulderL  10 hipL        18 fov (degrees)
 3 shoulderR  11 hipR        19 ttpit
 4 elbowL     12 kneeL       20 ttyow
 5 elbowR     13 kneeR
 6 handL      14 footL
 7 handR      15 footR
```

The rest positions in the constructor are unit-ish values scaled by 500, which is why
shoulder sits at 0.1272 * 500 = 63.60, matching the extracted data exactly.

Two joints are not stored: `wakiL` and `wakiR` (waki = armpit) are computed each frame as
58.176% of the way from `base` to the corresponding shoulder. They carry the torso lines
down to the waist and their own spheres are hidden.

Bones, as built by the `Lines3D` block:

```
base-head, base-shoulderL, base-shoulderR
shoulderL-elbowL, elbowL-handL, shoulderR-elbowR, elbowR-handR
wakiL-waistL, waistL-hipL, wakiR-waistR, waistR-hipR
hipL-kneeL, kneeL-footL, hipR-kneeR, kneeR-footR
hipL-hipR
```

## The two trailing floats

They are `ttpit` and `ttyow`, the camera orbit angles, stored so the view can be restored
after a temporary space-drag. Papervision's `camera.orbit(pitch, yaw)` is called as
`camera.orbit(ttyow, ttpit)`, so despite the names, **ttyow is pitch and ttpit is yaw**.
The measured ranges confirm it: ttyow lands in 40.5..154.5, inside the 0..180 clamp the
mouse handler enforces on it, while ttpit is unbounded at -635..2296.

They are redundant with the stored camera position for a static view, which is why framing
worked without them.

## Appearance

All values below are from the source, not guessed.

Spheres are `Sphere(material, radius, segmentsW = 8, segmentsH = 6)` with a flat
`ColorMaterial`, so they are unshaded and their silhouette is an octagon.

Radii are in the same scaled space as the coordinates: 15 for everything, 30 for the head,
and waist divided by 1.5 to give 10.

Per-joint colours:

```
base       #F27E7B    waistL #89A488   waistR #AE9EC4
head       #ED4A5D    hipL   #679065   hipR   #957ABA
shoulderL  #EE984A    kneeL  #457C44   kneeR  #885EC0
elbowL     #D47A27    footL  #457C44   footR  #593788
handL      #CA6C16
shoulderR  #EE624A    lines  #ED4A5D
elbowR     #D84026    rings  #111111 at alpha 0.2
handR      #A22D1A
```

Left is orange arm plus green leg, right is red arm plus purple leg, and each chain darkens
toward the extremity. `footL` reuses `kneeL`'s colour exactly.

Rings are 15-segment circles perpendicular to the bone, radius `jointRadius / sqrt(2)`
taken from the joint the ring is measured from. They exist only on the four limb chains at
1/3 and 2/3, plus base-to-head at 0.3 and 0.5. There are none on the torso or the waist
links.

## Extracted artifacts

These live under `research/`, which is gitignored. It holds the original SWFs, everything
pulled out of them and the scripts that did the pulling. None of it is needed to build or
run the app, which ships a pose library built from motion capture instead. Anyone cloning
the repo will not have this folder; re-create it by re-downloading the SWFs and running
`python research/tools/swf_extract.py research/original/extracted research/original/swf/*.swf`
followed by `python research/tools/export_models.py`.

- `research/original/swf/` untouched SWFs
- `research/original/pages/atarichanDrawer.html` original page
- `research/original/extracted/AtarichanDrawer.bin1.txt` raw pose blob
- `research/original/extracted/models.json` parsed poses, joint names and bone list
- `research/original/extracted/*.abc-strings.txt` ABC constant-pool strings
- `research/original/extracted/preview.png` sanity render of 8 poses
- `research/tools/` the extraction and analysis scripts

## Original controls (from the page text)

click drag draws a line, ctrl-z undoes 7 steps, space+drag temporarily orbits the
viewpoint, delete clears the canvas. Stage is 630x630.

import type { Vec3 } from './vec3';

export const JOINT_NAMES = [
  'base', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR',
  'handL', 'handR', 'waistL', 'waistR', 'hipL', 'hipR',
  'kneeL', 'kneeR', 'footL', 'footR',
] as const;

export type JointName = (typeof JOINT_NAMES)[number];

export const JOINT_RADII: readonly number[] = [
  15, 30, 15, 15, 15, 15, 15, 15, 10, 10, 15, 15, 15, 15, 15, 15,
];

export const JOINT_COLORS: readonly string[] = [
  '#3498DB', '#2980B9',
  '#F5B041', '#EC7063',
  '#F39C12', '#E74C3C',
  '#D35400', '#C0392B',
  '#58D68D', '#AF7AC5',
  '#2ECC71', '#9B59B6',
  '#27AE60', '#8E44AD',
  '#1E8449', '#6C3483',
];

export const LINE_COLOR = '#34495E';
export const RING_COLOR = 'rgba(127, 140, 141, 0.55)';

export const ARMPIT_L = 16;
export const ARMPIT_R = 17;
const ARMPIT_RATIO = 0.58176;

export const BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [0, 2], [0, 3],
  [2, 4], [4, 6], [3, 5], [5, 7],
  [ARMPIT_L, 8], [8, 10], [ARMPIT_R, 9], [9, 11],
  [10, 12], [12, 14], [11, 13], [13, 15],
  [10, 11],
];

export interface Ring {
  from: number;
  to: number;
  t: number;
}

const THIRD = 1 / 3;
const TWO_THIRDS = 2 / 3;

export const RINGS: readonly Ring[] = [
  { from: 2, to: 4, t: THIRD }, { from: 2, to: 4, t: TWO_THIRDS },
  { from: 4, to: 6, t: THIRD }, { from: 4, to: 6, t: TWO_THIRDS },
  { from: 3, to: 5, t: THIRD }, { from: 3, to: 5, t: TWO_THIRDS },
  { from: 5, to: 7, t: THIRD }, { from: 5, to: 7, t: TWO_THIRDS },
  { from: 10, to: 12, t: THIRD }, { from: 10, to: 12, t: TWO_THIRDS },
  { from: 12, to: 14, t: THIRD }, { from: 12, to: 14, t: TWO_THIRDS },
  { from: 11, to: 13, t: THIRD }, { from: 11, to: 13, t: TWO_THIRDS },
  { from: 13, to: 15, t: THIRD }, { from: 13, to: 15, t: TWO_THIRDS },
  { from: 0, to: 1, t: 0.3 }, { from: 0, to: 1, t: 0.5 },
];

export const RING_SEGMENTS = 15;
export const RING_RADIUS_DIVISOR = Math.SQRT2;
export const SPHERE_SIDES = 16;

export interface Pose {
  joints: Vec3[];
  camera: Vec3;
  target: Vec3;
  fov: number;
  yaw: number;
  pitch: number;
}

interface RawModel {
  joints: number[][];
  camera: number[];
  target: number[];
  fov: number;
  yaw: number;
  pitch: number;
}

interface RawLibrary {
  models: RawModel[];
}

const toVec = (v: number[] | undefined): Vec3 => [v?.[0] ?? 0, v?.[1] ?? 0, v?.[2] ?? 0];

export async function loadPoses(url: string): Promise<Pose[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`pose library ${url}: ${res.status}`);
  const raw = (await res.json()) as RawLibrary;
  return raw.models.map((m) => ({
    joints: m.joints.map(toVec),
    camera: toVec(m.camera),
    target: toVec(m.target),
    fov: m.fov,
    yaw: m.yaw,
    pitch: m.pitch,
  }));
}

function between(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function skeletonPoints(pose: Pose): Vec3[] {
  const base = pose.joints[0] ?? [0, 0, 0];
  const shoulderL = pose.joints[2] ?? [0, 0, 0];
  const shoulderR = pose.joints[3] ?? [0, 0, 0];
  return [
    ...pose.joints,
    between(base, shoulderL, ARMPIT_RATIO),
    between(base, shoulderR, ARMPIT_RATIO),
  ];
}

export function poseBoundingRadius(pose: Pose, centre: Vec3): number {
  let worst = 0;
  pose.joints.forEach((j, i) => {
    const d = Math.hypot(j[0] - centre[0], j[1] - centre[1], j[2] - centre[2]);
    const reach = d + (JOINT_RADII[i] ?? 15);
    if (reach > worst) worst = reach;
  });
  return worst;
}

export function poseCentroid(pose: Pose): Vec3 {
  let x = 0, y = 0, z = 0;
  for (const j of pose.joints) {
    x += j[0]; y += j[1]; z += j[2];
  }
  const n = pose.joints.length || 1;
  return [x / n, y / n, z / n];
}

export function mirrorPose(pose: Pose): Pose {
  const swap = [0, 1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12, 15, 14];
  const flip = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];
  return {
    ...pose,
    joints: swap.map((src) => flip(pose.joints[src] ?? [0, 0, 0])),
    camera: flip(pose.camera),
    target: flip(pose.target),
  };
}

import { type Vec3, cross, distance, normalize, sub, dot, clamp } from './vec3';

export interface Viewport {
  width: number;
  height: number;
}

export interface Projected {
  x: number;
  y: number;
  depth: number;
  scale: number;
  visible: boolean;
}

const WORLD_UP: Vec3 = [0, 1, 0];
const MIN_PITCH = -Math.PI / 2 + 0.01;
const MAX_PITCH = Math.PI / 2 - 0.01;

export class OrbitCamera {
  target: Vec3 = [0, 0, 0];
  distance = 500;
  yaw = 0;
  pitch = 0;
  fovDegrees = 60;

  private basisRight: Vec3 = [1, 0, 0];
  private basisUp: Vec3 = [0, 1, 0];
  private basisForward: Vec3 = [0, 0, 1];
  private eye: Vec3 = [0, 0, 0];

  setFromEyeTarget(eye: Vec3, target: Vec3, fovDegrees: number): void {
    this.target = target;
    this.fovDegrees = fovDegrees;
    this.distance = Math.max(distance(eye, target), 1);

    const d = normalize(sub(eye, target));
    this.pitch = clamp(Math.asin(d[1]), MIN_PITCH, MAX_PITCH);
    this.yaw = Math.atan2(d[0], d[2]);
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    this.pitch = clamp(this.pitch + deltaPitch, MIN_PITCH, MAX_PITCH);
  }

  zoom(factor: number): void {
    this.distance = clamp(this.distance * factor, 60, 8000);
  }

  eyePosition(): Vec3 {
    const cp = Math.cos(this.pitch);
    return [
      this.target[0] + Math.sin(this.yaw) * cp * this.distance,
      this.target[1] + Math.sin(this.pitch) * this.distance,
      this.target[2] + Math.cos(this.yaw) * cp * this.distance,
    ];
  }

  update(): void {
    this.eye = this.eyePosition();
    this.basisForward = normalize(sub(this.target, this.eye));
    const right = cross(this.basisForward, WORLD_UP);
    this.basisRight = normalize(
      Math.hypot(right[0], right[1], right[2]) < 1e-6 ? [1, 0, 0] : right,
    );
    this.basisUp = cross(this.basisRight, this.basisForward);
  }

  project(p: Vec3, view: Viewport): Projected {
    const d = sub(p, this.eye);
    const z = dot(d, this.basisForward);
    const k = view.height / 2 / Math.tan((this.fovDegrees * Math.PI) / 360);

    if (z <= 1) {
      return { x: 0, y: 0, depth: z, scale: 0, visible: false };
    }

    const s = k / z;
    return {
      x: view.width / 2 + dot(d, this.basisRight) * s,
      y: view.height / 2 - dot(d, this.basisUp) * s,
      depth: z,
      scale: s,
      visible: true,
    };
  }
}

import { OrbitCamera, type Viewport } from './camera';
import { IDENTITY_FIT, type FitTransform } from './framing';
import {
  BONES,
  JOINT_COLORS,
  JOINT_RADII,
  LINE_COLOR,
  RING_COLOR,
  RING_RADIUS_DIVISOR,
  RING_SEGMENTS,
  RINGS,
  SPHERE_SIDES,
  skeletonPoints,
  type Pose,
} from './mannequin';
import { cross, normalize, sub, type Vec3 } from './vec3';

export interface MannequinStyle {
  lineColor: string;
  lineWidth: number;
  ringColor: string;
  ringWidth: number;
  sphereSides: number;
  showRings: boolean;
  opacity: number;
}

export const DEFAULT_STYLE: MannequinStyle = {
  lineColor: LINE_COLOR,
  lineWidth: 1,
  ringColor: RING_COLOR,
  ringWidth: 2,
  sphereSides: SPHERE_SIDES,
  showRings: true,
  opacity: 1,
};

interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
  scale: number;
  visible: boolean;
}

function perpendicularBasis(axis: Vec3): [Vec3, Vec3] {
  const reference: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(axis, reference));
  return [u, cross(axis, u)];
}

export class MannequinRenderer {
  constructor(private style: MannequinStyle = { ...DEFAULT_STYLE }) { }

  setStyle(patch: Partial<MannequinStyle>): void {
    this.style = { ...this.style, ...patch };
  }

  getStyle(): MannequinStyle {
    return this.style;
  }

  render(
    ctx: CanvasRenderingContext2D,
    pose: Pose,
    camera: OrbitCamera,
    view: Viewport,
    thickness: number,
    fit: FitTransform = IDENTITY_FIT,
  ): void {
    camera.update();

    const project = (p: Vec3): ScreenPoint => {
      const q = camera.project(p, view);
      return {
        x: q.x * fit.scale + fit.tx,
        y: q.y * fit.scale + fit.ty,
        depth: q.depth,
        scale: q.scale * fit.scale,
        visible: q.visible,
      };
    };

    const world = skeletonPoints(pose);
    const points = world.map(project);

    ctx.save();
    ctx.globalAlpha = this.style.opacity;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const order = JOINT_RADII.map((_, i) => i)
      .filter((i) => points[i]?.visible)
      .sort((a, b) => (points[b]?.depth ?? 0) - (points[a]?.depth ?? 0));

    const sides = Math.max(3, Math.round(this.style.sphereSides));

    for (const i of order) {
      const p = points[i];
      if (!p) continue;
      const r = (JOINT_RADII[i] ?? 15) * p.scale * thickness;
      if (r < 0.4) continue;
      this.paintSphere(ctx, p, r, JOINT_COLORS[i] ?? '#888', sides);
    }

    ctx.strokeStyle = this.style.lineColor;
    ctx.lineWidth = this.style.lineWidth;
    for (const [a, b] of BONES) {
      const pa = points[a];
      const pb = points[b];
      if (!pa || !pb || !pa.visible || !pb.visible) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    if (this.style.showRings) {
      ctx.strokeStyle = this.style.ringColor;
      ctx.lineWidth = this.style.ringWidth;
      for (const ring of RINGS) {
        const a = world[ring.from];
        const b = world[ring.to];
        if (!a || !b) continue;
        const radius = ((JOINT_RADII[ring.from] ?? 15) * thickness) / RING_RADIUS_DIVISOR;
        this.paintRing(ctx, a, b, ring.t, radius, project);
      }
    }

    ctx.restore();
  }

  private paintSphere(
    ctx: CanvasRenderingContext2D,
    p: ScreenPoint,
    r: number,
    color: string,
    sides: number
  ): void {
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const x = p.x + Math.cos(a) * r;
      const y = p.y + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  private paintRing(
    ctx: CanvasRenderingContext2D,
    from: Vec3,
    to: Vec3,
    t: number,
    radius: number,
    project: (p: Vec3) => ScreenPoint,
  ): void {
    const axis = sub(to, from);
    if (axis[0] === 0 && axis[1] === 0 && axis[2] === 0) return;
    const [u, v] = perpendicularBasis(normalize(axis));

    const center: Vec3 = [
      from[0] + axis[0] * t,
      from[1] + axis[1] * t,
      from[2] + axis[2] * t,
    ];

    ctx.beginPath();
    let started = false;
    for (let k = 0; k <= RING_SEGMENTS; k++) {
      const angle = (k / RING_SEGMENTS) * Math.PI * 2;
      const cos = Math.cos(angle) * radius;
      const sin = Math.sin(angle) * radius;
      const q = project([
        center[0] + u[0] * sin + v[0] * cos,
        center[1] + u[1] * sin + v[1] * cos,
        center[2] + u[2] * sin + v[2] * cos,
      ]);
      if (!q.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(q.x, q.y);
        started = true;
      } else {
        ctx.lineTo(q.x, q.y);
      }
    }
    ctx.stroke();
  }
}

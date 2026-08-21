import type { OrbitCamera, Viewport } from './camera';
import { JOINT_RADII, type Pose } from './mannequin';

export interface FitTransform {
  scale: number;
  tx: number;
  ty: number;
}

export const IDENTITY_FIT: FitTransform = { scale: 1, tx: 0, ty: 0 };

const YAW_SAMPLES = 24;
const PITCH_SAMPLES = 7;
const PITCH_LIMIT = Math.PI / 2 - 0.02;

export function computeFit(
  camera: OrbitCamera,
  pose: Pose,
  view: Viewport,
  thickness: number,
  margin = 0.88,
): FitTransform {
  const cx = view.width / 2;
  const cy = view.height / 2;
  const half = Math.min(view.width, view.height) / 2;

  const savedYaw = camera.yaw;
  const savedPitch = camera.pitch;

  let reachX = 0;
  let reachY = 0;

  for (let i = 0; i < YAW_SAMPLES; i++) {
    camera.yaw = (i / YAW_SAMPLES) * Math.PI * 2;
    for (let j = 0; j < PITCH_SAMPLES; j++) {
      camera.pitch = -PITCH_LIMIT + (j / (PITCH_SAMPLES - 1)) * 2 * PITCH_LIMIT;
      camera.update();

      pose.joints.forEach((joint, k) => {
        const p = camera.project(joint, view);
        if (!p.visible) return;
        const r = (JOINT_RADII[k] ?? 15) * p.scale * thickness;
        const dx = Math.abs(p.x - cx) + r;
        const dy = Math.abs(p.y - cy) + r;
        if (dx > reachX) reachX = dx;
        if (dy > reachY) reachY = dy;
      });
    }
  }

  camera.yaw = savedYaw;
  camera.pitch = savedPitch;
  camera.update();

  if (reachX < 1e-6 || reachY < 1e-6) return IDENTITY_FIT;

  const scale = Math.min((half * margin) / reachX, (half * margin) / reachY);
  return { scale, tx: cx * (1 - scale), ty: cy * (1 - scale) };
}

export function withZoom(fit: FitTransform, zoom: number, view: Viewport): FitTransform {
  const cx = view.width / 2;
  const cy = view.height / 2;
  return {
    scale: fit.scale * zoom,
    tx: (fit.tx - cx) * zoom + cx,
    ty: (fit.ty - cy) * zoom + cy,
  };
}

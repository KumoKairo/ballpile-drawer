export type Tool = 'pen' | 'eraser';

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

export interface Stroke {
  tool: Tool;
  color: string;
  size: number;
  usePressure: boolean;
  points: StrokePoint[];
}

export const LOGICAL_SIZE = 1000;

const MIN_WIDTH_RATIO = 0.12;

export function widthAt(stroke: Stroke, point: StrokePoint): number {
  if (!stroke.usePressure) return stroke.size;
  const t = MIN_WIDTH_RATIO + (1 - MIN_WIDTH_RATIO) * point.pressure;
  return Math.max(stroke.size * t, 0.1);
}

const SMOOTH_WINDOW = 3;

export function strokeWidths(stroke: Stroke): number[] {
  const raw = stroke.points.map((p) => widthAt(stroke, p));
  if (!stroke.usePressure || raw.length < 3) return raw;

  const out: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    let sum = 0;
    let n = 0;
    for (let k = -SMOOTH_WINDOW; k <= SMOOTH_WINDOW; k++) {
      const v = raw[i + k];
      if (v !== undefined) {
        const weight = SMOOTH_WINDOW + 1 - Math.abs(k);
        sum += v * weight;
        n += weight;
      }
    }
    out.push(sum / n);
  }
  return out;
}

export function paintStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  scale: number,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  const first = pts[0]!;
  const widths = strokeWidths(stroke);

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(first.x * scale, first.y * scale, ((widths[0] ?? stroke.size) * scale) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    ctx.beginPath();
    ctx.lineWidth = (((widths[i - 1] ?? stroke.size) + (widths[i] ?? stroke.size)) / 2) * scale;
    ctx.moveTo(a.x * scale, a.y * scale);
    ctx.lineTo(b.x * scale, b.y * scale);
    ctx.stroke();
  }

  ctx.restore();
}

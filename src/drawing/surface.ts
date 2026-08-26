import { LOGICAL_SIZE, paintStroke, type Stroke, type StrokePoint, type Tool } from './stroke';

export interface BrushSettings {
  tool: Tool;
  color: string;
  size: number;
  usePressure: boolean;
  smoothing: number;
}

export interface InputStatus {
  pointerType: string;
  minPressure: number;
  maxPressure: number;
  samples: number;
  refused: number;
}

export interface SurfaceEvents {
  onChange?: () => void;
  onOrbit?: (dx: number, dy: number) => void;
  onOrbitStart?: () => void;
  onOrbitEnd?: () => void;
  onZoom?: (factor: number) => void;
  onInput?: (status: InputStatus) => void;
  onActivity?: () => void;
}

interface Point2 {
  x: number;
  y: number;
}

interface Gesture {
  startTime: number;
  centroid: Point2;
  spread: number;
  travel: number;
  maxTouches: number;
  dragging: boolean;
}

const PRESSURE_SMOOTHING = 0.55;
const MOUSE_PRESSURE = 0.55;
const GESTURE_SLOP = 6;
const TAP_SLOP = 12;
const TAP_MAX_MS = 300;

function centroidOf(pts: Point2[]): Point2 {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return { x: x / pts.length, y: y / pts.length };
}

function spreadOf(pts: Point2[], c: Point2): number {
  let sum = 0;
  for (const p of pts) sum += Math.hypot(p.x - c.x, p.y - c.y);
  return sum / pts.length;
}

export class DrawingSurface {
  private committed: HTMLCanvasElement;
  private committedCtx: CanvasRenderingContext2D;
  private ctx: CanvasRenderingContext2D;

  private strokes: Stroke[] = [];
  private redoStack: Stroke[] = [];
  private active: Stroke | null = null;
  private activePointer: number | null = null;
  private smoothedPressure = 0.5;
  private inputStatus: InputStatus | null = null;

  private orbitPointer: number | null = null;
  private orbitLast: Point2 | null = null;
  private orbitMode = false;

  private penSeen = false;
  private palmRejection = true;
  private activeIsTouch = false;
  private refused = 0;
  private touches = new Map<number, Point2>();
  private gesture: Gesture | null = null;

  private pixelSize = 0;
  private frameQueued = false;

  brush: BrushSettings = {
    tool: 'pen',
    color: '#1a1d24',
    size: 6,
    usePressure: true,
    smoothing: 6,
  };

  constructor(
    private canvas: HTMLCanvasElement,
    private events: SurfaceEvents = {},
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;

    this.committed = document.createElement('canvas');
    const cctx = this.committed.getContext('2d');
    if (!cctx) throw new Error('2d context unavailable');
    this.committedCtx = cctx;

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('lostpointercapture', this.onLostCapture);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const swallow = (e: Event): void => e.preventDefault();
    canvas.addEventListener('touchstart', swallow, { passive: false });
    canvas.addEventListener('touchmove', swallow, { passive: false });
  }

  setOrbitMode(active: boolean): void {
    this.orbitMode = active;
    this.canvas.style.cursor = active ? 'grab' : 'crosshair';
  }

  setPalmRejection(active: boolean): void {
    this.palmRejection = active;
  }

  private get ignoresTouch(): boolean {
    return this.palmRejection && this.penSeen && !this.orbitMode;
  }

  private get penDrawing(): boolean {
    return this.active !== null && !this.activeIsTouch;
  }

  resize(cssSize: number, dpr: number): void {
    this.pixelSize = Math.max(1, Math.round(cssSize * dpr));
    this.canvas.width = this.pixelSize;
    this.canvas.height = this.pixelSize;
    this.committed.width = this.pixelSize;
    this.committed.height = this.pixelSize;
    this.rebuild();
  }

  private get scale(): number {
    return this.pixelSize / LOGICAL_SIZE;
  }

  private toLogical(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * LOGICAL_SIZE,
      y: ((e.clientY - r.top) / r.height) * LOGICAL_SIZE,
    };
  }

  private readPressure(e: PointerEvent): number {
    if (e.pointerType === 'pen') {
      const raw = e.pressure > 0 ? e.pressure : 0.001;
      this.smoothedPressure =
        this.smoothedPressure * PRESSURE_SMOOTHING + raw * (1 - PRESSURE_SMOOTHING);
      return this.smoothedPressure;
    }
    if (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5) {
      return e.pressure;
    }
    return MOUSE_PRESSURE;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'pen') this.notePen();

    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size >= 2 && !this.penDrawing) {
        this.discardStroke();
        if (this.gesture) this.rebaseGesture();
        else this.beginGesture();
        e.preventDefault();
        return;
      }
      if (this.ignoresTouch || this.gesture) {
        e.preventDefault();
        return;
      }
    }

    if (this.orbitMode || e.button === 1 || (e.buttons & 2) !== 0) {
      this.orbitPointer = e.pointerId;
      this.orbitLast = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
      this.events.onOrbitStart?.();
      e.preventDefault();
      return;
    }
    if (e.button !== 0) {
      if (e.pointerType !== 'touch') this.refused++;
      return;
    }
    if (this.activePointer !== null) {
      if (this.canvas.hasPointerCapture(this.activePointer)) {
        this.refused++;
        return;
      }
      this.commitStroke();
    }

    if (e.pointerType === 'pen') this.endGesture();

    this.activePointer = e.pointerId;
    this.activeIsTouch = e.pointerType === 'touch';
    this.smoothedPressure = e.pointerType === 'pen' ? Math.max(e.pressure, 0.001) : MOUSE_PRESSURE;
    this.inputStatus = {
      pointerType: e.pointerType,
      minPressure: Infinity,
      maxPressure: -Infinity,
      samples: 0,
      refused: 0,
    };

    const isEraser = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    this.active = {
      tool: isEraser ? 'eraser' : this.brush.tool,
      color: this.brush.color,
      size: this.brush.size,
      usePressure: this.brush.usePressure,
      smoothing: this.brush.smoothing,
      points: [this.samplePoint(e)],
    };
    this.redoStack = [];

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      this.refused++;
    }

    this.events.onActivity?.();
    this.queueFrame();
    e.preventDefault();
  };

  private samplePoint(e: PointerEvent): StrokePoint {
    const { x, y } = this.toLogical(e);
    const status = this.inputStatus;
    if (status) {
      status.samples++;
      if (e.pressure < status.minPressure) status.minPressure = e.pressure;
      if (e.pressure > status.maxPressure) status.maxPressure = e.pressure;
    }
    return { x, y, pressure: this.readPressure(e) };
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'pen') this.notePen();

    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.gesture) {
        this.updateGesture();
        e.preventDefault();
        return;
      }
      if (this.ignoresTouch) {
        e.preventDefault();
        return;
      }
    }

    if (this.orbitPointer === e.pointerId && this.orbitLast) {
      const dx = e.clientX - this.orbitLast.x;
      const dy = e.clientY - this.orbitLast.y;
      this.orbitLast = { x: e.clientX, y: e.clientY };
      this.events.onOrbit?.(dx, dy);
      e.preventDefault();
      return;
    }
    if (this.activePointer !== e.pointerId || !this.active) return;

    const batch = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const sample of batch.length > 0 ? batch : [e]) {
      const point = this.samplePoint(sample);
      const last = this.active.points[this.active.points.length - 1];
      if (last && last.x === point.x && last.y === point.y) last.pressure = point.pressure;
      else this.active.points.push(point);
    }
    this.queueFrame();
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' && this.touches.delete(e.pointerId)) {
      if (this.gesture) {
        if (this.touches.size >= 2) this.rebaseGesture();
        else this.finishGesture();
        return;
      }
      if (this.ignoresTouch) return;
    }

    if (this.orbitPointer === e.pointerId) {
      this.orbitPointer = null;
      this.orbitLast = null;
      this.canvas.style.cursor = this.orbitMode ? 'grab' : 'crosshair';
      this.events.onOrbitEnd?.();
      return;
    }
    if (this.activePointer !== e.pointerId) return;
    this.commitStroke();
  };

  private onLostCapture = (e: PointerEvent): void => {
    if (this.orbitPointer === e.pointerId) {
      this.orbitPointer = null;
      this.orbitLast = null;
      this.canvas.style.cursor = this.orbitMode ? 'grab' : 'crosshair';
      this.events.onOrbitEnd?.();
      return;
    }
    if (this.activePointer === e.pointerId) this.commitStroke();
  };

  private commitStroke(): void {
    const stroke = this.active;
    const status = this.inputStatus;
    this.active = null;
    this.activePointer = null;
    this.activeIsTouch = false;
    this.inputStatus = null;
    if (!stroke) return;

    paintStroke(this.committedCtx, stroke, this.scale);
    this.strokes.push(stroke);
    this.queueFrame();
    if (status && status.samples > 0) {
      status.refused = this.refused;
      this.refused = 0;
      this.events.onInput?.(status);
    }
    this.events.onChange?.();
  }

  private notePen(): void {
    if (this.penSeen) return;
    this.penSeen = true;
    if (this.palmRejection && this.activeIsTouch) this.discardStroke();
  }

  private discardStroke(): void {
    if (!this.active) return;
    this.active = null;
    this.activePointer = null;
    this.activeIsTouch = false;
    this.inputStatus = null;
    this.queueFrame();
  }

  private beginGesture(): void {
    const pts = [...this.touches.values()];
    const centroid = centroidOf(pts);
    const inherited = this.orbitPointer !== null;
    if (inherited) {
      this.orbitPointer = null;
      this.orbitLast = null;
    }
    this.gesture = {
      startTime: performance.now(),
      centroid,
      spread: spreadOf(pts, centroid),
      travel: 0,
      maxTouches: this.touches.size,
      dragging: inherited,
    };
  }

  private rebaseGesture(): void {
    const g = this.gesture;
    if (!g) return;
    const pts = [...this.touches.values()];
    g.centroid = centroidOf(pts);
    g.spread = spreadOf(pts, g.centroid);
    if (this.touches.size > g.maxTouches) g.maxTouches = this.touches.size;
  }

  private updateGesture(): void {
    const g = this.gesture;
    if (!g) return;

    const pts = [...this.touches.values()];
    const centroid = centroidOf(pts);
    const spread = spreadOf(pts, centroid);
    const dx = centroid.x - g.centroid.x;
    const dy = centroid.y - g.centroid.y;

    g.travel += Math.hypot(dx, dy) + Math.abs(spread - g.spread);
    if (!g.dragging && g.travel > GESTURE_SLOP) {
      g.dragging = true;
      this.events.onOrbitStart?.();
    }

    if (g.dragging) {
      if (dx !== 0 || dy !== 0) this.events.onOrbit?.(dx, dy);
      if (spread > 0 && g.spread > 0) this.events.onZoom?.(spread / g.spread);
    }

    g.centroid = centroid;
    g.spread = spread;
  }

  private finishGesture(): void {
    const g = this.gesture;
    this.gesture = null;
    if (!g) return;

    if (g.dragging) {
      this.events.onOrbitEnd?.();
      return;
    }
    if (g.travel > TAP_SLOP || performance.now() - g.startTime > TAP_MAX_MS) return;
    if (g.maxTouches === 2) this.undo();
    else if (g.maxTouches === 3) this.redo();
  }

  private endGesture(): void {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    if (g.dragging) this.events.onOrbitEnd?.();
  }

  private queueFrame(): void {
    if (this.frameQueued) return;
    this.frameQueued = true;
    requestAnimationFrame(() => {
      this.frameQueued = false;
      this.paint();
    });
  }

  private paint(): void {
    this.ctx.clearRect(0, 0, this.pixelSize, this.pixelSize);
    this.ctx.drawImage(this.committed, 0, 0);
    if (this.active) paintStroke(this.ctx, this.active, this.scale);
  }

  private rebuild(): void {
    this.committedCtx.clearRect(0, 0, this.pixelSize, this.pixelSize);
    for (const stroke of this.strokes) paintStroke(this.committedCtx, stroke, this.scale);
    this.paint();
  }

  undo(): void {
    const stroke = this.strokes.pop();
    if (!stroke) return;
    this.redoStack.push(stroke);
    this.rebuild();
    this.events.onChange?.();
  }

  redo(): void {
    const stroke = this.redoStack.pop();
    if (!stroke) return;
    this.strokes.push(stroke);
    paintStroke(this.committedCtx, stroke, this.scale);
    this.paint();
    this.events.onChange?.();
  }

  clear(): void {
    if (this.strokes.length === 0) return;
    this.redoStack = this.strokes.slice().reverse();
    this.strokes = [];
    this.rebuild();
    this.events.onChange?.();
  }

  canUndo(): boolean {
    return this.strokes.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  isEmpty(): boolean {
    return this.strokes.length === 0;
  }

  get element(): HTMLCanvasElement {
    return this.canvas;
  }
}

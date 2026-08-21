import { LOGICAL_SIZE, paintStroke, type Stroke, type StrokePoint, type Tool } from './stroke';

export interface BrushSettings {
  tool: Tool;
  color: string;
  size: number;
  usePressure: boolean;
}

export interface InputStatus {
  pointerType: string;
  minPressure: number;
  maxPressure: number;
  samples: number;
}

export interface SurfaceEvents {
  onChange?: () => void;
  onOrbit?: (dx: number, dy: number) => void;
  onOrbitStart?: () => void;
  onOrbitEnd?: () => void;
  onInput?: (status: InputStatus) => void;
}

const PRESSURE_SMOOTHING = 0.55;
const MOUSE_PRESSURE = 0.55;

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
  private orbitLast: { x: number; y: number } | null = null;
  private orbitMode = false;

  private pixelSize = 0;
  private frameQueued = false;

  brush: BrushSettings = {
    tool: 'pen',
    color: '#1a1d24',
    size: 6,
    usePressure: true,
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
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setOrbitMode(active: boolean): void {
    this.orbitMode = active;
    this.canvas.style.cursor = active ? 'grab' : 'crosshair';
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
    if (this.orbitMode || e.button === 1 || (e.buttons & 2) !== 0) {
      this.orbitPointer = e.pointerId;
      this.orbitLast = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
      this.events.onOrbitStart?.();
      e.preventDefault();
      return;
    }
    if (e.button !== 0 || this.activePointer !== null) return;

    this.activePointer = e.pointerId;
    this.canvas.setPointerCapture(e.pointerId);
    this.smoothedPressure = e.pointerType === 'pen' ? Math.max(e.pressure, 0.001) : MOUSE_PRESSURE;
    this.inputStatus = {
      pointerType: e.pointerType,
      minPressure: Infinity,
      maxPressure: -Infinity,
      samples: 0,
    };

    const isEraser = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    this.active = {
      tool: isEraser ? 'eraser' : this.brush.tool,
      color: this.brush.color,
      size: this.brush.size,
      usePressure: this.brush.usePressure,
      points: [this.samplePoint(e)],
    };
    this.redoStack = [];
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
      this.active.points.push(this.samplePoint(sample));
    }
    this.queueFrame();
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.orbitPointer === e.pointerId) {
      this.orbitPointer = null;
      this.orbitLast = null;
      this.canvas.style.cursor = this.orbitMode ? 'grab' : 'crosshair';
      this.events.onOrbitEnd?.();
      return;
    }
    if (this.activePointer !== e.pointerId || !this.active) return;

    paintStroke(this.committedCtx, this.active, this.scale);
    this.strokes.push(this.active);
    this.active = null;
    this.activePointer = null;
    this.queueFrame();
    if (this.inputStatus && this.inputStatus.samples > 0) {
      this.events.onInput?.(this.inputStatus);
    }
    this.inputStatus = null;
    this.events.onChange?.();
  };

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

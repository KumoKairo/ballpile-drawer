import { OrbitCamera } from '../../core/camera';
import { computeFit, withZoom, IDENTITY_FIT, type FitTransform } from '../../core/framing';
import {
  loadPoses,
  mirrorPose,
  poseBoundingRadius,
  poseCentroid,
  type Pose,
} from '../../core/mannequin';
import { MannequinRenderer } from '../../core/renderer';
import { DrawingSurface, type InputStatus } from '../../drawing/surface';
import { clamp } from '../../core/vec3';

const ORBIT_SPEED = 0.008;
const WHEEL_SPEED = 0.0015;

const DEG = Math.PI / 180;
const REST_YAW_SPREAD = 180 * DEG;
const REST_PITCH_MIN = -20 * DEG;
const REST_PITCH_MAX = 30 * DEG;
const INTRO_ARC = 60 * DEG;
const INTRO_PITCH_RISE = 10 * DEG;
const INTRO_DURATION = 1500;
const PEEK_DRAWING_OPACITY = '0.15';
const MIN_DISTANCE_FACTOR = 1.15;

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing element #${id}`);
  return node as T;
}

export class BallpileApp {
  private poses: Pose[] = [];
  private index = 0;
  private mirrored = false;

  private camera = new OrbitCamera();
  private renderer = new MannequinRenderer();
  private surface: DrawingSurface;

  private modelCanvas = el<HTMLCanvasElement>('modelCanvas');
  private modelCtx: CanvasRenderingContext2D;
  private stage = el<HTMLDivElement>('stage');

  private fit: FitTransform = IDENTITY_FIT;
  private zoomPercent = 100;
  private restYaw = 0;
  private restPitch = 0;
  private spaceHeld = false;
  private rotateLocked = false;
  private introHandle: number | null = null;
  private pixelSize = 0;
  private modelHidden = false;

  private timerRunning = false;
  private timerSeconds = 0;
  private timerHandle: number | null = null;

  constructor() {
    const ctx = this.modelCanvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.modelCtx = ctx;

    this.surface = new DrawingSurface(el<HTMLCanvasElement>('drawCanvas'), {
      onChange: () => this.syncHistoryButtons(),
      onOrbit: (dx, dy) => {
        this.camera.orbit(-dx * ORBIT_SPEED, dy * ORBIT_SPEED);
        this.drawModel();
      },
      onOrbitStart: () => {
        this.cancelIntroOrbit();
        this.setDrawingDimmed(true);
      },
      onOrbitEnd: () => {
        if (!this.orbitActive()) this.setDrawingDimmed(false);
      },
      onZoom: (factor) => this.setZoom(this.zoomPercent * factor),
      onInput: (status) => this.reportInput(status),
      onActivity: () => this.cancelIntroOrbit(),
    });
  }

  async start(): Promise<void> {
    this.poses = await loadPoses(`${import.meta.env.BASE_URL}data/poses.json`);
    this.bindUi();
    this.bindKeyboard();
    this.observeSize();
    this.showPose(Math.floor(Math.random() * this.poses.length));
  }

  private currentPose(): Pose {
    const pose = this.poses[this.index];
    if (!pose) throw new Error('pose library is empty');
    return this.mirrored ? mirrorPose(pose) : pose;
  }

  private showPose(index: number): void {
    if (this.poses.length === 0) return;
    this.index = ((index % this.poses.length) + this.poses.length) % this.poses.length;
    this.mirrored = false;
    this.rollViewAngle();
    this.resetView();
    el('poseLabel').textContent = `${this.index + 1} / ${this.poses.length}`;
  }

  private get viewport() {
    return { width: this.pixelSize, height: this.pixelSize };
  }

  private prepareCamera(): void {
    const pose = this.currentPose();
    this.camera.setFromEyeTarget(pose.camera, pose.target, pose.fov);
    const centre = poseCentroid(pose);
    this.camera.target = centre;
    this.camera.distance = Math.max(
      this.camera.distance,
      poseBoundingRadius(pose, centre) * MIN_DISTANCE_FACTOR,
    );
  }

  private rollViewAngle(): void {
    this.prepareCamera();
    this.restYaw = this.camera.yaw + (Math.random() - 0.5) * REST_YAW_SPREAD;
    this.restPitch =
      REST_PITCH_MIN + Math.random() * (REST_PITCH_MAX - REST_PITCH_MIN);
  }

  private startIntroOrbit(): void {
    this.cancelIntroOrbit();

    const direction = Math.random() < 0.5 ? -1 : 1;
    const fromYaw = this.restYaw - direction * INTRO_ARC;
    const fromPitch = this.restPitch + INTRO_PITCH_RISE;
    const begunAt = performance.now();

    const step = (now: number): void => {
      const t = Math.min((now - begunAt) / INTRO_DURATION, 1);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.yaw = fromYaw + (this.restYaw - fromYaw) * e;
      this.camera.pitch = fromPitch + (this.restPitch - fromPitch) * e;
      this.drawModel();
      this.introHandle = t < 1 ? requestAnimationFrame(step) : null;
    };

    this.introHandle = requestAnimationFrame(step);
  }

  private cancelIntroOrbit(): void {
    if (this.introHandle === null) return;
    cancelAnimationFrame(this.introHandle);
    this.introHandle = null;
  }

  private orbitActive(): boolean {
    return this.spaceHeld || this.rotateLocked;
  }

  private syncOrbitMode(): void {
    const active = this.orbitActive();
    this.surface.setOrbitMode(active);
    this.setDrawingDimmed(active);
    el('modeDraw').classList.toggle('active', !this.rotateLocked);
    el('modeRotate').classList.toggle('active', this.rotateLocked);
  }

  private setDrawingDimmed(dimmed: boolean): void {
    this.surface.element.style.opacity = dimmed ? PEEK_DRAWING_OPACITY : '';
  }

  private refit(): void {
    if (this.pixelSize === 0) return;
    this.fit = computeFit(this.camera, this.currentPose(), this.viewport, 1);
  }

  private resetView(): void {
    this.prepareCamera();
    this.refit();
    this.setZoom(100);
    this.startIntroOrbit();
  }

  private applyZoom(): void {
    this.drawModel();
  }

  private setZoom(percent: number): void {
    this.zoomPercent = clamp(percent, 40, 180);
    const rounded = Math.round(this.zoomPercent);
    el<HTMLInputElement>('modelScale').value = String(rounded);
    el('modelScaleValue').textContent = `${rounded}%`;
    this.applyZoom();
  }

  private drawModel(): void {
    if (this.pixelSize === 0) return;
    this.modelCtx.clearRect(0, 0, this.pixelSize, this.pixelSize);
    if (this.modelHidden) return;
    this.renderer.render(
      this.modelCtx,
      this.currentPose(),
      this.camera,
      this.viewport,
      1,
      withZoom(this.fit, this.zoomPercent / 100, this.viewport),
    );
  }

  private observeSize(): void {
    const apply = (): void => {
      const wrap = this.stage.parentElement;
      if (!wrap) return;
      const style = getComputedStyle(wrap);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const availWidth = wrap.clientWidth - padX;
      const availHeight = wrap.clientHeight - padY - 34;
      const size = Math.max(240, Math.floor(Math.min(availWidth, availHeight)));

      this.stage.style.width = `${size}px`;
      this.stage.style.height = `${size}px`;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.pixelSize = Math.round(size * dpr);
      this.modelCanvas.width = this.pixelSize;
      this.modelCanvas.height = this.pixelSize;
      this.surface.resize(size, dpr);
      this.refit();
      this.drawModel();
    };

    new ResizeObserver(apply).observe(this.stage.parentElement ?? document.body);
    window.addEventListener('resize', apply);
    apply();
  }

  private bindUi(): void {
    el('posePrev').onclick = () => this.showPose(this.index - 1);
    el('poseNext').onclick = () => this.showPose(this.index + 1);
    el('poseRandom').onclick = () => this.showPose(Math.floor(Math.random() * this.poses.length));

    el('modeDraw').onclick = () => {
      this.rotateLocked = false;
      this.syncOrbitMode();
    };
    el('modeRotate').onclick = () => {
      this.rotateLocked = true;
      this.syncOrbitMode();
    };

    el('mirrorPose').onclick = () => {
      this.mirrored = !this.mirrored;
      this.camera.target = poseCentroid(this.currentPose());
      this.refit();
      this.drawModel();
    };
    el('resetView').onclick = () => this.resetView();

    const penBtn = el('toolPen');
    const eraserBtn = el('toolEraser');
    const setTool = (tool: 'pen' | 'eraser'): void => {
      this.surface.brush.tool = tool;
      penBtn.classList.toggle('active', tool === 'pen');
      eraserBtn.classList.toggle('active', tool === 'eraser');
    };
    penBtn.onclick = () => setTool('pen');
    eraserBtn.onclick = () => setTool('eraser');

    const size = el<HTMLInputElement>('brushSize');
    size.oninput = () => {
      this.surface.brush.size = Number(size.value);
      el('sizeValue').textContent = size.value;
    };

    const color = el<HTMLInputElement>('brushColor');
    color.oninput = () => {
      this.surface.brush.color = color.value;
    };

    const smoothing = el<HTMLInputElement>('brushSmoothing');
    smoothing.oninput = () => {
      this.surface.brush.smoothing = Number(smoothing.value);
      el('smoothingValue').textContent = smoothing.value;
    };

    const pressure = el<HTMLInputElement>('usePressure');
    pressure.onchange = () => {
      this.surface.brush.usePressure = pressure.checked;
    };

    const palm = el<HTMLInputElement>('palmRejection');
    palm.onchange = () => this.surface.setPalmRejection(palm.checked);

    const opacity = el<HTMLInputElement>('modelOpacity');
    opacity.oninput = () => {
      this.renderer.setStyle({ opacity: Number(opacity.value) / 100 });
      el('opacityValue').textContent = `${opacity.value}%`;
      this.drawModel();
    };

    const scale = el<HTMLInputElement>('modelScale');
    scale.oninput = () => this.setZoom(Number(scale.value));

    const rings = el<HTMLInputElement>('showRings');
    rings.onchange = () => {
      this.renderer.setStyle({ showRings: rings.checked });
      this.drawModel();
    };

    const hide = el<HTMLInputElement>('hideModel');
    hide.onchange = () => {
      this.modelHidden = hide.checked;
      this.drawModel();
    };

    el('undoBtn').onclick = () => this.surface.undo();
    el('redoBtn').onclick = () => this.surface.redo();
    el('clearBtn').onclick = () => this.surface.clear();
    el('exportBtn').onclick = () => this.exportPng();

    el('timerToggle').onclick = () => this.toggleTimer();
    el('timerReset').onclick = () => this.resetTimer();

    this.stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.setZoom(this.zoomPercent * Math.exp(-e.deltaY * WHEEL_SPEED));
      },
      { passive: false },
    );

    this.detectPressure();
    this.syncHistoryButtons();
    this.syncOrbitMode();
  }

  private detectPressure(): void {
    const note = el('pressureNote');
    note.textContent = window.PointerEvent
      ? 'Draw a stroke to check pen pressure.'
      : 'This browser has no pointer events, so pressure is unavailable.';
  }

  private reportInput(status: InputStatus): void {
    const note = el('pressureNote');
    const range = status.maxPressure - status.minPressure;
    const dropped = status.refused > 0 ? ` Dropped ${status.refused} stray inputs.` : '';

    if (status.pointerType !== 'pen') {
      note.classList.remove('ok');
      note.textContent =
        `Input reported as "${status.pointerType}", not a pen, so there is no pressure. ` +
        'If this is your tablet, turn on Windows Ink in the driver.' + dropped;
      return;
    }

    if (range < 0.02) {
      note.classList.remove('ok');
      note.textContent =
        `Pen detected but pressure was flat at ${status.maxPressure.toFixed(2)}. ` +
        'Check the pressure curve and Windows Ink in the driver.' + dropped;
      return;
    }

    note.classList.toggle('ok', dropped === '');
    note.textContent =
      `Pen pressure working: ${status.minPressure.toFixed(2)} to ` +
      `${status.maxPressure.toFixed(2)} over ${status.samples} samples.` + dropped;
  }

  private syncHistoryButtons(): void {
    el<HTMLButtonElement>('undoBtn').disabled = !this.surface.canUndo();
    el<HTMLButtonElement>('redoBtn').disabled = !this.surface.canRedo();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;

      if (e.code === 'Space') {
        if (!e.repeat) {
          this.spaceHeld = true;
          this.syncOrbitMode();
        }
        e.preventDefault();
        return;
      }

      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.surface.redo();
        else this.surface.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        this.surface.redo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          this.surface.clear();
          break;
        case 'ArrowLeft':
          this.showPose(this.index - 1);
          break;
        case 'ArrowRight':
          this.showPose(this.index + 1);
          break;
        default:
          if (key === 'r') this.showPose(Math.floor(Math.random() * this.poses.length));
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return;
      this.spaceHeld = false;
      this.syncOrbitMode();
    });

    window.addEventListener('blur', () => {
      this.spaceHeld = false;
      this.syncOrbitMode();
    });
  }

  private toggleTimer(): void {
    this.timerRunning = !this.timerRunning;
    el('timerToggle').textContent = this.timerRunning ? 'Pause' : 'Start';
    if (this.timerRunning) {
      this.timerHandle = window.setInterval(() => {
        this.timerSeconds += 1;
        this.renderTimer();
      }, 1000);
    } else if (this.timerHandle !== null) {
      window.clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
  }

  private resetTimer(): void {
    if (this.timerRunning) this.toggleTimer();
    this.timerSeconds = 0;
    this.renderTimer();
  }

  private renderTimer(): void {
    const m = Math.floor(this.timerSeconds / 60);
    const s = this.timerSeconds % 60;
    el('timerDisplay').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  private exportPng(): void {
    const out = document.createElement('canvas');
    out.width = this.pixelSize;
    out.height = this.pixelSize;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(this.modelCanvas, 0, 0);
    ctx.drawImage(this.surface.element, 0, 0);

    const link = document.createElement('a');
    link.download = `ballpile-${String(this.index + 1).padStart(3, '0')}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  }
}

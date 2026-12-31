import { Plane, Raycaster, Vector2, Vector3, type Camera } from 'three';
import { PLAYER_BOUNDS } from './PlayerController';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** Metres of paddle travel for a drag across one reference width (px). */
const TOUCH_REFERENCE = 420;
const TOUCH_TRAVEL = 2.5;

/**
 * Maps mouse and touch onto the paddle's control plane.
 * Mouse: the paddle sits under the cursor (raycast onto the plane at paddle height).
 * Touch: relative dragging, so the finger never hides the paddle.
 */
export class PointerInput {
  readonly target = new Vector3(0.25, 0, 1.7);
  /** Forward/back hand position without paddle limits, used to measure swing speed. */
  handZ = 1.7;
  enabled = false;
  private readonly abort = new AbortController();
  private readonly plane = new Plane(new Vector3(0, 1, 0), -0.95);
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly hit = new Vector3();
  private readonly last = new Vector2();
  private activeTouch: number | null = null;

  constructor(private readonly element: HTMLElement, private readonly camera: Camera, private readonly onServe: () => void,
    /** Reports real mouse or touch use, with the distance moved in pixels. */
    private readonly onUse: (distance: number) => void) {
    const opts = { signal: this.abort.signal };
    element.addEventListener('pointerdown', (e) => this.down(e), opts);
    element.addEventListener('pointermove', (e) => this.move(e), opts);
    element.addEventListener('pointerup', (e) => this.up(e, true), opts);
    element.addEventListener('pointercancel', (e) => this.up(e, false), opts);
    element.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
    element.addEventListener('touchmove', (e) => { if (this.enabled) e.preventDefault(); }, { ...opts, passive: false });
  }

  private down(e: PointerEvent): void {
    if (!this.enabled) return;
    this.onUse(Infinity);
    if (e.pointerType === 'mouse') {
      this.mapMouse(e);
      if (e.button === 0) this.onServe();
      return;
    }
    if (this.activeTouch !== null) return;
    this.activeTouch = e.pointerId;
    this.last.set(e.clientX, e.clientY);
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone (very quick taps); dragging still works without capture.
    }
  }

  private move(e: PointerEvent): void {
    if (!this.enabled) return;
    this.onUse(Math.hypot(e.movementX, e.movementY));
    if (e.pointerType === 'mouse') {
      this.mapMouse(e);
      return;
    }
    if (e.pointerId !== this.activeTouch) return;
    const scale = TOUCH_TRAVEL / Math.min(TOUCH_REFERENCE, window.innerWidth);
    this.handZ += (e.clientY - this.last.y) * scale;
    this.set(this.target.x + (e.clientX - this.last.x) * scale, this.target.z + (e.clientY - this.last.y) * scale);
    this.last.set(e.clientX, e.clientY);
  }

  private up(e: PointerEvent, completed: boolean): void {
    if (e.pointerId !== this.activeTouch) return;
    this.activeTouch = null;
    if (completed && this.enabled) this.onServe();
  }

  private mapMouse(e: PointerEvent): void {
    this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
    this.ray.setFromCamera(this.ndc, this.camera);
    if (this.ray.ray.intersectPlane(this.plane, this.hit)) {
      this.handZ = clamp(this.hit.z, -1.5, 3);
      this.set(this.hit.x, this.hit.z);
    }
    else this.set(this.target.x, PLAYER_BOUNDS.minZ);
  }

  private set(x: number, z: number): void {
    this.target.x = clamp(x, PLAYER_BOUNDS.minX, PLAYER_BOUNDS.maxX);
    this.target.z = clamp(z, PLAYER_BOUNDS.minZ, PLAYER_BOUNDS.maxZ);
  }

  reset(): void {
    this.activeTouch = null;
    this.target.set(0.25, 0, 1.7);
    this.handZ = 1.7;
  }

  dispose(): void {
    this.abort.abort();
  }
}

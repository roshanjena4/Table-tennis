import gsap from 'gsap';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

export type CameraMode = 'menu' | 'match' | 'result';

interface Shot {
  pos: Vector3;
  look: Vector3;
  fov: number;
}

const shot = (): Shot => ({ pos: new Vector3(), look: new Vector3(), fov: 45 });

/** Half width in metres that must stay visible at the player's end of the table. */
const NEEDED_HALF_WIDTH = 1.22;

/** Third-person camera with calm follow and blended transitions between game screens. */
export class CameraRig {
  readonly camera = new PerspectiveCamera(45, 1, 0.05, 80);
  private mode: CameraMode = 'menu';
  private readonly from = shot();
  private readonly live = shot();
  private readonly current = shot();
  private readonly blend = { t: 1 };
  private readonly follow = new Vector3();
  private time = 0;
  /** Who the result screen looks at. */
  private readonly star = new Vector3(0, 0, 2);

  setStar(position: Vector3): void {
    this.star.copy(position);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: CameraMode, duration = 1.5): void {
    if (mode === this.mode && this.blend.t === 1) return;
    this.mode = mode;
    this.from.pos.copy(this.current.pos);
    this.from.look.copy(this.current.look);
    this.from.fov = this.current.fov;
    gsap.killTweensOf(this.blend);
    this.blend.t = 0;
    gsap.to(this.blend, { t: 1, duration, ease: 'power2.inOut' });
  }

  update(dt: number, focusX: number, ballX: number): void {
    this.time += dt;
    const k = 1 - Math.exp(-3 * dt);
    this.follow.x += (focusX * 0.24 - this.follow.x) * k;
    this.follow.y += (ballX * 0.1 - this.follow.y) * k;
    this.compose();
    const c = this.current;
    c.pos.lerpVectors(this.from.pos, this.live.pos, this.blend.t);
    c.look.lerpVectors(this.from.look, this.live.look, this.blend.t);
    c.fov = MathUtils.lerp(this.from.fov, this.live.fov, this.blend.t);
    if (this.blend.t === 1) {
      c.pos.copy(this.live.pos);
      c.look.copy(this.live.look);
      c.fov = this.live.fov;
    }
    this.camera.position.copy(c.pos);
    this.camera.lookAt(c.look);
    if (Math.abs(this.camera.fov - c.fov) > 1e-3) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private compose(): void {
    const { pos, look } = this.live;
    const portrait = this.camera.aspect < 1;
    if (this.mode === 'match') {
      // Portrait screens get a wider lens first, then more distance.
      const wanted = 2 * Math.atan(Math.tan(MathUtils.degToRad(24)) / this.camera.aspect);
      this.live.fov = MathUtils.clamp(MathUtils.radToDeg(wanted), 38, 60);
      const halfH = Math.tan(MathUtils.degToRad(this.live.fov / 2)) * this.camera.aspect;
      const distance = Math.max(2.75, NEEDED_HALF_WIDTH / halfH);
      const extra = distance - 2.75;
      pos.set(this.follow.x + 0.12, 2.5 + extra * 0.6, 1.35 + distance);
      look.set(this.follow.x * 0.55 + this.follow.y + 0.05, 0.74, portrait ? 0.2 : -0.2);
    } else if (this.mode === 'menu') {
      const a = 0.62 + Math.sin(this.time * 0.11) * 0.28;
      const r = portrait ? 6.2 : 4.6;
      pos.set(Math.sin(a) * r, 1.75, Math.cos(a) * r);
      // Keep the table on the right, away from the menu column (or above it on phones).
      if (portrait) look.set(0, 0.1, 0);
      else look.set(-Math.cos(a) * 1.05, 0.95, Math.sin(a) * 1.05);
      this.live.fov = portrait ? 52 : 42;
    } else {
      const { x, z } = this.star;
      const s = Math.sign(z) || 1;
      const drift = Math.sin(this.time * 0.25) * 0.18;
      const r = portrait ? 1.35 : 1;
      pos.set(x + 2.5 * r, 1.6, z - s * (1.75 * r + drift));
      // Aim beside the winner so the result panel does not cover them (below them on phones).
      if (portrait) look.set(x, 0.35, z);
      else look.set(x + s * 0.4, 1.0, z + 0.62);
      this.live.fov = portrait ? 56 : 40;
    }
  }

  /** Places the camera without blending (first frame). */
  snap(mode: CameraMode): void {
    this.mode = mode;
    this.blend.t = 1;
    this.compose();
  }

  dispose(): void {
    gsap.killTweensOf(this.blend);
  }
}

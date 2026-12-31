import { Vector3 } from 'three';
import { PLAYER_BOUNDS } from './PlayerController';
import type { ShotKind } from './PlayerShot';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Direction = 'left' | 'right' | 'up' | 'down';
type Stroke = Exclude<ShotKind, 'block'>;

const MOVES: Record<string, Direction> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down',
};
const STROKES: Record<string, Stroke> = { Space: 'drive', KeyX: 'power', KeyC: 'slice' };

/**
 * `forward` is the swing the shot model sees (m/s, negative = pulling back), `move` how fast
 * the paddle travels. A slice retreats slowly, or the ball would not catch up with it.
 */
const SWINGS: Record<Stroke, { forward: number; move: number; time: number }> = {
  drive: { forward: 2.2, move: 2.2, time: 0.3 },
  power: { forward: 5, move: 5, time: 0.17 },
  slice: { forward: -1.4, move: -0.5, time: 0.42 },
};
/** Sideways speed that a held direction adds to a stroke. */
const ANGLE_SPEED = 2;
const SPEED_X = 2.6;
const SPEED_Z = 1.7;
/** A stroke steers onto the ball only from this close; further away it misses. */
const STEER_RANGE = 0.22;
const STEER_SPEED = 2.5;

/** Keyboard control: directions move the paddle, stroke keys swing it. Knows nothing about the DOM. */
export class KeyboardInput {
  /** True while the keyboard, not the pointer, controls the paddle. */
  active = false;
  x = 0.25;
  private baseZ = 1.65;
  private offset = 0;
  private hold = 0;
  private readonly held = new Set<string>();
  private stroke: { kind: Stroke; age: number } | null = null;
  private readonly swingVel = new Vector3();

  static handles(code: string): boolean {
    return code in MOVES || code in STROKES;
  }

  get z(): number {
    return this.baseZ + this.offset;
  }

  /** Swing seen by the shot model: a stroke with its angle, or zero (a block) between strokes. */
  get swing(): Vector3 {
    this.swingVel.set(0, 0, 0);
    if (this.stroke) this.swingVel.set(this.axis('left', 'right') * ANGLE_SPEED, 0, -SWINGS[this.stroke.kind].forward);
    return this.swingVel;
  }

  /** Takes over from the pointer at the paddle's current position. */
  activate(x: number, z: number): void {
    if (this.active) return;
    this.active = true;
    this.x = x;
    this.baseZ = clamp(z, 1.2, PLAYER_BOUNDS.maxZ);
    this.offset = 0;
    this.stroke = null;
  }

  press(code: string): void {
    if (code in MOVES) this.held.add(code);
  }

  release(code: string): void {
    this.held.delete(code);
  }

  swingKey(code: string): void {
    const kind = STROKES[code];
    if (kind && !this.stroke) this.stroke = { kind, age: 0 };
  }

  releaseAll(): void {
    this.held.clear();
    this.stroke = null;
  }

  reset(): void {
    this.releaseAll();
    this.active = false;
    this.offset = 0;
  }

  private axis(negative: Direction, positive: Direction): number {
    let v = 0;
    const seen = new Set([...this.held].map((c) => MOVES[c]));
    if (seen.has(negative)) v -= 1;
    if (seen.has(positive)) v += 1;
    return v;
  }

  /** @param ballX where the ball will cross the paddle's depth, if it is on its way. */
  update(dt: number, ballX: number | null): void {
    if (this.stroke) {
      // While swinging, left and right aim the shot instead of moving the paddle off the ball.
      const { move, time } = SWINGS[this.stroke.kind];
      this.offset -= move * dt;
      if (ballX !== null && Math.abs(ballX - this.x) < STEER_RANGE) {
        this.x += clamp(ballX - this.x, -STEER_SPEED * dt, STEER_SPEED * dt);
      }
      this.stroke.age += dt;
      if (this.stroke.age >= time) this.stroke = null;
    } else {
      this.offset *= Math.exp(-9 * dt);
      const dx = this.axis('left', 'right');
      const dz = this.axis('up', 'down');
      // Short taps move slowly for fine positioning, held keys reach full speed.
      this.hold = dx === 0 && dz === 0 ? 0 : this.hold + dt;
      const ramp = Math.min(1, 0.4 + this.hold * 5);
      this.x += dx * SPEED_X * ramp * dt;
      this.baseZ += dz * SPEED_Z * ramp * dt;
    }
    this.x = clamp(this.x, PLAYER_BOUNDS.minX, PLAYER_BOUNDS.maxX);
    this.baseZ = clamp(this.baseZ, 1.2, PLAYER_BOUNDS.maxZ);
  }
}

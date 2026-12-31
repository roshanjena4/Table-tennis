import { Vector3 } from 'three';
import { Paddle } from '../physics/Paddle';
import type { PredictedPath } from '../physics/Trajectory';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Region in which the player's paddle may move (metres). */
export const PLAYER_BOUNDS = { minX: -1.25, maxX: 1.25, minZ: 0.9, maxZ: 2.25 } as const;

const FOLLOW = 30;
const MAX_SPEED = 8;
const MAX_ACCEL = 260;
const REST_Y = 0.95;

/**
 * Moves the player's paddle towards the pointer with limited speed and acceleration.
 * The pointer controls x and z; height follows the incoming ball's flight because a
 * mouse has only two axes. Positioning and swinging stay entirely up to the player.
 */
export class PlayerController {
  readonly paddle = new Paddle('player', 0.1);
  readonly target = new Vector3(0.25, REST_Y, 1.7);
  private readonly velocity = new Vector3();
  private readonly desired = new Vector3();
  private readonly restNormal = new Vector3(0, 0.12, -1).normalize();
  private incoming: PredictedPath | null = null;
  /** Seconds since the incoming path was predicted. */
  private pathAge = 0;
  /** Hand position without the paddle's limits, so a flick that overshoots them keeps its speed. */
  private handZ = 1.7;
  private lastHandZ = 1.7;
  /** Smoothed pointer speed along z, m/s. */
  private pointerSpeedZ = 0;
  /** Recent peak forward speed; a flick usually ends just before contact. */
  private flick = 0;
  private readonly swingVel = new Vector3();
  /** Set by the keyboard, whose strokes state the swing directly. */
  swingOverride: Vector3 | null = null;

  constructor() {
    this.paddle.teleport(this.target.x, REST_Y, this.target.z);
  }

  setPointer(x: number, z: number, handZ = z): void {
    this.handZ = handZ;
    this.target.x = clamp(x, PLAYER_BOUNDS.minX, PLAYER_BOUNDS.maxX);
    this.target.z = clamp(z, PLAYER_BOUNDS.minZ, PLAYER_BOUNDS.maxZ);
  }

  /** Sideways position at which the bounced ball will cross the paddle's depth, if it is coming. */
  get arrivalX(): number | null {
    if (!this.incoming) return null;
    let x: number | null = null;
    for (const s of this.incoming.samples) {
      if (s.bounces !== 1 || s.t < this.pathAge) continue;
      x = s.x;
      if (s.z >= this.paddle.pos.z) break;
    }
    return x;
  }

  /** Updated by the simulation whenever the ball starts a new flight towards the player. */
  setIncoming(path: PredictedPath | null): void {
    this.incoming = path;
    this.pathAge = 0;
  }

  step(dt: number): void {
    this.pathAge += dt;
    const pointerZ = (this.handZ - this.lastHandZ) / dt;
    this.lastHandZ = this.handZ;
    this.pointerSpeedZ += (pointerZ - this.pointerSpeedZ) * (1 - Math.exp(-25 * dt));
    this.flick = Math.max(-this.pointerSpeedZ, this.flick * Math.exp(-8 * dt));
    const p = this.paddle;
    p.prevPos.copy(p.pos);
    this.desired.set(this.target.x - p.pos.x, 0, Math.max(this.target.z, this.minDepth()) - p.pos.z);
    this.desired.multiplyScalar(FOLLOW).clampLength(0, MAX_SPEED);
    this.desired.sub(this.velocity).clampLength(0, MAX_ACCEL * dt);
    this.velocity.add(this.desired);
    p.pos.addScaledVector(this.velocity, dt);
    p.pos.y += (this.trackedHeight() - p.pos.y) * (1 - Math.exp(-45 * dt));
    p.turnTowards(this.restNormal, 9, dt);
    p.finishStep(dt);
  }

  /**
   * The player's swing. Normally the paddle's own velocity; while minDepth() holds the
   * paddle behind the bounce, the forward/back part comes from the player's hand instead.
   */
  get swing(): Vector3 {
    if (this.swingOverride) return this.swingOverride;
    this.swingVel.copy(this.paddle.vel);
    const held = this.target.z < this.minDepth() + 0.02;
    const pulling = this.pointerSpeedZ > 0.3;
    if (held && !pulling) this.swingVel.z = -Math.min(this.flick, MAX_SPEED);
    // A pull counts at once, even while the paddle is still turning around.
    else if (pulling) this.swingVel.z = Math.max(this.swingVel.z, Math.min(this.pointerSpeedZ, 3));
    return this.swingVel;
  }

  /** Used by the serve animation, which drives the paddle directly. */
  drive(pos: Vector3, dt: number): void {
    const p = this.paddle;
    p.prevPos.copy(p.pos);
    p.pos.lerp(pos, 1 - Math.exp(-26 * dt));
    this.velocity.copy(p.pos).sub(p.prevPos).divideScalar(dt).clampLength(0, MAX_SPEED);
    this.velocity.y = 0;
    p.turnTowards(this.restNormal, 9, dt);
    p.finishStep(dt);
  }

  /** Stay behind the bounce so a deep ball is not volleyed by accident. */
  private minDepth(): number {
    const first = this.incoming?.bounces[0];
    return first && first.z > 0 ? clamp(first.z + 0.14, PLAYER_BOUNDS.minZ, 1.6) : PLAYER_BOUNDS.minZ;
  }

  /** Height at which the ball will meet the paddle, given the paddle's current motion. */
  private trackedHeight(): number {
    const path = this.incoming;
    if (!path || path.bounces.length === 0) return REST_Y;
    const { pos, vel } = this.paddle;
    let y: number | null = null;
    for (const s of path.samples) {
      const ahead = s.t - this.pathAge;
      if (s.bounces !== 1 || ahead < 0) continue;
      y = s.y;
      // While waiting, expect a forward swing that meets the ball about 20 cm earlier;
      // the expectation fades as the ball arrives, so a still paddle blocks correctly.
      const swing = Math.max(0.22 * Math.min(1, ahead / 0.1), -vel.z * Math.min(ahead, 0.05));
      if (s.z >= pos.z - swing) break;
    }
    return clamp(y ?? pos.y, pos.z < 1.5 ? 0.84 : 0.5, 1.55);
  }
}

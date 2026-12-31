import { Vector3 } from 'three';
import { PHYSICS, sideSign, type Side } from '../config';
import type { BallState } from '../physics/BallPhysics';

export type ServeStage = 'none' | 'ready' | 'toss';

const TOSS_HEIGHT = 0.34;
const HOLD_Y = 0.98;
const CONTACT_Y = 1.0;
const TOSS_SPEED = Math.sqrt(2 * PHYSICS.gravity * TOSS_HEIGHT);
/** Seconds from release until the ball falls back to contact height. */
export const TOSS_TIME =
  TOSS_SPEED / PHYSICS.gravity + Math.sqrt((2 * (HOLD_Y + TOSS_HEIGHT - CONTACT_Y)) / PHYSICS.gravity);

/** Owns the ball between points: held in the free hand, tossed, then struck. */
export class ServeManager {
  stage: ServeStage = 'none';
  server: Side = 'player';
  /** Time since the current stage began. */
  time = 0;
  readonly holdPos = new Vector3();

  prepare(server: Side): void {
    this.stage = 'ready';
    this.server = server;
    this.time = 0;
    const s = sideSign(server);
    this.holdPos.set(0.2 * s, HOLD_Y, 1.56 * s);
  }

  toss(): boolean {
    if (this.stage !== 'ready') return false;
    this.stage = 'toss';
    this.time = 0;
    return true;
  }

  cancel(): void {
    this.stage = 'none';
  }

  /** Moves the held/tossed ball. Returns true on the step where it must be struck. */
  step(ball: BallState, dt: number): boolean {
    this.time += dt;
    ball.omega.set(0, 0, 0);
    if (this.stage === 'ready') {
      ball.pos.copy(this.holdPos);
      ball.vel.set(0, 0, 0);
      return false;
    }
    const t = Math.min(this.time, TOSS_TIME);
    ball.pos.copy(this.holdPos);
    ball.pos.y = HOLD_Y + TOSS_SPEED * t - 0.5 * PHYSICS.gravity * t * t;
    ball.vel.set(0, TOSS_SPEED - PHYSICS.gravity * t, 0);
    if (this.time < TOSS_TIME) return false;
    this.stage = 'none';
    return true;
  }
}

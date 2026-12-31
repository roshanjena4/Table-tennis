import { Vector3 } from 'three';
import { TABLE } from '../config';
import { cloneBall, solvePaddle, type BallState, type PaddleSolution } from '../physics/BallPhysics';
import type { Paddle } from '../physics/Paddle';
import { makeSpin } from '../physics/spin';
import { solveLaunch } from '../physics/Trajectory';

/**
 * How much the game helps the player find the right racket angle and speed.
 * A mouse only gives x/z motion, so wrist angle is inferred; the remainder
 * is the player's raw paddle velocity and produces genuine mishits.
 */
const ASSIST = 0.93;
const SPIN_READING = 0.85;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface ShotIntent {
  targetX: number;
  targetZ: number;
  time: number;
  top: number;
  side: number;
  power: number;
}

/** Translates the paddle's motion and contact point into what the player was trying to do. */
export function readIntent(paddleVel: Vector3, offsetX: number): ShotIntent {
  const forward = -paddleVel.z;
  const lateral = paddleVel.x;
  const power = clamp((forward + 0.2) / 4.6, 0, 1);
  const overswing = Math.max(0, forward - 6.5) * 0.12;
  const wild = Math.max(0, Math.abs(lateral) - 4.5) * 0.12 * Math.sign(lateral);
  const slice = clamp((-forward - 0.5) / 2.5, 0, 1);
  return {
    targetX: 0.6 * Math.tanh(lateral * 0.45) + offsetX * 1.4 + wild,
    targetZ: -(0.76 + 0.26 * power + overswing),
    time: 0.7 - 0.29 * power + 0.12 * slice,
    top: slice > 0 ? -140 * slice : 35 + 190 * power,
    side: clamp(-lateral * 22, -110, 110),
    power,
  };
}

export type ShotKind = 'block' | 'drive' | 'power' | 'slice';
export type ShotAngle = 'left' | 'right';

/** Names a swing the way the shot guide describes it. */
export function classifyShot(paddleVel: Vector3): { kind: ShotKind; angle: ShotAngle | null } {
  const forward = -paddleVel.z;
  const kind = forward < -0.5 ? 'slice' : forward < 0.5 ? 'block' : forward < 3.6 ? 'drive' : 'power';
  const angle = Math.abs(paddleVel.x) < 0.9 ? null : paddleVel.x < 0 ? 'left' : 'right';
  return { kind, angle };
}

/** Effective racket face and velocity for a player contact. */
export function planPlayerContact(paddle: Paddle, swing: Vector3, ball: BallState): PaddleSolution & { intent: ShotIntent } {
  const offsetX = ball.pos.x - paddle.pos.x;
  const intent = readIntent(swing, offsetX);
  const omega = makeSpin(intent.targetX - ball.pos.x, intent.targetZ - ball.pos.z, intent.top, intent.side);
  const out = solveLaunch({
    from: ball.pos, targetX: intent.targetX, targetZ: intent.targetZ, time: intent.time, omega,
  });
  const perceived = cloneBall(ball);
  perceived.omega.multiplyScalar(SPIN_READING);
  const ideal = solvePaddle(perceived, out, omega);
  // Unassisted share: compare the real swing with a neutral blocking swing.
  const neutral = new Vector3(ideal.velocity.x, ideal.velocity.y, -Math.max(intent.power * 4.4, -swing.z - 2));
  const raw = swing.clone();
  raw.y = neutral.y;
  ideal.velocity.addScaledVector(raw.sub(neutral), 1 - ASSIST);
  // Off-centre hits lose control: the racket twists around its handle.
  const rim = clamp((Math.hypot(offsetX, ball.pos.y - paddle.pos.y) - 0.055) / 0.05, 0, 1);
  ideal.velocity.multiplyScalar(1 - 0.1 * rim);
  return { ...ideal, intent };
}

/** Where a player's serve should land for a given pointer position. */
export function serveTarget(pointerX: number, pointerZ: number): { x: number; z: number } {
  const depth = clamp((1.9 - pointerZ) / 0.8, 0, 1);
  return { x: clamp(pointerX * 0.65, -TABLE.halfWidth + 0.14, TABLE.halfWidth - 0.14), z: -(0.6 + 0.58 * depth) };
}

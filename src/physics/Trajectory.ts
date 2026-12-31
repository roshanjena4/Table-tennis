import { Vector3 } from 'three';
import { BALL, PHYSICS, TABLE } from '../config';
import { applyFlightForces, cloneBall, MATERIALS, resolveContact, type BallState } from './BallPhysics';

export const BALL_ON_TABLE_Y = TABLE.height + BALL.radius;
const NET_CLEAR_Y = TABLE.height + TABLE.netHeight + BALL.radius;
const STEP = PHYSICS.step;
const UP = new Vector3(0, 1, 0);
const STILL = new Vector3();

export interface PathSample {
  t: number;
  x: number;
  y: number;
  z: number;
  /** Number of table bounces before this sample. */
  bounces: number;
}

export interface Bounce {
  t: number;
  x: number;
  z: number;
}

export interface PredictedPath {
  samples: PathSample[];
  bounces: Bounce[];
}

const overTable = (p: Vector3): boolean =>
  Math.abs(p.x) <= TABLE.halfWidth && Math.abs(p.z) <= TABLE.halfLength;

/** Simulates the ball forward with the same flight and bounce model as the live game (net ignored). */
export function predictPath(ball: BallState, maxTime = 2, maxBounces = 2): PredictedPath {
  const b = cloneBall(ball);
  const samples: PathSample[] = [];
  const bounces: Bounce[] = [];
  const n = Math.ceil(maxTime / STEP);
  for (let i = 0; i <= n; i++) {
    const t = i * STEP;
    if (i % 2 === 0) samples.push({ t, x: b.pos.x, y: b.pos.y, z: b.pos.z, bounces: bounces.length });
    applyFlightForces(b, STEP);
    const prevY = b.pos.y;
    b.pos.addScaledVector(b.vel, STEP);
    if (b.vel.y < 0 && prevY >= BALL_ON_TABLE_Y && b.pos.y < BALL_ON_TABLE_Y && overTable(b.pos)) {
      if (bounces.length >= maxBounces) break;
      bounces.push({ t, x: b.pos.x, z: b.pos.z });
      b.pos.y = BALL_ON_TABLE_Y;
      resolveContact(b, UP, STILL, MATERIALS.table);
    }
    if (b.pos.y < 0.05) break;
  }
  return { samples, bounces };
}

interface Landing {
  t: number;
  x: number;
  z: number;
  /** Height above the net cord when crossing z = 0 (negative = into the net). */
  netClearance: number;
  state: BallState;
}

/** Flies the ball until it descends through table height, regardless of table bounds. */
function flyToPlane(pos: Vector3, vel: Vector3, omega: Vector3): Landing {
  const b: BallState = { pos: pos.clone(), vel: vel.clone(), omega: omega.clone() };
  let netClearance = Infinity;
  let t = 0;
  for (let i = 0; i < 720; i++) {
    applyFlightForces(b, STEP);
    const pz = b.pos.z;
    const py = b.pos.y;
    b.pos.addScaledVector(b.vel, STEP);
    t += STEP;
    if (pz !== 0 && Math.sign(pz) !== Math.sign(b.pos.z)) {
      const k = pz / (pz - b.pos.z);
      netClearance = py + (b.pos.y - py) * k - NET_CLEAR_Y;
    }
    if (b.vel.y < 0 && b.pos.y <= BALL_ON_TABLE_Y) break;
  }
  return { t, x: b.pos.x, z: b.pos.z, netClearance, state: b };
}

export interface LaunchRequest {
  from: Vector3;
  targetX: number;
  targetZ: number;
  /** Desired flight time; lengthened automatically when the net would be in the way. */
  time: number;
  omega: Vector3;
  netMargin?: number;
}

/** Shooting-method solver: launch velocity that lands the spinning ball on the target. */
export function solveLaunch(req: LaunchRequest): Vector3 {
  const { from, targetX, targetZ, omega } = req;
  const margin = req.netMargin ?? 0.03;
  const crossesNet = Math.sign(from.z) !== Math.sign(targetZ);
  let time = req.time;
  let v = new Vector3();
  for (let outer = 0; outer < 12; outer++) {
    v = new Vector3(
      (targetX - from.x) / time,
      (BALL_ON_TABLE_Y - from.y + 0.5 * PHYSICS.gravity * time * time) / time,
      (targetZ - from.z) / time,
    );
    let land = flyToPlane(from, v, omega);
    for (let i = 0; i < 9; i++) {
      v.x += (targetX - land.x) / time;
      v.z += (targetZ - land.z) / time;
      v.y += 0.5 * PHYSICS.gravity * (time - land.t);
      land = flyToPlane(from, v, omega);
    }
    if (!crossesNet || land.netClearance >= margin) return v;
    time *= 1.09;
  }
  return v;
}

export interface ServeRequest {
  from: Vector3;
  targetX: number;
  targetZ: number;
  omega: Vector3;
}

/** Finds a serve that bounces on the server's half, clears the net and lands on the target. */
export function solveServe(req: ServeRequest): Vector3 {
  const { from, targetX, targetZ, omega } = req;
  const sign = Math.sign(from.z);
  let best = new Vector3(0, 0, -sign * 4);
  let bestScore = Infinity;
  for (let z1 = 0.5; z1 <= 1.2; z1 += 0.1) {
    const share = (from.z - sign * z1) / (from.z - targetZ);
    for (let t1 = 0.1; t1 <= 0.4; t1 += 0.02) {
      let x1 = from.x + (targetX - from.x) * share;
      for (let pass = 0; pass < 2; pass++) {
        const v = new Vector3(
          (x1 - from.x) / t1,
          (BALL_ON_TABLE_Y - from.y + 0.5 * PHYSICS.gravity * t1 * t1) / t1,
          (sign * z1 - from.z) / t1,
        );
        const first = flyToPlane(from, v, omega);
        const s = first.state;
        if (Math.abs(s.pos.z) > 1.3 || Math.sign(s.pos.z) !== sign) break;
        s.pos.y = BALL_ON_TABLE_Y + 1e-4;
        resolveContact(s, UP, STILL, MATERIALS.table);
        const second = flyToPlane(s.pos, s.vel, s.omega);
        const score =
          Math.abs(second.z - targetZ) * 4 +
          Math.abs(second.x - targetX) * 3 +
          Math.max(0, 0.035 - second.netClearance) * 200 +
          Math.max(0, second.netClearance - 0.1) * 2;
        if (score < bestScore) {
          bestScore = score;
          best = v;
        }
        x1 += (targetX - second.x) * share;
      }
    }
  }
  return best;
}

import { Vector3 } from 'three';
import { BALL, PHYSICS } from '../config';
import { magnusAcceleration } from './spin';

export interface BallState {
  pos: Vector3;
  vel: Vector3;
  /** Angular velocity in rad/s. */
  omega: Vector3;
}

export interface SurfaceMaterial {
  restitution: number;
  friction: number;
  /** 0 = tangential contact speed is only stopped, 1 = fully reversed (grippy rubber). */
  tangentialRestitution: number;
}

export const MATERIALS = {
  table: { restitution: 0.88, friction: 0.25, tangentialRestitution: 0 },
  tableEdge: { restitution: 0.7, friction: 0.25, tangentialRestitution: 0 },
  floor: { restitution: 0.72, friction: 0.4, tangentialRestitution: 0 },
  netMesh: { restitution: 0.08, friction: 0.35, tangentialRestitution: 0 },
  netCord: { restitution: 0.45, friction: 0.2, tangentialRestitution: 0 },
  rubber: { restitution: 0.78, friction: 1.3, tangentialRestitution: 0.35 },
} as const satisfies Record<string, SurfaceMaterial>;

export const makeBall = (): BallState => ({ pos: new Vector3(), vel: new Vector3(), omega: new Vector3() });

export const cloneBall = (b: BallState): BallState => ({
  pos: b.pos.clone(),
  vel: b.vel.clone(),
  omega: b.omega.clone(),
});

const magnus = new Vector3();

/** Updates velocity and spin from gravity, drag and Magnus force. Does not move the ball. */
export function applyFlightForces(ball: BallState, dt: number): void {
  const speed = ball.vel.length();
  magnusAcceleration(ball.omega, ball.vel, magnus);
  ball.vel.multiplyScalar(1 / (1 + PHYSICS.drag * speed * dt));
  ball.vel.addScaledVector(magnus, dt);
  ball.vel.y -= PHYSICS.gravity * dt;
  ball.omega.multiplyScalar(1 - PHYSICS.spinDecay * dt);
}

/** Tangential impulse factor for a hollow sphere: 1 / (1 + m r^2 / I) with I = 2/3 m r^2. */
const SHELL = 0.4;

const arm = new Vector3();
const rel = new Vector3();
const jt = new Vector3();
const dw = new Vector3();

/** Velocity of the ball's surface at the contact point, relative to a surface with outward normal n. */
function contactVelocity(vel: Vector3, omega: Vector3, n: Vector3, surfaceVel: Vector3, out: Vector3): Vector3 {
  arm.copy(n).multiplyScalar(-BALL.radius);
  return out.crossVectors(omega, arm).add(vel).sub(surfaceVel);
}

/**
 * Impulse response of the ball against a moving surface: restitution along the
 * normal and Coulomb friction along the tangent, which exchanges speed and spin.
 * Returns the approach speed (0 if the ball was already separating).
 */
export function resolveContact(ball: BallState, n: Vector3, surfaceVel: Vector3, mat: SurfaceMaterial): number {
  contactVelocity(ball.vel, ball.omega, n, surfaceVel, rel);
  const vn = rel.dot(n);
  if (vn >= 0) return 0;

  const jn = -(1 + mat.restitution) * vn;
  jt.copy(rel).addScaledVector(n, -vn);
  const slip = jt.length();
  if (slip > 1e-6) {
    const mag = Math.min(mat.friction * jn, SHELL * (1 + mat.tangentialRestitution) * slip);
    jt.multiplyScalar(-mag / slip);
  }
  ball.vel.addScaledVector(n, jn).add(jt);
  dw.crossVectors(n, jt).multiplyScalar(-1.5 / BALL.radius);
  ball.omega.add(dw);
  return -vn;
}

export interface PaddleSolution {
  normal: Vector3;
  velocity: Vector3;
}

/**
 * Inverse of {@link resolveContact} for the rubber: which paddle face normal and
 * velocity turn the incoming ball into the desired outgoing velocity and spin?
 */
export function solvePaddle(incoming: BallState, outVel: Vector3, outOmega: Vector3): PaddleSolution {
  const mat = MATERIALS.rubber;
  const dv = outVel.clone().sub(incoming.vel);
  const dOmega = outOmega.clone().sub(incoming.omega);
  const n = dv.clone().normalize();
  const t = new Vector3();
  for (let i = 0; i < 12; i++) {
    t.crossVectors(dOmega, n).multiplyScalar((-2 / 3) * BALL.radius);
    n.copy(dv).sub(t).normalize();
  }
  t.crossVectors(dOmega, n).multiplyScalar((-2 / 3) * BALL.radius);
  const jn = dv.clone().sub(t).dot(n);
  const maxT = mat.friction * jn * 0.98;
  if (t.length() > maxT) t.setLength(maxT);

  const zero = new Vector3();
  const cv = contactVelocity(incoming.vel, incoming.omega, n, zero, new Vector3());
  const cvn = cv.dot(n);
  const velocity = cv
    .addScaledVector(n, -cvn)
    .addScaledVector(t, 1 / (SHELL * (1 + mat.tangentialRestitution)))
    .addScaledVector(n, cvn + jn / (1 + mat.restitution));
  return { normal: n, velocity };
}

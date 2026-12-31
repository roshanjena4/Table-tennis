import { Vector3 } from 'three';
import { PHYSICS } from '../config';

const UP = new Vector3(0, 1, 0);

/** Magnus acceleration for a spinning ball: a = k (omega x v). */
export function magnusAcceleration(omega: Vector3, vel: Vector3, out: Vector3): Vector3 {
  return out.crossVectors(omega, vel).multiplyScalar(PHYSICS.magnus);
}

/**
 * Builds an angular velocity from table tennis terms, relative to travel direction.
 * @param top  rad/s, positive = topspin (dips), negative = backspin (floats)
 * @param side rad/s about the vertical axis (curves the ball sideways)
 */
export function makeSpin(directionX: number, directionZ: number, top: number, side: number): Vector3 {
  const dir = new Vector3(directionX, 0, directionZ).normalize();
  return new Vector3().crossVectors(UP, dir).multiplyScalar(top).addScaledVector(UP, side);
}

/** Signed topspin component relative to the current travel direction. */
export function topspinOf(omega: Vector3, vel: Vector3): number {
  const h = Math.hypot(vel.x, vel.z);
  if (h < 1e-4) return 0;
  return (omega.x * vel.z - omega.z * vel.x) / h;
}

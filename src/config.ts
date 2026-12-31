/** World scale: 1 unit = 1 metre. +z is the player's side, -z the opponent's. */
export type Side = 'player' | 'opponent';

export const other = (s: Side): Side => (s === 'player' ? 'opponent' : 'player');
/** Sign of the z axis on a given side. */
export const sideSign = (s: Side): 1 | -1 => (s === 'player' ? 1 : -1);

export const TABLE = {
  length: 2.74,
  width: 1.525,
  height: 0.76,
  halfLength: 1.37,
  halfWidth: 0.7625,
  netHeight: 0.1525,
  netOverhang: 0.1525,
} as const;

export const BALL = { radius: 0.02, mass: 0.0027 } as const;

export const PHYSICS = {
  step: 1 / 240,
  maxSubSteps: 24,
  gravity: 9.81,
  /** 0.5 * rho * Cd * A / m  (Cd = 0.45) */
  drag: 0.126,
  /** Magnus acceleration coefficient for a = k * (omega x v). */
  magnus: 0.0034,
  /** Exponential decay of spin in air, 1/s. */
  spinDecay: 0.12,
} as const;

export const PADDLE = { radius: 0.082, halfThickness: 0.007 } as const;

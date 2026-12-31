export type Difficulty = 'easy' | 'medium' | 'hard';

export interface AIProfile {
  /** Seconds before the AI reads a new shot. */
  reaction: number;
  /** Paddle movement limits, m/s and m/s^2. */
  maxSpeed: number;
  accel: number;
  /** Standard deviation of the interception point error, metres. */
  positionError: number;
  /** Standard deviation of the landing point error, metres. */
  aimError: number;
  /** 0..1, how much of the incoming spin is compensated. */
  spinReading: number;
  /** Flight time of returns: [slowest, fastest] seconds. */
  tempo: [number, number];
  /** How far from the centre line shots are aimed, metres. */
  spread: number;
  topspin: number;
  /** Base chance of an unforced error per shot; grows with speed, width and spin. */
  lapse: number;
  /** Chance of a slice (backspin) return. */
  sliceChance: number;
}

export const AI_PROFILES: Record<Difficulty, AIProfile> = {
  easy: {
    reaction: 0.26, maxSpeed: 2.3, accel: 16, positionError: 0.042, aimError: 0.15, spinReading: 0.7,
    tempo: [0.72, 0.6], spread: 0.3, topspin: 60, sliceChance: 0.05, lapse: 0.17,
  },
  medium: {
    reaction: 0.17, maxSpeed: 3.4, accel: 28, positionError: 0.032, aimError: 0.14, spinReading: 0.78,
    tempo: [0.62, 0.48], spread: 0.48, topspin: 130, sliceChance: 0.2, lapse: 0.1,
  },
  hard: {
    reaction: 0.09, maxSpeed: 5.4, accel: 60, positionError: 0.018, aimError: 0.075, spinReading: 0.95,
    tempo: [0.52, 0.36], spread: 0.62, topspin: 210, sliceChance: 0.25, lapse: 0.055,
  },
};

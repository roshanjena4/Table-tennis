import { Vector3 } from 'three';
import { TABLE } from '../config';
import { cloneBall, solvePaddle, type BallState, type PaddleSolution } from '../physics/BallPhysics';
import { Paddle } from '../physics/Paddle';
import { makeSpin } from '../physics/spin';
import { predictPath, solveLaunch, type PathSample } from '../physics/Trajectory';
import type { AIProfile } from './difficulty';

export type Stroke = 'forehand' | 'backhand';

type Lapse = 'none' | 'whiff' | 'net' | 'out';

interface Plan {
  hit: Vector3;
  /** Simulation time of the interception. */
  at: number;
  stroke: Stroke;
}

const HOME = new Vector3(-0.1, 0.95, -1.75);
const smooth = (k: number): number => k * k * (3 - 2 * k);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Swing displacement along the stroke direction, passing through 0 at contact time. */
function swingOffset(tau: number): number {
  if (tau < -0.34 || tau > 0.5) return 0;
  if (tau < -0.12) return -0.2 * smooth((tau + 0.34) / 0.22);
  if (tau < 0.12) return -0.2 + 0.4 * ((tau + 0.12) / 0.24);
  return 0.2 * (1 - smooth((tau - 0.12) / 0.38));
}

/**
 * Opponent brain: waits out its reaction time, predicts the flight, picks an
 * interception point and moves a speed-limited paddle there. If the paddle does
 * not physically reach the ball, the ball is missed.
 */
export class AIController {
  readonly paddle = new Paddle('opponent', 0.09);
  stroke: Stroke = 'forehand';
  /** Set for one step when a swing begins, consumed by the animation layer. */
  onSwing: ((s: Stroke) => void) | null = null;

  private readonly base = HOME.clone();
  private readonly velocity = new Vector3();
  private readonly restNormal = new Vector3(0, 0.12, 1).normalize();
  private readonly error = new Vector3();
  private readonly tmp = new Vector3();
  private plan: Plan | null = null;
  private reactAt = Infinity;
  private swung = false;
  private bounced = false;
  private lapse: Lapse = 'none';

  constructor(private readonly profile: AIProfile, private readonly random: () => number) {
    this.paddle.teleport(HOME.x, HOME.y, HOME.z);
  }

  private gauss(): number {
    const u = Math.max(1e-9, this.random());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.random());
  }

  /** The player has struck the ball: start watching after the reaction delay. */
  watch(ball: BallState, now: number): void {
    this.reactAt = now + this.profile.reaction * (0.85 + 0.3 * this.random());
    this.plan = null;
    this.swung = false;
    this.bounced = false;
    const e = this.profile.positionError;
    this.error.set(this.gauss() * e, this.gauss() * e * 0.7, 0);
    this.lapse = this.rollLapse(ball);
    if (this.lapse === 'whiff') this.error.x += (this.random() < 0.5 ? -1 : 1) * (0.13 + 0.06 * this.random());
  }

  /** Better shots (faster, wider, spinnier) force more errors. */
  private rollLapse(ball: BallState): Lapse {
    const speed = clamp((-ball.vel.z - 4) / 5, 0, 1);
    const heading = ball.pos.x + (ball.vel.x / Math.max(1, -ball.vel.z)) * 3;
    const width = clamp(Math.abs(heading - this.base.x) / 1.1, 0, 1);
    const spin = clamp(ball.omega.length() / 260, 0, 1);
    const pressure = 0.35 + 0.8 * speed + 0.7 * width + 0.4 * spin;
    if (this.random() > this.profile.lapse * pressure) return 'none';
    const kind = this.random();
    return kind < 0.36 ? 'whiff' : kind < 0.7 ? 'net' : 'out';
  }

  /** The ball bounced on the AI's side: refine the prediction. */
  refine(now: number): void {
    this.bounced = true;
    if (this.plan) this.reactAt = now + this.profile.reaction * 0.3;
  }

  relax(): void {
    this.plan = null;
    this.reactAt = Infinity;
  }

  step(ball: BallState, now: number, dt: number): void {
    if (now >= this.reactAt) {
      this.reactAt = Infinity;
      this.plan = this.makePlan(ball, now);
    }
    const plan = this.plan;
    if (plan && now > plan.at + 0.2) this.plan = null;

    this.moveBase(plan ? plan.hit : HOME, plan ? 1 : 0.6, dt);

    const p = this.paddle;
    p.prevPos.copy(p.pos);
    p.pos.copy(this.base);
    if (plan) {
      const tau = now - plan.at;
      if (!this.swung && tau > -0.3) {
        this.swung = true;
        this.onSwing?.(plan.stroke);
      }
      const s = swingOffset(tau);
      p.pos.z += s * 0.95;
      p.pos.y += s * 0.3;
    }
    p.turnTowards(this.restNormal, 9, dt);
    p.finishStep(dt);
  }

  /** Places the paddle directly along the serve motion. */
  drive(pos: Vector3, dt: number): void {
    const p = this.paddle;
    p.prevPos.copy(p.pos);
    p.pos.lerp(pos, 1 - Math.exp(-26 * dt));
    this.base.copy(p.pos);
    this.velocity.set(0, 0, 0);
    p.turnTowards(this.restNormal, 9, dt);
    p.finishStep(dt);
  }

  /** Acceleration and speed limited seek, so the AI can never teleport. */
  private moveBase(target: Vector3, effort: number, dt: number): void {
    const max = this.profile.maxSpeed * effort;
    const toTarget = this.tmp.copy(target).sub(this.base);
    const dist = toTarget.length();
    const speed = Math.min(max, Math.sqrt(2 * this.profile.accel * 0.7 * dist), dist / dt);
    if (dist > 1e-5) toTarget.multiplyScalar(speed / dist);
    toTarget.sub(this.velocity).clampLength(0, this.profile.accel * dt);
    this.velocity.add(toTarget);
    this.base.addScaledVector(this.velocity, dt);
  }

  private makePlan(ball: BallState, now: number): Plan | null {
    const seen = cloneBall(ball);
    seen.omega.multiplyScalar(this.profile.spinReading);
    const path = predictPath(seen, 1.8, 3);
    // Bounces still to come before the ball is playable (0 when it already bounced here).
    const own = path.bounces.findIndex((b) => b.z < 0);
    if (!this.bounced && own < 0) return null; // Reads the ball as out and leaves it.
    const playable = this.bounced ? 0 : own + 1;

    let best: PathSample | null = null;
    let bestCost = Infinity;
    for (const s of path.samples) {
      if (s.bounces !== playable || s.z > -1.0 || s.z < -2.5 || s.y < 0.82 || s.y > 1.45) continue;
      const travel = Math.hypot(s.x - this.base.x, s.y - this.base.y, s.z - this.base.z);
      const late = Math.max(0, travel / this.profile.maxSpeed - s.t);
      const cost = Math.abs(s.y - 1.0) + Math.abs(s.z + 1.62) * 0.8 + late * 12;
      if (cost < bestCost) {
        bestCost = cost;
        best = s;
      }
    }
    if (!best) return null;
    const stroke = this.swung && this.plan ? this.plan.stroke : best.x < 0.12 ? 'forehand' : 'backhand';
    this.stroke = stroke;
    return { hit: new Vector3(best.x, best.y, best.z - 0.02).add(this.error), at: now + best.t, stroke };
  }

  /** Chooses the return and the racket face that produces it. */
  planContact(ball: BallState): PaddleSolution {
    const p = this.profile;
    const slice = this.random() < p.sliceChance;
    const attack = clamp((ball.pos.y - 0.88) / 0.25, 0, 1) * this.random();
    const offCentre = Math.hypot(ball.pos.x - this.paddle.pos.x, ball.pos.y - this.paddle.pos.y);
    const control = 1 + 7 * Math.max(0, offCentre - 0.05) + 0.25 * Math.max(0, ball.vel.length() - 6);
    let targetX = (this.random() * 2 - 1) * p.spread + this.gauss() * p.aimError * control;
    let targetZ = 0.7 + 0.28 * this.random() + this.gauss() * p.aimError * control;
    if (this.lapse === 'out') {
      if (this.random() < 0.3) targetX = Math.sign(targetX || 1) * (0.86 + 0.2 * this.random());
      else targetZ = 1.48 + 0.35 * this.random();
    }
    const top = slice ? -0.6 * p.topspin : p.topspin * (0.5 + 0.5 * this.random());
    const side = this.gauss() * p.topspin * 0.18;
    const omega = makeSpin(targetX - ball.pos.x, targetZ - ball.pos.z, top, side);
    const time = p.tempo[0] + (p.tempo[1] - p.tempo[0]) * attack + (slice ? 0.08 : 0);
    // Imprecise players skim the net more often.
    const netMargin = 0.05 + this.gauss() * p.aimError * 0.32 * control;
    const out = solveLaunch({ from: ball.pos, targetX, targetZ, time, omega, netMargin });
    if (this.lapse === 'net') out.y -= 1.0 + 0.6 * this.random();
    const perceived = cloneBall(ball);
    perceived.omega.multiplyScalar(p.spinReading);
    return solvePaddle(perceived, out, omega);
  }

  serveChoice(): { x: number; z: number; top: number; side: number } {
    const p = this.profile;
    const spread = Math.min(p.spread, TABLE.halfWidth - 0.2);
    return {
      x: (this.random() * 2 - 1) * spread,
      z: 0.62 + this.random() * (0.25 + p.topspin / 700),
      top: (this.random() - 0.35) * p.topspin * 0.8,
      side: (this.random() * 2 - 1) * p.topspin * 0.45,
    };
  }
}

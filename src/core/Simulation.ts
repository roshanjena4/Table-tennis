import { Vector3 } from 'three';
import { AIController, type Stroke } from '../ai/AIController';
import { AI_PROFILES, type Difficulty } from '../ai/difficulty';
import { BALL, PHYSICS, sideSign, TABLE, type Side } from '../config';
import { MatchManager, type MatchEvent } from '../match/MatchManager';
import { Scoring } from '../match/Scoring';
import { ServeManager, TOSS_TIME } from '../match/ServeManager';
import { cloneBall, makeBall, MATERIALS, resolveContact, solvePaddle, type BallState } from '../physics/BallPhysics';
import type { Paddle } from '../physics/Paddle';
import { PhysicsWorld, type ContactEvent } from '../physics/PhysicsWorld';
import { makeSpin } from '../physics/spin';
import { predictPath, solveServe } from '../physics/Trajectory';
import { PlayerController } from '../player/PlayerController';
import { classifyShot, planPlayerContact, serveTarget, type ShotAngle, type ShotKind } from '../player/PlayerShot';

export type SimEvent =
  | MatchEvent
  | { type: 'contact'; contact: ContactEvent }
  | { type: 'swing'; side: Side; stroke: Stroke }
  | { type: 'shot'; kind: ShotKind; angle: ShotAngle | null }
  | { type: 'toss'; side: Side };

export interface SimulationOptions {
  difficulty: Difficulty;
  firstServer: Side;
  onEvent: (e: SimEvent) => void;
  /** Injectable for deterministic tests. */
  random?: () => number;
}

const AI_SERVE_DELAY = 1.1;

/** One complete match, independent of rendering, audio and DOM. Advance it with step(). */
export class Simulation {
  readonly ball: BallState = makeBall();
  readonly prevBallPos = new Vector3();
  readonly player = new PlayerController();
  readonly ai: AIController;
  readonly match: MatchManager;
  readonly serve = new ServeManager();
  time = 0;

  private readonly world = new PhysicsWorld();
  private readonly drivePos = new Vector3();
  private accumulator = 0;

  constructor(private readonly opts: SimulationOptions) {
    this.ai = new AIController(AI_PROFILES[opts.difficulty], opts.random ?? Math.random);
    this.ai.onSwing = (stroke) => opts.onEvent({ type: 'swing', side: 'opponent', stroke });
    this.world.addPaddle(this.player.paddle);
    this.world.addPaddle(this.ai.paddle);
    this.match = new MatchManager(new Scoring(opts.firstServer), (e) => this.onMatchEvent(e));
    this.serve.prepare(this.match.server);
    this.serve.step(this.ball, 0);
    this.prevBallPos.copy(this.ball.pos);
  }

  /** Fixed timestep with accumulator. Returns the interpolation factor for rendering. */
  advance(frameTime: number): number {
    this.accumulator += Math.min(frameTime, PHYSICS.step * PHYSICS.maxSubSteps);
    while (this.accumulator >= PHYSICS.step) {
      this.accumulator -= PHYSICS.step;
      this.step();
    }
    return this.accumulator / PHYSICS.step;
  }

  /** Player input: toss the ball when it is their serve. */
  requestServe(): void {
    if (this.match.phase === 'serve' && this.serve.server === 'player') this.toss();
  }

  get awaitingPlayerServe(): boolean {
    return this.match.phase === 'serve' && this.serve.server === 'player' && this.serve.stage === 'ready';
  }

  private toss(): void {
    if (this.serve.toss()) this.opts.onEvent({ type: 'toss', side: this.serve.server });
  }

  step(): void {
    const dt = PHYSICS.step;
    this.time += dt;
    this.prevBallPos.copy(this.ball.pos);
    this.match.step(dt);

    const serving = this.serve.stage !== 'none';
    const servingPaddle = serving && this.match.phase === 'serve' ? this.serve.server : null;
    if (servingPaddle === 'player') this.player.drive(this.servePaddlePosition(), dt);
    else this.player.step(dt);
    if (servingPaddle === 'opponent') this.ai.drive(this.servePaddlePosition(), dt);
    else this.ai.step(this.ball, this.time, dt);

    if (serving) {
      if (this.match.phase === 'serve' && this.serve.server === 'opponent' && this.serve.time > AI_SERVE_DELAY) this.toss();
      if (this.serve.step(this.ball, dt)) this.strikeServe();
      return;
    }
    this.world.stepBall(
      this.ball, dt, this.match.phase === 'rally',
      (paddle, ball) => this.paddleContact(paddle, ball),
      (e) => this.onContact(e),
    );
    // Safety net: a ball that leaves the arena or never settles still ends the rally.
    const p = this.ball.pos;
    if (Math.abs(p.x) > 9 || Math.abs(p.z) > 12 || p.y < -1) this.match.judge(this.match.referee.onFloor());
  }

  private servePaddlePosition(): Vector3 {
    const { serve } = this;
    const s = sideSign(serve.server);
    this.drivePos.copy(serve.holdPos);
    this.drivePos.x += 0.26 * s;
    this.drivePos.z += 0.1 * s;
    if (serve.stage === 'toss') {
      const tau = serve.time - TOSS_TIME;
      if (tau < -0.14) this.drivePos.z += 0.18 * s * Math.min(1, serve.time / 0.25);
      else {
        // Lead the smoothing filter slightly so the face meets the ball at contact time.
        this.drivePos.copy(serve.holdPos);
        this.drivePos.z -= 0.06 * s;
      }
      if (tau < -0.14) this.drivePos.y += 0.06;
    }
    return this.drivePos;
  }

  private strikeServe(): void {
    const side = this.serve.server;
    const paddle = side === 'player' ? this.player.paddle : this.ai.paddle;
    let choice: { x: number; z: number; top: number; side: number };
    if (side === 'player') {
      const aim = serveTarget(this.player.target.x, this.player.target.z);
      choice = { ...aim, top: 20, side: -aim.x * 60 };
    } else {
      choice = this.ai.serveChoice();
    }
    const omega = makeSpin(choice.x - this.ball.pos.x, choice.z - this.ball.pos.z, choice.top, choice.side);
    const out = solveServe({ from: this.ball.pos, targetX: choice.x, targetZ: choice.z, omega });
    const { normal, velocity } = solvePaddle(this.ball, out, omega);
    const speed = resolveContact(this.ball, normal, velocity, MATERIALS.rubber);
    paddle.normal.copy(normal);
    paddle.cooldown = 0.25;
    this.match.serveStruck();
    this.onContact({ kind: 'paddle', side, pos: this.ball.pos.clone(), speed });
  }

  private paddleContact(paddle: Paddle, ball: BallState): { normal: Vector3; velocity: Vector3 } {
    if (paddle.side === 'opponent') {
      const s = this.ai.planContact(ball);
      paddle.normal.copy(s.normal);
      return s;
    }
    const swing = this.player.swing;
    const s = planPlayerContact(paddle, swing, ball);
    this.opts.onEvent({ type: 'shot', ...classifyShot(swing) });
    paddle.normal.copy(s.normal);
    return s;
  }

  private onContact(e: ContactEvent): void {
    this.opts.onEvent({ type: 'contact', contact: e });
    if (this.match.phase !== 'rally') return;
    const referee = this.match.referee;
    switch (e.kind) {
      case 'paddle': {
        const verdict = referee.onPaddle(e.side, Math.abs(e.pos.z) > TABLE.halfLength + BALL.radius);
        this.match.judge(verdict);
        if (verdict) break;
        if (e.side === 'player') {
          this.player.setIncoming(null);
          this.ai.watch(this.ball, this.time);
        } else {
          this.ai.relax();
          this.player.setIncoming(this.predictForPlayer());
        }
        break;
      }
      case 'table': {
        const side: Side = e.pos.z > 0 ? 'player' : 'opponent';
        this.match.judge(referee.onTable(side));
        if (side === 'opponent') this.ai.refine(this.time);
        break;
      }
      case 'net':
        referee.onNet();
        // The flight changed: both sides must re-read the ball.
        this.player.setIncoming(this.ball.vel.z > 0 ? this.predictForPlayer() : null);
        if (this.ball.vel.z < 0) this.ai.watch(this.ball, this.time);
        break;
      case 'tableEdge':
      case 'floor':
        this.match.judge(referee.onFloor());
        break;
    }
  }

  /** Path towards the player, re-based so that "1 bounce" means one bounce on their side. */
  private predictForPlayer(): ReturnType<typeof predictPath> {
    const path = predictPath(cloneBall(this.ball), 2, 3);
    const skip = path.bounces.filter((b) => b.z < 0).length;
    return {
      bounces: path.bounces.slice(skip),
      samples: path.samples.map((s) => ({ ...s, bounces: s.bounces - skip })),
    };
  }

  private onMatchEvent(e: MatchEvent): void {
    if (e.type === 'serveReady') {
      this.player.setIncoming(null);
      this.ai.relax();
      this.serve.prepare(e.server);
      this.serve.step(this.ball, 0);
      this.prevBallPos.copy(this.ball.pos);
    } else if (e.type === 'point' || e.type === 'let') {
      this.ai.relax();
      this.player.setIncoming(null);
    }
    this.opts.onEvent(e);
  }

  dispose(): void {
    this.world.dispose();
  }
}

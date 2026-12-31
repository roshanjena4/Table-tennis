import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { BALL, PADDLE, PHYSICS, TABLE, type Side } from '../config';
import { applyFlightForces, MATERIALS, resolveContact, type BallState, type SurfaceMaterial } from './BallPhysics';
import type { Paddle } from './Paddle';

export type StaticSurface = 'table' | 'tableEdge' | 'net' | 'floor';

export type ContactEvent =
  | { kind: 'paddle'; side: Side; pos: Vector3; speed: number }
  | { kind: StaticSurface; pos: Vector3; speed: number };

/** Lets gameplay decide the effective paddle face and velocity at the moment of contact. */
export type PaddleContactHandler = (paddle: Paddle, ball: BallState) => { normal: Vector3; velocity: Vector3 };

let rapierReady: Promise<void> | null = null;
export const initRapier = (): Promise<void> => (rapierReady ??= RAPIER.init());

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const STILL = new Vector3();
/** Membership/filter bits: static scene = 1, paddles = 2. */
const STATIC_GROUP = (0x0001 << 16) | 0xffff;
const PADDLE_GROUP = (0x0002 << 16) | 0xffff;
const QUERY_STATIC = (0x0004 << 16) | 0x0001;
/** Cylinder axis is y in Rapier; rotate it onto the paddle's face axis. */
const CYLINDER_TO_FACE = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);

interface PaddleBody {
  paddle: Paddle;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

interface Hit {
  toi: number;
  normal: Vector3;
  surface: StaticSurface | PaddleBody;
}

/**
 * Rapier holds all collision geometry and answers swept-sphere queries (continuous
 * collision detection). The ball itself is integrated by our own aerodynamic model.
 */
export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly ballShape = new RAPIER.Ball(BALL.radius);
  private readonly surfaces = new Map<number, StaticSurface>();
  private readonly paddles: PaddleBody[] = [];
  private readonly q = new Quaternion();

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
    this.world.timestep = PHYSICS.step;
    const t = 0.03;
    this.addBox('table', TABLE.halfWidth, t, TABLE.halfLength, 0, TABLE.height - t, 0);
    const netHalfWidth = TABLE.halfWidth + TABLE.netOverhang;
    this.addBox('net', netHalfWidth, TABLE.netHeight / 2, 0.005, 0, TABLE.height + TABLE.netHeight / 2, 0);
    this.addBox('floor', 30, 0.5, 30, 0, -0.5, 0);
    this.world.step();
  }

  private addBox(s: StaticSurface, hx: number, hy: number, hz: number, x: number, y: number, z: number): void {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(STATIC_GROUP);
    this.surfaces.set(this.world.createCollider(desc).handle, s);
  }

  addPaddle(paddle: Paddle): void {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(PADDLE.halfThickness, paddle.hitRadius).setCollisionGroups(PADDLE_GROUP),
      body,
    );
    this.paddles.push({ paddle, body, collider });
  }

  /** Moves the ball by dt, resolving every contact along the swept path. */
  stepBall(
    ball: BallState,
    dt: number,
    paddlesActive: boolean,
    onPaddle: PaddleContactHandler,
    onContact: (e: ContactEvent) => void,
  ): void {
    applyFlightForces(ball, dt);
    let remaining = dt;
    for (let i = 0; i < 5 && remaining > 1e-6; i++) {
      const elapsed = dt - remaining;
      const hit = this.firstHit(ball, remaining, elapsed, paddlesActive);
      if (!hit) {
        ball.pos.addScaledVector(ball.vel, remaining);
        break;
      }
      ball.pos.addScaledVector(ball.vel, hit.toi);
      remaining -= hit.toi;
      this.respond(ball, hit, onPaddle, onContact);
      // Skin: keeps the next sweep from starting inside the surface (0.05 mm, invisible).
      ball.pos.addScaledVector(hit.normal, 5e-5);
    }
    this.syncPaddles();
  }

  private respond(ball: BallState, hit: Hit, onPaddle: PaddleContactHandler, emit: (e: ContactEvent) => void): void {
    if (typeof hit.surface !== 'string') {
      const { paddle } = hit.surface;
      const { normal, velocity } = onPaddle(paddle, ball);
      hit.normal.copy(normal);
      const speed = resolveContact(ball, normal, velocity, MATERIALS.rubber);
      paddle.cooldown = 0.25;
      emit({ kind: 'paddle', side: paddle.side, pos: ball.pos.clone(), speed });
      return;
    }
    let surface: StaticSurface = hit.surface;
    let mat: SurfaceMaterial;
    if (surface === 'table') {
      if (hit.normal.y < 0.7) surface = 'tableEdge';
      mat = MATERIALS[surface];
    } else if (surface === 'net') {
      mat = hit.normal.y > 0.3 ? MATERIALS.netCord : MATERIALS.netMesh;
    } else {
      mat = MATERIALS.floor;
    }
    const speed = resolveContact(ball, hit.normal, STILL, mat);
    if (speed > 0.02) emit({ kind: surface, pos: ball.pos.clone(), speed });
  }

  private firstHit(ball: BallState, maxToi: number, elapsed: number, paddlesActive: boolean): Hit | null {
    let best: Hit | null = null;
    const s = this.world.castShape(
      ball.pos, IDENTITY, ball.vel, this.ballShape, 0, maxToi, false, undefined, QUERY_STATIC,
    );
    if (s) {
      const surface = this.surfaces.get(s.collider.handle);
      const normal = new Vector3(s.normal1.x, s.normal1.y, s.normal1.z);
      if (surface && normal.dot(ball.vel) < 0) best = { toi: s.time_of_impact, normal, surface };
    }
    if (!paddlesActive) return best;
    for (const p of this.paddles) {
      if (p.paddle.cooldown > 0) continue;
      const { paddle, collider } = p;
      const approach = ball.vel.dot(paddle.normal) - paddle.vel.dot(paddle.normal);
      if (approach >= 0) continue;
      const reach = paddle.hitRadius + 0.12;
      if (paddle.prevPos.distanceToSquared(ball.pos) > reach * reach) continue;
      // Sweep in relative motion: the paddle moves too, so neither can tunnel through the other.
      const start = paddle.prevPos.clone().addScaledVector(paddle.vel, elapsed);
      this.q.copy(paddle.quat).multiply(CYLINDER_TO_FACE);
      const relVel = ball.vel.clone().sub(paddle.vel);
      const c = collider.shape.castShape(
        start, this.q, STILL, this.ballShape, ball.pos, IDENTITY, relVel, 0, best ? best.toi : maxToi, true,
      );
      if (c) best = { toi: c.time_of_impact, normal: paddle.normal.clone(), surface: p };
    }
    return best;
  }

  private syncPaddles(): void {
    for (const { paddle, body } of this.paddles) {
      body.setNextKinematicTranslation(paddle.pos);
      body.setNextKinematicRotation(this.q.copy(paddle.quat).multiply(CYLINDER_TO_FACE));
    }
    this.world.step();
  }

  dispose(): void {
    this.world.free();
  }
}

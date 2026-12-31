import { Quaternion, Vector3 } from 'three';
import { sideSign, type Side } from '../config';

const FACE = new Vector3(0, 0, -1);

/** Kinematic paddle shared by player and AI. The face normal points at the opponent. */
export class Paddle {
  readonly pos = new Vector3();
  readonly prevPos = new Vector3();
  readonly vel = new Vector3();
  readonly normal = new Vector3();
  readonly quat = new Quaternion();
  /** Seconds until this paddle may touch the ball again. */
  cooldown = 0;

  constructor(readonly side: Side, readonly hitRadius: number) {
    this.normal.set(0, 0.1, -sideSign(side)).normalize();
    this.updateQuaternion();
  }

  teleport(x: number, y: number, z: number): void {
    this.pos.set(x, y, z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
  }

  /** Call after changing pos: derives velocity from actual displacement. */
  finishStep(dt: number): void {
    this.vel.copy(this.pos).sub(this.prevPos).divideScalar(dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.updateQuaternion();
  }

  turnTowards(target: Vector3, rate: number, dt: number): void {
    this.normal.lerp(target, 1 - Math.exp(-rate * dt)).normalize();
  }

  private updateQuaternion(): void {
    this.quat.setFromUnitVectors(FACE, this.normal);
  }
}

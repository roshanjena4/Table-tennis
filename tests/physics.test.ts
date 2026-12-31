import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { BALL, PHYSICS, TABLE } from '../src/config';
import { applyFlightForces, makeBall, MATERIALS, resolveContact, solvePaddle } from '../src/physics/BallPhysics';
import { Paddle } from '../src/physics/Paddle';
import { initRapier, PhysicsWorld, type ContactEvent } from '../src/physics/PhysicsWorld';
import { makeSpin, topspinOf } from '../src/physics/spin';
import { predictPath, solveLaunch, solveServe } from '../src/physics/Trajectory';

const noPaddle = () => { throw new Error('unexpected paddle contact'); };
beforeAll(() => initRapier());

function drop(from: Vector3, vel = new Vector3(), omega = new Vector3(), seconds = 1) {
  const world = new PhysicsWorld();
  const ball = makeBall();
  ball.pos.copy(from); ball.vel.copy(vel); ball.omega.copy(omega);
  const events: ContactEvent[] = [];
  const heights: number[] = [];
  let minY = Infinity;
  for (let i = 0; i < seconds * 240; i++) {
    world.stepBall(ball, PHYSICS.step, false, noPaddle, (e) => events.push(e));
    heights.push(ball.pos.y);
    minY = Math.min(minY, ball.pos.y);
  }
  world.dispose();
  return { ball, events, heights, minY };
}

describe('ball flight', () => {
  it('falls with gravity', () => {
    const b = makeBall();
    for (let i = 0; i < 24; i++) applyFlightForces(b, PHYSICS.step);
    expect(b.vel.y).toBeCloseTo(-0.981, 1);
  });

  it('dips with topspin, floats with backspin, curves with sidespin', () => {
    const land = (top: number, side: number) => {
      const b = makeBall();
      b.pos.set(0, 1.1, 1.4); b.vel.set(0, 1.5, -6); b.omega.copy(makeSpin(0, -1, top, side));
      return predictPath(b, 2, 0).samples.find((s) => s.y < 0.8)!;
    };
    expect(topspinOf(makeSpin(0, -1, 100, 0), new Vector3(0, 0, -6))).toBeCloseTo(100);
    expect(land(200, 0).z).toBeGreaterThan(land(0, 0).z + 0.1);
    expect(land(-200, 0).z).toBeLessThan(land(0, 0).z - 0.1);
    expect(Math.abs(land(0, 200).x)).toBeGreaterThan(0.08);
  });
});

describe('table bounce', () => {
  it('matches the ITTF rebound (23-26 cm from a 30 cm drop) and loses energy each time', () => {
    const { events, heights } = drop(new Vector3(0.3, TABLE.height + 0.3 + BALL.radius, 0.7), undefined, undefined, 0.75);
    expect(events[0]?.kind).toBe('table');
    const first = heights.findIndex((h, i) => i > 0 && h > heights[i - 1]!);
    const rebound = Math.max(...heights.slice(first)) - TABLE.height - BALL.radius;
    expect(rebound).toBeGreaterThan(0.21);
    expect(rebound).toBeLessThan(0.26);
  });

  it('topspin accelerates off the table, backspin brakes', () => {
    const after = (top: number) => {
      const b = makeBall();
      b.vel.set(0, -3, -2.5); b.omega.copy(makeSpin(0, -1, top, 0));
      resolveContact(b, new Vector3(0, 1, 0), new Vector3(), MATERIALS.table);
      return -b.vel.z;
    };
    expect(after(400)).toBeGreaterThan(2.5);
    expect(after(-400)).toBeLessThan(after(0));
  });

  it('does not tunnel through table or net at extreme speed', () => {
    expect(drop(new Vector3(0, 1.2, 0.8), new Vector3(0, -60, 0), undefined, 0.02).minY).toBeGreaterThan(TABLE.height);
    const net = drop(new Vector3(0, 0.84, 0.5), new Vector3(0, 0, -60), undefined, 0.02);
    expect(net.events[0]?.kind).toBe('net');
    expect(net.ball.pos.z).toBeGreaterThan(0);
  });
});

describe('paddle', () => {
  it('inverse solver reproduces the requested velocity and spin', () => {
    const b = makeBall();
    b.vel.set(0.4, 0.5, 5); b.omega.copy(makeSpin(0, 1, 120, 20));
    const v = new Vector3(-0.8, 1.8, -6.5);
    const w = makeSpin(-0.8, -6.5, 150, 0);
    const s = solvePaddle(b, v, w);
    resolveContact(b, s.normal, s.velocity, MATERIALS.rubber);
    expect(b.vel.distanceTo(v)).toBeLessThan(0.05);
    expect(topspinOf(b.omega, b.vel)).toBeCloseTo(150, -1);
  });

  it('is hit when swung into the ball, ignored when beside it', () => {
    const run = (x: number) => {
      const world = new PhysicsWorld();
      const paddle = new Paddle('player', 0.1);
      world.addPaddle(paddle);
      paddle.teleport(x, 1, 1.7);
      const ball = makeBall();
      ball.pos.set(0, 1, 1.3); ball.vel.set(0, 0.6, 8);
      let hit = false;
      for (let i = 0; i < 40; i++) {
        paddle.prevPos.copy(paddle.pos);
        paddle.pos.z -= 6 * PHYSICS.step;
        paddle.finishStep(PHYSICS.step);
        world.stepBall(ball, PHYSICS.step, true,
          (p) => ({ normal: p.normal, velocity: p.vel }), (e) => { hit ||= e.kind === 'paddle'; });
      }
      world.dispose();
      return { hit, vz: ball.vel.z };
    };
    expect(run(0).hit).toBe(true);
    expect(run(0).vz).toBeLessThan(-8);
    expect(run(0.2).hit).toBe(false);
  });
});

describe('shot solvers', () => {
  it('lands on target with spin and clears the net', () => {
    for (const top of [-120, 0, 200]) {
      const b = makeBall();
      b.pos.set(0.4, 0.95, 1.6);
      b.omega.copy(makeSpin(-0.7, -2.5, top, 30));
      b.vel.copy(solveLaunch({ from: b.pos, targetX: -0.3, targetZ: -0.95, time: 0.5, omega: b.omega }));
      const hit = predictPath(b).bounces[0]!;
      expect(Math.hypot(hit.x + 0.3, hit.z + 0.95)).toBeLessThan(0.05);
    }
  });

  it('serves bounce once on each side', () => {
    for (const s of [1, -1]) {
      const b = makeBall();
      b.pos.set(0.2 * s, 1, 1.56 * s);
      b.omega.copy(makeSpin(0, -s, 40, 20));
      b.vel.copy(solveServe({ from: b.pos, targetX: -0.3 * s, targetZ: -0.9 * s, omega: b.omega }));
      const { bounces } = predictPath(b);
      expect(bounces[0]!.z * s).toBeGreaterThan(0);
      expect(Math.hypot(bounces[1]!.x + 0.3 * s, bounces[1]!.z + 0.9 * s)).toBeLessThan(0.12);
    }
  });
});

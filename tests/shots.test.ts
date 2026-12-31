import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/Simulation';
import { initRapier } from '../src/physics/PhysicsWorld';
import { rng } from './bot';

interface Tally { hits: number; named: number; landed: number; x: number; speed: number }

/** Performs one guide gesture (paddle speed in m/s at contact) on many live returns. */
async function perform(vx: number, vz: number, expected: string): Promise<Tally> {
  await initRapier();
  const t: Tally = { hits: 0, named: 0, landed: 0, x: 0, speed: 0 };
  let open = false;
  let pullZ: number | null = null;
  const sim: Simulation = new Simulation({
    difficulty: 'easy', firstServer: 'player', random: rng(11),
    onEvent: (e) => {
      if (e.type === 'shot') {
        t.hits++;
        open = true;
        if (e.kind === expected || e.angle === expected) t.named++;
      } else if (e.type === 'contact' && open && e.contact.kind === 'paddle' && e.contact.side === 'player') {
        t.speed += Math.abs(sim.ball.vel.z);
      } else if (e.type === 'contact' && open && e.contact.kind !== 'net') {
        open = false;
        if (e.contact.kind === 'table' && e.contact.pos.z < 0) { t.landed++; t.x += e.contact.pos.x; }
      }
    },
  });
  for (let i = 0; i < 240 * 240 && t.hits < 40 && sim.match.phase !== 'finished'; i++) {
    if (sim.awaitingPlayerServe && sim.serve.time > 0.3) sim.requestServe();
    const path = sim.player['incoming'];
    let x = 0;
    let z = 1.75;
    const s = path?.samples.find((q) => q.bounces === 1 && (q.z > 1.45 || (q.z > 0.95 && q.y < 0.95)));
    if (path && s) {
      const tau = Math.min(s.t - sim.player['pathAge'], 0.09);
      const lag = 1 / 30; // paddle follow lag
      x = s.x - vx * (tau - lag);
      z = s.z - vz * (tau - lag);
      if (vz > 0) {
        // Pulling back: wait in place, then pull once the ball is close, as a player would.
        const close = sim.ball.vel.z > 0 && sim.player.paddle.pos.z - sim.ball.pos.z < 0.3;
        if (pullZ === null) z = s.z;
        if (close && sim.ball.pos.z > (path.bounces[0]?.z ?? 0)) pullZ = (pullZ ?? sim.player.paddle.pos.z) + vz / 240;
        if (pullZ !== null) z = pullZ;
      }
    } else {
      pullZ = null;
    }
    sim.player.setPointer(x, z);
    sim.step();
  }
  sim.dispose();
  t.x /= Math.max(1, t.landed);
  t.speed /= Math.max(1, t.hits);
  return t;
}

describe('every shot in the guide works as described', () => {
  const run = async (vx: number, vz: number, id: string): Promise<Tally> => {
    const t = await perform(vx, vz, id);
    console.log(id, JSON.stringify(t));
    expect(t.hits).toBeGreaterThan(8);
    expect(t.named / t.hits).toBeGreaterThan(0.8);
    expect(t.landed / t.hits).toBeGreaterThan(0.7);
    return t;
  };
  it('speeds rank slice < drive < power', async () => {
    const [slice, block, drive, power] = [await run(0, 1, 'slice'), await run(0, 0, 'block'), await run(0, -2, 'drive'), await run(0, -5, 'power')];
    expect(slice.speed).toBeLessThan(drive.speed);
    expect(block.speed).toBeLessThan(drive.speed);
    expect(drive.speed).toBeLessThan(power.speed);
  }, 30_000);
  it('sideways swings place the ball left and right', async () => {
    expect((await run(-2, -2, 'left')).x).toBeLessThan(-0.15);
    expect((await run(2, -2, 'right')).x).toBeGreaterThan(0.15);
  });
});

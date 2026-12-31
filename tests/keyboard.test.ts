import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/Simulation';
import { initRapier } from '../src/physics/PhysicsWorld';
import { KeyboardInput } from '../src/player/KeyboardInput';
import { rng } from './bot';

/** Plays with key presses only, at 60 updates per second like the real page. */
async function play(key: string | null, angle: string | null) {
  await initRapier();
  const t = { hits: 0, landed: 0, x: 0, kinds: {} as Record<string, number>, angles: {} as Record<string, number> };
  let open = false;
  const keys = new KeyboardInput();
  const sim: Simulation = new Simulation({
    difficulty: 'easy', firstServer: 'player', random: rng(4),
    onEvent: (e) => {
      if (e.type === 'shot') {
        t.hits++;
        open = true;
        t.kinds[e.kind] = (t.kinds[e.kind] ?? 0) + 1;
        t.angles[String(e.angle)] = (t.angles[String(e.angle)] ?? 0) + 1;
      } else if (e.type === 'contact' && open && e.contact.kind !== 'net' && e.contact.kind !== 'paddle') {
        open = false;
        if (e.contact.kind === 'table' && e.contact.pos.z < 0) { t.landed++; t.x += e.contact.pos.x; }
      }
    },
  });
  keys.activate(0.25, 1.65);
  let pressed = false;
  for (let f = 0; f < 60 * 200 && t.hits < 40 && sim.match.phase !== 'finished'; f++) {
    if (sim.awaitingPlayerServe && sim.serve.time > 0.3) sim.requestServe();
    keys.release('ArrowLeft');
    keys.release('ArrowRight');
    const arrival = sim.match.phase === 'rally' ? sim.player.arrivalX : null;
    if (arrival === null) pressed = false;
    const want = arrival ?? 0;
    if (Math.abs(want - keys.x) > 0.06) keys.press(want < keys.x ? 'ArrowLeft' : 'ArrowRight');
    const gap = sim.player.paddle.pos.z - sim.ball.pos.z;
    // Presses about 0.12 s before the ball arrives.
    if (key && arrival !== null && !pressed && sim.ball.vel.z > 0 && gap < 0.15 + sim.ball.vel.z * 0.1) {
      pressed = true;
      keys.swingKey(key);
    }
    if (pressed && angle) {
      keys.release('ArrowLeft');
      keys.release('ArrowRight');
      keys.press(angle);
    }
    keys.update(1 / 60, sim.player.arrivalX);
    sim.player.setPointer(keys.x, keys.z);
    sim.player.swingOverride = keys.swing;
    for (let i = 0; i < 4; i++) sim.step();
  }
  sim.dispose();
  t.x /= Math.max(1, t.landed);
  return t;
}

describe('keyboard mode', () => {
  it.each([['Space', 'drive'], ['KeyX', 'power'], ['KeyC', 'slice'], [null, 'block']] as const)('%s plays a %s', async (key, kind) => {
    const t = await play(key, null);
    console.log('KEY', kind, JSON.stringify(t));
    expect(t.hits).toBeGreaterThan(12);
    expect((t.kinds[kind] ?? 0) / t.hits).toBeGreaterThan(0.8);
    expect(t.landed / t.hits).toBeGreaterThan(0.75);
  });

  it('held arrows angle the shot', async () => {
    const [l, r] = [await play('Space', 'ArrowLeft'), await play('Space', 'ArrowRight')];
    console.log('KEY angles', JSON.stringify([l, r]));
    expect(l.x).toBeLessThan(-0.15);
    expect(r.x).toBeGreaterThan(0.15);
  });

  it('does not hit a ball that is out of reach', () => {
    const k = new KeyboardInput();
    k.activate(0, 1.65);
    k.swingKey('Space');
    k.update(0.1, 0.5);
    expect(k.x).toBe(0);
  });
});

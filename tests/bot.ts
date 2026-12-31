import { Simulation, type SimEvent } from '../src/core/Simulation';
import type { Difficulty } from '../src/ai/difficulty';
import { predictPath } from '../src/physics/Trajectory';
import { initRapier } from '../src/physics/PhysicsWorld';

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BotSkill {
  /** Standard deviation of pointer error in metres. */
  error: number;
  /** Forward swing distance in metres, larger = harder shots. */
  swing: number;
  /** Seconds before the bot reads a new ball. */
  reaction: number;
  /** Hand speed in m/s. */
  handSpeed: number;
}

export interface MatchReport {
  player: number;
  opponent: number;
  finished: boolean;
  reasons: Record<string, number>;
  avgHits: number;
  longest: number;
  duration: number;
  maxStepJump: number;
  events: SimEvent[];
}

/** Plays a whole match through the same pointer interface a human uses. */
export async function playMatch(difficulty: Difficulty, skill: BotSkill, seed: number): Promise<MatchReport> {
  await initRapier();
  const random = rng(seed);
  const reasons: Record<string, number> = {};
  const events: SimEvent[] = [];
  let hits = 0;
  let points = 0;
  let plan: { x: number; z: number; at: number } | null = null;
  let time = 0;
  let readAt = Infinity;
  const hand = { x: 0, z: 1.75 };
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(6.2832 * random());
  /** Pointer travel is limited like a human hand; the final flick is a quick wrist motion. */
  const move = (x: number, z: number, speed: number) => {
    const d = Math.hypot(x - hand.x, z - hand.z);
    const k = d > 0 ? Math.min(1, (speed * dt) / d) : 0;
    hand.x += (x - hand.x) * k;
    hand.z += (z - hand.z) * k;
    sim.player.setPointer(hand.x, hand.z);
  };
  const dt = 1 / 240;
  const sim = new Simulation({
    difficulty, firstServer: 'player', random,
    onEvent: (e) => {
      events.push(e);
      if (e.type === 'point') {
        const k = `${e.winner}:${e.reason}`;
        reasons[k] = (reasons[k] ?? 0) + 1;
        hits += e.hits;
        points++;
      }
      if (e.type === 'contact' && e.contact.kind === 'paddle') {
        plan = null;
        if (e.contact.side === 'opponent') readAt = time + skill.reaction;
      }
    },
  });
  let maxStepJump = 0;
  let readyFor = 0;
  while (sim.match.phase !== 'finished' && time < 1500) {
    if (sim.awaitingPlayerServe) {
      sim.player.setPointer((random() - 0.5) * 1.2, 1.2 + random() * 0.6);
      if ((readyFor += dt) > 0.4) { sim.requestServe(); readyFor = 0; }
    }
    if (time >= readAt) {
      readAt = Infinity;
      const s = predictPath(sim.ball, 1.8, 2).samples
        .find((q) => q.bounces >= 1 && q.z > 0 && (q.z > 1.45 || (q.z > 0.95 && q.y < 0.95)) && q.bounces === 1);
      if (s) plan = { x: s.x + gauss() * skill.error, z: s.z, at: time + s.t };
    }
    const p = plan as { x: number; z: number; at: number } | null;
    if (sim.match.phase === 'rally') {
      if (!p) move(0, 1.75, skill.handSpeed * 0.6);
      else if (p.at - time > 0.07) move(p.x, p.z + 0.15, skill.handSpeed);
      else move(p.x, p.z - skill.swing, 7);
    }
    const phase = sim.match.phase;
    sim.step();
    if (phase === 'rally') maxStepJump = Math.max(maxStepJump, sim.ball.pos.distanceTo(sim.prevBallPos));
    time += dt;
  }
  const { player, opponent } = sim.match.scoring;
  const report = {
    player, opponent, finished: sim.match.phase === 'finished', reasons,
    avgHits: hits / Math.max(1, points), longest: sim.match.longestRally, duration: sim.match.duration, maxStepJump, events,
  };
  sim.dispose();
  return report;
}

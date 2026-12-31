import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../src/ai/difficulty';
import { playMatch } from './bot';

export function matchSuite(difficulty: Difficulty): void {
  describe(`full matches vs ${difficulty} AI`, () => {
    it('finish legally, contain rallies and never tunnel', async () => {
      const total = { p: 0, o: 0, hits: 0, wins: 0 };
      const reasons: Record<string, number> = {};
      const N = 6;
      for (let seed = 1; seed <= N; seed++) {
        const r = await playMatch(difficulty, { error: 0.068, swing: 0.25, reaction: 0.24, handSpeed: 2.8 }, seed);
        expect(r.finished).toBe(true);
        expect(Math.max(r.player, r.opponent)).toBeGreaterThanOrEqual(11);
        expect(Math.abs(r.player - r.opponent)).toBeGreaterThanOrEqual(2);
        expect(r.maxStepJump).toBeLessThan(0.12);
        total.p += r.player; total.o += r.opponent; total.hits += r.avgHits / N;
        if (r.player > r.opponent) total.wins++;
        for (const [k, v] of Object.entries(r.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
      }
      console.log(difficulty, JSON.stringify(total), JSON.stringify(reasons));
      expect(total.p).toBeGreaterThan(0);
      expect(total.o).toBeGreaterThan(0);
      expect(total.hits).toBeGreaterThan(3);
    }, 90_000);
  });
}

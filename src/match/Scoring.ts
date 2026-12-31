import { other, type Side } from '../config';

export const POINTS_TO_WIN = 11;

/** Pure scoring rules: 11 points, win by two, service every 2 points (every point at deuce). */
export class Scoring {
  player = 0;
  opponent = 0;

  constructor(readonly firstServer: Side) {}

  addPoint(side: Side): void {
    if (!this.winner) this[side]++;
  }

  get isDeuce(): boolean {
    return this.player >= POINTS_TO_WIN - 1 && this.opponent >= POINTS_TO_WIN - 1;
  }

  get server(): Side {
    const total = this.player + this.opponent;
    const turns = this.isDeuce ? total : Math.floor(total / 2);
    return turns % 2 === 0 ? this.firstServer : other(this.firstServer);
  }

  get winner(): Side | null {
    const lead = this.player - this.opponent;
    if (Math.max(this.player, this.opponent) < POINTS_TO_WIN || Math.abs(lead) < 2) return null;
    return lead > 0 ? 'player' : 'opponent';
  }

  /** Side that wins the match by taking the next point, if any. */
  get matchPoint(): Side | null {
    if (this.winner) return null;
    const [hi, lo, side] = this.player > this.opponent
      ? [this.player, this.opponent, 'player' as const]
      : [this.opponent, this.player, 'opponent' as const];
    return hi >= POINTS_TO_WIN - 1 && hi > lo ? side : null;
  }
}

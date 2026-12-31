import { other, type Side } from '../config';

export type PointReason =
  | 'missed' | 'ace' | 'doubleBounce' | 'out' | 'net' | 'ownSide' | 'volley' | 'serveFault';

export type Verdict = { type: 'point'; winner: Side; reason: PointReason } | { type: 'let' };

type Phase = 'idle' | 'serve' | 'rally' | 'over';

/**
 * Judges a single rally from contact events. Knows nothing about physics:
 * it only sees who hit the ball and what it touched.
 */
export class RallyReferee {
  phase: Phase = 'idle';
  hits = 0;
  private server: Side = 'player';
  private lastHitter: Side = 'player';
  private ownBounces = 0;
  private farBounces = 0;
  private netTouched = false;

  begin(server: Side): void {
    this.phase = 'serve';
    this.server = server;
    this.lastHitter = server;
    this.hits = 0;
    this.clearTouches();
  }

  private clearTouches(): void {
    this.ownBounces = 0;
    this.farBounces = 0;
    this.netTouched = false;
  }

  private point(winner: Side, reason: PointReason): Verdict {
    this.phase = 'over';
    return { type: 'point', winner, reason };
  }

  /** @param pastEndLine contact happened behind the hitter's end line. */
  onPaddle(side: Side, pastEndLine: boolean): Verdict | null {
    if (this.phase === 'idle' || this.phase === 'over') return null;
    if (this.hits > 0) {
      if (side === this.lastHitter) return this.point(other(side), 'ownSide');
      if (this.farBounces === 0) {
        // Ball already sailed past the table: the striker missed it, not a volley.
        if (pastEndLine) return this.point(side, this.netTouched ? 'net' : 'out');
        return this.point(this.lastHitter, 'volley');
      }
      this.phase = 'rally';
    }
    this.hits++;
    this.lastHitter = side;
    this.clearTouches();
    return null;
  }

  onTable(side: Side): Verdict | null {
    if (this.phase === 'idle' || this.phase === 'over') return null;
    const hitter = this.lastHitter;
    const receiver = other(hitter);

    if (side === hitter) {
      this.ownBounces++;
      if (this.phase === 'serve') {
        if (this.ownBounces > 1 || this.farBounces > 0) {
          return this.point(receiver, this.netTouched ? 'net' : 'serveFault');
        }
        return null;
      }
      return this.farBounces > 0 ? this.point(hitter, 'missed') : this.point(receiver, this.netTouched ? 'net' : 'ownSide');
    }

    this.farBounces++;
    if (this.phase === 'serve') {
      if (this.ownBounces === 0) return this.point(receiver, 'serveFault');
      if (this.farBounces === 1 && this.netTouched) {
        this.phase = 'over';
        return { type: 'let' };
      }
    }
    return this.farBounces > 1 ? this.point(hitter, 'doubleBounce') : null;
  }

  onNet(): void {
    this.netTouched = true;
  }

  /** Ball reached the floor, the table's side, or left the arena. */
  onFloor(): Verdict | null {
    if (this.phase === 'idle' || this.phase === 'over') return null;
    const hitter = this.lastHitter;
    if (this.farBounces > 0) return this.point(hitter, this.hits === 1 && this.server === hitter ? 'ace' : 'missed');
    if (this.netTouched) return this.point(other(hitter), 'net');
    return this.point(other(hitter), this.phase === 'serve' ? 'serveFault' : 'out');
  }
}

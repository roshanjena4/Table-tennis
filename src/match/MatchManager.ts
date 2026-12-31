import { other, type Side } from '../config';
import { RallyReferee, type PointReason, type Verdict } from './RallyReferee';
import { Scoring } from './Scoring';

export type MatchPhase = 'intro' | 'serve' | 'rally' | 'pointOver' | 'finished';

export type MatchEvent =
  | { type: 'matchStart' }
  | { type: 'serveReady'; server: Side }
  | { type: 'point'; winner: Side; reason: PointReason; hits: number }
  | { type: 'let' }
  | { type: 'finished'; winner: Side };

const INTRO_TIME = 1.6;
const POINT_PAUSE = 2.1;

/** Runs a complete game to 11: intro, serve, rally, point, repeat, finish. */
export class MatchManager {
  phase: MatchPhase = 'intro';
  readonly referee = new RallyReferee();
  /** Simulated seconds since the match began (excludes pauses). */
  duration = 0;
  longestRally = 0;
  private timer = INTRO_TIME;

  constructor(readonly scoring: Scoring, private readonly emit: (e: MatchEvent) => void) {
    emit({ type: 'matchStart' });
  }

  get server(): Side {
    return this.scoring.server;
  }

  /** Called when the server strikes the ball. */
  serveStruck(): void {
    this.referee.begin(this.server);
    this.phase = 'rally';
  }

  judge(v: Verdict | null): void {
    if (!v || this.phase !== 'rally') return;
    this.phase = 'pointOver';
    this.timer = POINT_PAUSE;
    if (v.type === 'let') {
      this.emit({ type: 'let' });
      return;
    }
    const hits = this.referee.hits;
    this.longestRally = Math.max(this.longestRally, hits);
    this.scoring.addPoint(v.winner);
    this.emit({ type: 'point', winner: v.winner, reason: v.reason, hits });
  }

  step(dt: number): void {
    if (this.phase === 'finished') return;
    this.duration += dt;
    if (this.phase !== 'intro' && this.phase !== 'pointOver') return;
    this.timer -= dt;
    if (this.timer > 0) return;
    const winner = this.scoring.winner;
    if (winner) {
      this.phase = 'finished';
      this.emit({ type: 'finished', winner });
    } else {
      this.phase = 'serve';
      this.emit({ type: 'serveReady', server: this.server });
    }
  }
}

/** Human readable explanation of a point, from the player's perspective. */
export function describePoint(winner: Side, reason: PointReason, opponentName: string): string {
  const loser = other(winner) === 'player' ? 'You' : opponentName;
  const won = winner === 'player' ? 'You' : opponentName;
  switch (reason) {
    case 'missed': return `${loser} missed the return`;
    case 'ace': return `Ace. ${won} served a winner`;
    case 'doubleBounce': return `Double bounce on ${loser === 'You' ? 'your' : 'their'} side`;
    case 'out': return `${loser} hit it off the table`;
    case 'net': return `${loser} hit the net`;
    case 'ownSide': return `${loser} hit it into ${loser === 'You' ? 'your' : 'their'} own side`;
    case 'volley': return `${loser} hit it before the bounce`;
    case 'serveFault': return `Service fault by ${loser === 'You' ? 'you' : loser}`;
  }
}

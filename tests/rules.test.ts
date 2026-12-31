import { describe, expect, it } from 'vitest';
import { RallyReferee } from '../src/match/RallyReferee';
import { Scoring } from '../src/match/Scoring';

const score = (p: number, o: number): Scoring => {
  const s = new Scoring('player');
  while (s.player < p || s.opponent < o) {
    if (s.player < p) s.addPoint('player');
    if (s.opponent < o) s.addPoint('opponent');
  }
  return s;
};

describe('scoring', () => {
  it('ends at 11 with a two point lead', () => {
    const s = score(9, 9);
    s.addPoint('player'); s.addPoint('player');
    expect(s.winner).toBe('player');
    s.addPoint('opponent');
    expect(s.opponent).toBe(9);
  });

  it('continues past 10-10 until two clear', () => {
    const s = score(10, 10);
    s.addPoint('opponent');
    expect(s.winner).toBeNull();
    expect(s.matchPoint).toBe('opponent');
    s.addPoint('player');
    expect(s.matchPoint).toBeNull();
    s.addPoint('player'); s.addPoint('player');
    expect(s.winner).toBe('player');
    expect([s.player, s.opponent]).toEqual([13, 11]);
  });

  it('rotates service every two points, then every point at deuce', () => {
    const s = new Scoring('player');
    const order: string[] = [];
    for (let i = 0; i < 24; i++) { order.push(s.server[0]!); s.addPoint(i % 2 ? 'player' : 'opponent'); }
    expect(order.join('')).toBe('ppooppooppooppooppoo' + 'popo');
  });
});

describe('referee', () => {
  const served = (): RallyReferee => {
    const r = new RallyReferee();
    r.begin('player');
    r.onPaddle('player', false);
    return r;
  };
  const inRally = (): RallyReferee => {
    const r = served();
    r.onTable('player'); r.onTable('opponent'); r.onPaddle('opponent', true);
    return r;
  };

  it('requires the serve to bounce on the server side first', () => {
    expect(served().onTable('opponent')).toMatchObject({ winner: 'opponent', reason: 'serveFault' });
    const r = served();
    expect(r.onTable('player')).toBeNull();
    expect(r.onTable('player')).toMatchObject({ winner: 'opponent' });
  });

  it('replays a serve that clips the net and lands', () => {
    const r = served();
    r.onTable('player'); r.onNet();
    expect(r.onTable('opponent')).toEqual({ type: 'let' });
  });

  it('scores an ace', () => {
    const r = served();
    r.onTable('player'); r.onTable('opponent');
    expect(r.onFloor()).toMatchObject({ winner: 'player', reason: 'ace' });
  });

  it('net touch during a rally plays on, or loses the point if it does not cross', () => {
    const over = inRally();
    over.onNet();
    expect(over.onTable('player')).toBeNull();
    const back = inRally();
    back.onNet();
    expect(back.onTable('opponent')).toMatchObject({ winner: 'player', reason: 'net' });
  });

  it('judges out, missed returns, double bounces and volleys', () => {
    expect(inRally().onFloor()).toMatchObject({ winner: 'player', reason: 'out' });
    const missed = inRally();
    missed.onTable('player');
    expect(missed.onFloor()).toMatchObject({ winner: 'opponent', reason: 'missed' });
    const dbl = inRally();
    dbl.onTable('player');
    expect(dbl.onTable('player')).toMatchObject({ winner: 'opponent', reason: 'doubleBounce' });
    expect(inRally().onPaddle('player', false)).toMatchObject({ winner: 'opponent', reason: 'volley' });
    expect(inRally().onPaddle('player', true)).toMatchObject({ winner: 'player', reason: 'out' });
  });

  it('awards only one point per rally', () => {
    const r = inRally();
    r.onFloor();
    expect(r.onFloor()).toBeNull();
    expect(r.onTable('player')).toBeNull();
  });
});

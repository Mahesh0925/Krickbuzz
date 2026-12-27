import { beforeEach, describe, expect, it } from 'vitest';
import { useMatchStore } from './useMatchStore';
import type { Ball, Match } from '../types/match';

const match: Match = {
  id: 'demo',
  cycle: 1,
  lastSeq: 0,
  total: 0,
  wickets: 0,
  legal: 0,
  overs: 0,
  runRate: 0,
  requiredRate: 0,
  striker: 'Batter A',
  nonStriker: 'Batter B',
  bowler: 'Bowler A',
  target: 188,
  innings: 2,
  lastBall: 'Match underway',
  status: 'LIVE',
};

const ball = (seq: number): Ball => ({
  seq,
  over: 0,
  ball: seq,
  runs: 1,
  batterRuns: 1,
  extras: 0,
  wicket: false,
  kind: 'RUN',
  legal: true,
  batter: 'Suryakumar Yadav',
  bowler: 'Mitchell Starc',
  commentary: 'Single',
  at: new Date().toISOString(),
});

describe('match store replay and reconnect handling', () => {
  beforeEach(() => useMatchStore.setState({ match: null, balls: [] }));

  it('merges replay after the stored cursor, sorts it, and removes duplicate sequences', () => {
    useMatchStore.getState().replay([ball(1), ball(2)], match, 0);
    useMatchStore.getState().replay([ball(2), ball(3), ball(4)], match, 2);

    expect(useMatchStore.getState().balls.map((delivery) => delivery.seq)).toEqual([1, 2, 3, 4]);
  });

  it('ignores duplicate or out-of-order live deliveries after reconnect', () => {
    useMatchStore.getState().replay([ball(4), ball(5)], match, 3);
    useMatchStore.getState().appendBall(ball(5), match);
    useMatchStore.getState().appendBall(ball(4), match);
    useMatchStore.getState().appendBall(ball(6), match);

    expect(useMatchStore.getState().balls.map((delivery) => delivery.seq)).toEqual([4, 5, 6]);
  });

  it('clears old deliveries when the admin restarts the match', () => {
    useMatchStore.getState().replay([ball(1), ball(2)], match, 0);
    useMatchStore.getState().resetMatch({ ...match, cycle: 2, lastSeq: 2 });

    expect(useMatchStore.getState().balls).toEqual([]);
    expect(useMatchStore.getState().match?.cycle).toBe(2);
  });

  it('drops old-cycle balls when a reconnect replay arrives after a missed restart', () => {
    useMatchStore.getState().replay([ball(1), ball(2)], match, 0);
    useMatchStore.getState().replay([ball(3)], { ...match, cycle: 2, lastSeq: 3 }, 2);

    expect(useMatchStore.getState().balls.map((delivery) => delivery.seq)).toEqual([3]);
  });
});

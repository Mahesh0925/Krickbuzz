import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { balls, makeBall, match } from '../src/server.js';

const initial = structuredClone(match);
beforeEach(() => {
  Object.assign(match, initial);
  balls.splice(0);
});
afterEach(() => vi.restoreAllMocks());

function deliveryRandom(...values: number[]) {
  const random = vi.spyOn(Math, 'random');
  for (const value of values) random.mockReturnValueOnce(value);
  return random;
}

describe('delivery scoring regressions', () => {
  it('keeps no-ball batter runs and extras separate without consuming a legal ball', () => {
    deliveryRandom(0.6, 0.01, 0.9);
    const ball = makeBall();
    expect(ball).toMatchObject({ kind: 'NO_BALL', batterRuns: 2, extras: 1, legal: false });
    expect(match).toMatchObject({ total: 3, legal: 0, wickets: 0, striker: initial.striker });
  });

  it('does not credit wides to the batter or rotate strike', () => {
    deliveryRandom(0.8, 0.01, 0.1);
    const ball = makeBall();
    expect(ball).toMatchObject({ kind: 'WIDE', batterRuns: 0, extras: 1, legal: false });
    expect(match).toMatchObject({ total: 1, legal: 0, striker: initial.striker });
  });

  it('rotates strike for odd batter runs and at the end of a legal over', () => {
    deliveryRandom(0.4, 0.9, 0.9);
    expect(makeBall().batterRuns).toBe(1);
    expect(match.striker).toBe(initial.nonStriker);
    match.legal = 5;
    deliveryRandom(0.1, 0.9, 0.9);
    makeBall();
    expect(match.legal).toBe(6);
    expect(match.striker).toBe(initial.striker);
  });
});

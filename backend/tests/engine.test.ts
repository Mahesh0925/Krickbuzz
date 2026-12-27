import { describe, expect, it } from 'vitest';
import { makeBall, balls, match } from '../src/server.js';

describe('demo cricket engine', () => {
  it('generates sequenced deliveries with a valid outcome', () => {
    const before = balls.at(-1)?.seq ?? match.lastSeq;
    const b = makeBall();
    expect(b.seq).toBe(before + 1);
    expect(['DOT', 'RUN', 'FOUR', 'SIX', 'WICKET', 'WIDE', 'NO_BALL']).toContain(b.kind);
    expect(b.over).toBeGreaterThanOrEqual(0);
    expect(b.ball).toBeGreaterThanOrEqual(1);
  });
  it('updates the tracked match score and delivery count', () => {
    const n = match.balls;
    makeBall();
    expect(match.balls).toBe(n + 1);
  });

  it('stops generating deliveries at the 20-over limit', () => {
    match.legal = 120;
    match.overs = 20;
    match.status = 'LIVE';
    const count = balls.length;

    makeBall();

    expect(balls).toHaveLength(count);
    expect(match.status).toBe('COMPLETE');
  });
});

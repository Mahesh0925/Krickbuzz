import { describe, expect, it } from 'vitest';
import { firstInnings } from './demoScorecard';

describe('first innings demo scorecard', () => {
  it('keeps the eleven-player batting sheet and over totals aligned to 187/6', () => {
    expect(firstInnings.batting).toHaveLength(11);
    expect(firstInnings.bowling).toHaveLength(6);
    expect(firstInnings.runsPerOver).toHaveLength(20);
    expect(firstInnings.runsPerOver.reduce((sum, runs) => sum + runs, 0)).toBe(firstInnings.total);
    expect(
      firstInnings.batting.reduce((sum, player) => sum + player.runs, firstInnings.extras)
    ).toBe(firstInnings.total);
  });
});

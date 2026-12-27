import { describe, expect, it } from 'vitest';
import { bucketRuns, scorePrediction } from '../src/scoring/predictions.js';

describe('prediction scoring', () => {
  it('maps over totals to the three supported ranges', () => {
    expect(bucketRuns(0)).toBe('0-5');
    expect(bucketRuns(6)).toBe('6-10');
    expect(bucketRuns(11)).toBe('11+');
  });

  it('awards 10 for exact and 3 for adjacent predictions', () => {
    expect(scorePrediction('6-10', 8)).toBe(10);
    expect(scorePrediction('0-5', 8)).toBe(3);
    expect(scorePrediction('11+', 8)).toBe(3);
    expect(scorePrediction('11+', 2)).toBe(0);
  });
});

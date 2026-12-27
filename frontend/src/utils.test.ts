import { describe, expect, it } from 'vitest';
import { formatOvers, nextPredictionOver } from './utils';

describe('cricket display helpers', () => {
  it('formats legal balls as cricket overs', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(7)).toBe('1.1');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('offers the next over for predictions', () => {
    expect(nextPredictionOver(0)).toBe(1);
    expect(nextPredictionOver(11)).toBe(2);
  });
});

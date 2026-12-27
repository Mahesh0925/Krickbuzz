export type RunBucket = '0-5' | '6-10' | '11+';

export function bucketRuns(runs: number): RunBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(prediction: RunBucket, actualRuns: number): number {
  const actual = bucketRuns(actualRuns);
  if (prediction === actual) return 10;
  const order: RunBucket[] = ['0-5', '6-10', '11+'];
  return Math.abs(order.indexOf(prediction) - order.indexOf(actual)) === 1 ? 3 : 0;
}

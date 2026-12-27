export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function nextPredictionOver(legalBalls: number): number {
  return Math.floor(legalBalls / 6) + 1;
}

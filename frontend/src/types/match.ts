export type Ball = {
  seq: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  wicket: boolean;
  kind: string;
  legal: boolean;
  batter: string;
  bowler: string;
  batterRuns: number;
  commentary: string;
  at: string;
};

export type Match = {
  id: string;
  cycle: number;
  lastSeq: number;
  total: number;
  wickets: number;
  legal: number;
  overs: number;
  runRate: number;
  requiredRate: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  target: number;
  innings: number;
  lastBall: string;
  status: string;
};

export type ChatMessage = {
  id: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
};

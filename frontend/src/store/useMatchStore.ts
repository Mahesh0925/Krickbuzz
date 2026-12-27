import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Ball, Match } from '../types/match';

type MatchState = {
  match: Match | null;
  balls: Ball[];
  setMatch: (match: Match) => void;
  resetMatch: (match: Match) => void;
  replay: (balls: Ball[], match: Match, afterSequence: number) => void;
  appendBall: (ball: Ball, match: Match) => void;
  updateCommentary: (seq: number, commentary: string) => void;
};

export const useMatchStore = create<MatchState>()(
  persist(
    (set) => ({
      match: null,
      balls: [],
      setMatch: (match) => set({ match }),
      resetMatch: (match) => set({ match, balls: [] }),
      replay: (incoming, match, afterSequence) =>
        set((state) => {
          const sameCycle = state.match?.cycle === match.cycle;
          const bySequence = new Map(
            (sameCycle ? state.balls : []).map((ball) => [ball.seq, ball])
          );
          for (const ball of incoming) if (ball.seq > afterSequence) bySequence.set(ball.seq, ball);
          return {
            match,
            balls: [...bySequence.values()].sort((a, b) => a.seq - b.seq).slice(-120),
          };
        }),
      appendBall: (ball, match) =>
        set((state) => {
          const sameCycle = state.match?.cycle === match.cycle;
          const currentBalls = sameCycle ? state.balls : [];
          return {
            match,
            balls:
              ball.seq > (currentBalls.at(-1)?.seq ?? 0)
                ? [...currentBalls, ball].slice(-120)
                : currentBalls,
          };
        }),
      updateCommentary: (seq, commentary) =>
        set((state) => ({
          balls: state.balls.map((ball) => (ball.seq === seq ? { ...ball, commentary } : ball)),
        })),
    }),
    {
      name: 'krikbuzz-match-cache',
      partialize: (state) => ({ match: state.match, balls: state.balls }),
    }
  )
);

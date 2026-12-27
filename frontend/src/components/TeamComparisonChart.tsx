import { useMemo } from 'react';
import type { Ball } from '../types/match';
import { firstInnings } from '../data/demoScorecard';

export function TeamComparisonChart({ balls }: { balls: Ball[] }) {
  const secondInningsRuns = useMemo(() => {
    const totals = Array.from({ length: 20 }, () => 0);
    for (const ball of balls) {
      if (ball.over >= 0 && ball.over < totals.length) totals[ball.over] += ball.runs + ball.extras;
    }
    return totals;
  }, [balls]);

  const bottom = 169;
  const groupWidth = 38;
  const chartStart = 45;
  const maxRuns =
    Math.ceil(Math.max(24, ...firstInnings.runsPerOver, ...secondInningsRuns) / 6) * 6;
  const scale = 120 / maxRuns;
  return (
    <section className="panel chart-panel team-chart-panel">
      <div className="panel-title">
        <div>
          <h2>Runs per over comparison</h2>
          <p>Australia first innings vs India chase</p>
        </div>
        <div className="team-chart-legend">
          <span>
            <i className="aus-key" /> AUS
          </span>
          <span>
            <i className="ind-key" /> IND
          </span>
        </div>
      </div>
      <div className="team-chart-scroll">
        <svg
          viewBox="0 0 820 205"
          role="img"
          aria-label="Runs per over comparison between Australia and India"
          preserveAspectRatio="none"
        >
          {[0, 1, 2, 3, 4].map((line) => {
            const value = Math.round((maxRuns * line) / 4);
            const y = bottom - line * 30;
            return (
              <g key={line}>
                <line x1="39" x2="812" y1={y} y2={y} stroke="#26312a" strokeDasharray="3 4" />
                <text x="4" y={y + 3} fill="#89958b" fontSize="9">
                  {value}
                </text>
              </g>
            );
          })}
          {firstInnings.runsPerOver.map((ausRuns, over) => {
            const x = chartStart + over * groupWidth;
            const ausHeight = ausRuns * scale;
            const indHeight = secondInningsRuns[over] * scale;
            return (
              <g key={over}>
                <rect
                  x={x}
                  y={bottom - ausHeight}
                  width="13"
                  height={ausHeight}
                  rx="2"
                  fill="#89958b"
                >
                  <title>
                    Over {over + 1}: Australia {ausRuns} runs
                  </title>
                </rect>
                <rect
                  x={x + 15}
                  y={bottom - indHeight}
                  width="13"
                  height={indHeight}
                  rx="2"
                  fill="#cfff4d"
                >
                  <title>
                    Over {over + 1}: India {secondInningsRuns[over]} runs
                  </title>
                </rect>
                <text x={x + 13} y="188" textAnchor="middle" fill="#89958b" fontSize="8">
                  {over + 1}
                </text>
              </g>
            );
          })}
          <text x="4" y="28" fill="#89958b" fontSize="8">
            RUNS
          </text>
        </svg>
      </div>
    </section>
  );
}

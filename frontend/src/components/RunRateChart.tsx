import { useMemo } from 'react';
import type { Ball } from '../types/match';

export function RunRateChart({ balls }: { balls: Ball[] }) {
  const data = useMemo(() => {
    const overs = new Map<number, number>();
    for (const ball of balls)
      overs.set(ball.over, (overs.get(ball.over) || 0) + ball.runs + ball.extras);
    return [...overs.entries()]
      .sort(([a], [b]) => a - b)
      .map(([over, runs]) => ({ over: `Ov ${over + 1}`, runs }));
  }, [balls]);

  const maxRuns = Math.max(6, ...data.map((item) => item.runs));
  return (
    <section className="panel chart-panel">
      <div className="panel-title">
        <div>
          <h2>Runs per over</h2>
          <p>Calculated from the live ball feed</p>
        </div>
        <span className="updated">
          <span /> LIVE DATA
        </span>
      </div>
      {data.length ? (
        <div className="run-chart">
          <svg
            viewBox="0 0 640 160"
            role="img"
            aria-label="Runs scored in each over"
            preserveAspectRatio="none"
          >
            {[0, 1, 2, 3].map((line) => (
              <g key={line}>
                <line
                  x1="34"
                  x2="634"
                  y1={12 + line * 35}
                  y2={12 + line * 35}
                  stroke="#26312a"
                  strokeDasharray="3 4"
                />
                <text x="4" y={15 + line * 35} fill="#89958b" fontSize="9">
                  {Math.ceil((maxRuns * (3 - line)) / 3)}
                </text>
              </g>
            ))}
            {data.map((item, index) => {
              const width = Math.min(36, 560 / data.length - 10);
              const gap = (600 - data.length * width) / Math.max(1, data.length);
              const height = (item.runs / maxRuns) * 104;
              const x = 38 + gap / 2 + index * (width + gap);
              return (
                <g key={item.over}>
                  <rect x={x} y={128 - height} width={width} height={height} rx="3" fill="#cfff4d">
                    <title>
                      {item.over}: {item.runs} runs
                    </title>
                  </rect>
                  <text x={x + width / 2} y="146" textAnchor="middle" fill="#89958b" fontSize="9">
                    {item.over}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="empty">The over chart appears after the first delivery.</div>
      )}
    </section>
  );
}

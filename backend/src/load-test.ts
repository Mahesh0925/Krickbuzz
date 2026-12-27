import { WebSocket } from 'ws';

const baseUrl = process.env.LOAD_TEST_URL || 'http://localhost:5000';
const socketUrl = baseUrl.replace(/^http/, 'ws');
const clientCount = Number(process.env.LOAD_TEST_CLIENTS || 50);
const durationMs = Number(process.env.LOAD_TEST_DURATION_MS || 10_000);
type ClientState = {
  socket: WebSocket;
  ready: boolean;
  replay: boolean;
  seqs: number[];
  latencies: number[];
  error?: string;
};
const maxP95LatencyMs = Number(process.env.LOAD_TEST_MAX_P95_MS || 2000);

async function run(): Promise<void> {
  const health = await fetch(`${baseUrl}/api/health`);
  if (!health.ok) throw new Error(`API health check returned ${health.status}`);
  const baselineResponse = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
  if (!baselineResponse.ok) throw new Error(`Ball history returned ${baselineResponse.status}`);
  const baseline = (await baselineResponse.json()) as { balls: Array<{ seq: number }> };
  const cursor = baseline.balls.at(-1)?.seq || 0;
  const clients: ClientState[] = Array.from({ length: clientCount }, () => ({
    socket: new WebSocket(`${socketUrl}/ws?since=${cursor}`),
    ready: false,
    replay: false,
    seqs: [],
    latencies: [],
  }));
  const started = Date.now();

  await Promise.all(
    clients.map(
      (client) =>
        new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('WebSocket connection timed out')),
            5000
          );
          client.socket.once('open', () => {
            client.ready = true;
            clearTimeout(timeout);
          });
          client.socket.on('message', (raw) => {
            const event = JSON.parse(raw.toString()) as {
              type: string;
              balls?: Array<{ seq: number }>;
              ball?: { seq: number; at: string };
            };
            if (event.type === 'replay') {
              client.replay = true;
              if (event.balls?.some((ball) => ball.seq <= cursor))
                client.error = 'Replay included a delivery at or before the requested cursor';
              resolve();
            }
            if (event.type === 'ball' && event.ball) {
              client.seqs.push(event.ball.seq);
              client.latencies.push(Math.max(0, Date.now() - Date.parse(event.ball.at)));
            }
          });
          client.socket.once('error', (error) => {
            clearTimeout(timeout);
            reject(error);
          });
        })
    )
  );

  await new Promise((resolve) => setTimeout(resolve, durationMs));
  const sequences = clients.map((client) => client.seqs);
  const reference = sequences[0] || [];
  const sameSequence = sequences.every(
    (seqs) => JSON.stringify(seqs) === JSON.stringify(reference)
  );
  const ordered = reference.every((seq, index) => index === 0 || seq === reference[index - 1] + 1);
  const sortedLatency = clients.flatMap((client) => client.latencies).sort((a, b) => a - b);
  const p95LatencyMs =
    sortedLatency[Math.max(0, Math.ceil(sortedLatency.length * 0.95) - 1)] ?? null;
  const failures = clients.flatMap((client, index) => [
    ...(!client.ready ? [`client ${index} did not open`] : []),
    ...(!client.replay ? [`client ${index} received no replay frame`] : []),
    ...(client.error ? [`client ${index}: ${client.error}`] : []),
  ]);
  if (!sameSequence) failures.push('clients did not receive identical live sequence lists');
  if (!ordered) failures.push('live ball sequences were not contiguous and ordered');
  if (reference.length === 0) failures.push('no live ball event arrived during the load window');
  if (p95LatencyMs !== null && p95LatencyMs > maxP95LatencyMs)
    failures.push(`p95 delivery latency exceeded ${maxP95LatencyMs}ms`);
  const result = {
    clients: clientCount,
    connected: clients.filter((client) => client.ready).length,
    replayFrames: clients.filter((client) => client.replay).length,
    liveBallsPerClient: reference.length,
    ordered,
    sameSequence,
    p95LatencyMs,
    maxP95LatencyMs,
    elapsedMs: Date.now() - started,
    failures,
  };
  clients.forEach((client) => client.socket.close());
  console.log(JSON.stringify(result, null, 2));
  if (failures.length) process.exitCode = 1;
}

void run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

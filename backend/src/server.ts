import { isAllowedOrigin } from './config.js';
import { RepositoryStartupError } from './startup-errors.js';
import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { generateGroundedAnswer, generateMatchText, moderateChat } from './ai/provider.js';
import { scorePrediction } from './scoring/predictions.js';
import { healthRouter } from './routes/health.routes.js';
import { createTestRouter } from './routes/test.routes.js';
import {
  closeRepository,
  eventBusMode,
  initializeRepository,
  persistState,
  publishEvent,
  repositoryMode,
  subscribeToEvents,
} from './repository.js';

const app = express();
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || isAllowedOrigin(origin)) return callback(null, true);
      return callback(new Error('Origin is not allowed by CORS'));
    },
  })
);
app.use(express.json({ limit: '32kb' }));
app.use('/api/health', healthRouter);
app.use(async (_req, _res, next) => {
  try {
    await repositoryReady;
    next();
  } catch (error) {
    next(error);
  }
});
const secret = process.env.JWT_SECRET || 'local-demo-secret-change-me';
type User = {
  id: string;
  name: string;
  email: string;
  role: 'fan' | 'admin';
  passwordHash: string;
};
type Ball = {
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
const users: User[] = [];
const predictions: any[] = [];
const chats: any[] = [];
const balls: Ball[] = [];
const clients = new Set<WebSocket>();
let lastSequence = 0;
const MAX_OVERS = 20;
const MAX_LEGAL_BALLS = MAX_OVERS * 6;
const initialMatch = {
  id: 'demo',
  title: 'India vs Australia · 2nd T20I',
  venue: 'Narendra Modi Stadium, Ahmedabad',
  cycle: 1,
  lastSeq: 0,
  status: 'LIVE',
  innings: 2,
  total: 0,
  wickets: 0,
  target: 188,
  overs: 0,
  legal: 0,
  balls: 0,
  runRate: 0,
  requiredRate: 0,
  batting: 'IND',
  bowling: 'AUS',
  striker: 'Suryakumar Yadav',
  nonStriker: 'Rinku Singh',
  bowler: 'Mitchell Starc',
  lastBall: 'Match underway',
};
const match = { ...initialMatch };
let shuttingDown = false;
const repositoryReady = initializeRepository().then((snapshot) => {
  if (!snapshot) return;
  const hadLegacyPasswords = (snapshot.users as Array<Record<string, unknown>>).some((user) =>
    Object.prototype.hasOwnProperty.call(user, 'password')
  );
  const restoredUsers = (snapshot.users as Array<User & { password?: string }>).map(
    ({ password: _legacyPassword, ...user }) => user
  );
  users.splice(0, users.length, ...restoredUsers);
  predictions.splice(0, predictions.length, ...(snapshot.predictions as any[]));
  chats.splice(0, chats.length, ...(snapshot.chats as any[]));
  balls.splice(0, balls.length, ...(snapshot.balls as Ball[]));
  Object.assign(match, snapshot.match);
  // Older snapshots do not contain lastSeq. Recover the best cursor available.
  lastSequence = Math.max(
    Number(snapshot.lastSeq || 0),
    Number(match.lastSeq || 0),
    ...balls.map((ball) => ball.seq),
    0
  );
  match.lastSeq = lastSequence;
  if (hadLegacyPasswords)
    return persistState({ users, predictions, chats, balls, match, lastSeq: lastSequence });
});
function sendLocalEvent(event: unknown): void {
  const data = JSON.stringify(event);
  for (const client of clients) if (client.readyState === WebSocket.OPEN) client.send(data);
}
function emitEvent(event: unknown): void {
  if (eventBusMode === 'redis-pubsub') {
    void publishEvent(event).then((published) => {
      if (!published) sendLocalEvent(event);
    });
  } else sendLocalEvent(event);
}
function persistCurrentState(): Promise<void> {
  return persistState({ users, predictions, chats, balls, match, lastSeq: lastSequence });
}
function persistAndEmit(event: unknown): void {
  // Deliver a stable event only after its snapshot has been stored.
  const payload = structuredClone(event);
  void persistCurrentState().then(() => emitEvent(payload)).catch(() => {
    console.error('Event not published because state persistence failed');
  });
}
function persistWithoutEvent(): void {
  void persistCurrentState().catch(() => console.error('State persistence failed'));
}
subscribeToEvents(sendLocalEvent);
const batters = [
  'Suryakumar Yadav',
  'Rinku Singh',
  'Hardik Pandya',
  'Axar Patel',
  'Jasprit Bumrah',
  'Sanju Samson',
  'Ravindra Jadeja',
  'Kuldeep Yadav',
  'Arshdeep Singh',
  'Mohammed Siraj',
  'Prasidh Krishna',
];
const bowlers = [
  'Mitchell Starc',
  'Josh Hazlewood',
  'Pat Cummins',
  'Adam Zampa',
  'Nathan Ellis',
  'Tanveer Sangha',
];
const id = () => Math.random().toString(36).slice(2, 11);
const overLabel = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;

function makeBall(): Ball {
  if (match.status !== 'LIVE' || match.legal >= MAX_LEGAL_BALLS) {
    match.status = 'COMPLETE';
    running = false;

    const lastBall = balls.at(-1);
    if (!lastBall) {
      throw new Error('Cannot complete a match before its first delivery');
    }
    return lastBall;
  }

  const deliveryOver = Math.floor(match.legal / 6);
  const deliveryBall = (match.legal % 6) + 1;

  const p = Math.random();
  let batterRuns =
    p < 0.26 ? 0 :
    p < 0.55 ? 1 :
    p < 0.68 ? 2 :
    p < 0.76 ? 3 :
    p < 0.9 ? 4 : 6;

  const legal = Math.random() > 0.055;
  const extraKind = legal
    ? null
    : Math.random() < 0.75
      ? 'WIDE'
      : 'NO_BALL';

  if (extraKind === 'WIDE') batterRuns = 0;

  const extras = legal ? 0 : 1;
  const wicket = legal && Math.random() < 0.055 && batterRuns < 4;

  const batter = match.striker;

  const kind = wicket
    ? 'WICKET'
    : extraKind
      ? extraKind
      : batterRuns === 4
        ? 'FOUR'
        : batterRuns === 6
          ? 'SIX'
          : batterRuns === 0
            ? 'DOT'
            : 'RUN';

  // Update team score separately from individual batter score.
  match.total += batterRuns + extras;

  if (wicket) match.wickets++;
  if (legal) match.legal++;

  match.balls++;

  // Strike rotation for batter-scored odd runs.
  if (legal && batterRuns % 2 === 1) {
    [match.striker, match.nonStriker] = [
      match.nonStriker,
      match.striker,
    ];
  }

  // Rotate strike at the end of a completed over.
  if (legal && match.legal % 6 === 0) {
    [match.striker, match.nonStriker] = [
      match.nonStriker,
      match.striker,
    ];
  }

  if (wicket) {
    match.striker = batters[
      Math.min(match.wickets + 1, batters.length - 1)
    ];
  }

  match.overs = match.legal / 6;

  match.runRate = match.legal
    ? +(match.total / (match.legal / 6)).toFixed(2)
    : 0;

  const remaining = Math.max(0, MAX_LEGAL_BALLS - match.legal);

  match.requiredRate = remaining
    ? Number(
        (
          Math.max(0, match.target - match.total) /
          (remaining / 6)
        ).toFixed(2)
      )
    : 0;

  const fallback = wicket
    ? `${batter} is gone! A breakthrough for ${match.bowler}.`
    : batterRuns === 6
      ? `${batter} launches it into the stands. Six!`
      : batterRuns === 4
        ? 'Cracked away to the rope. Four runs.'
        : batterRuns === 0
          ? 'Excellent line. No run.'
          : `${batterRuns} run${batterRuns > 1 ? 's' : ''} taken.`;

  const b: Ball = {
    seq: ++lastSequence,
    over: deliveryOver,
    ball: deliveryBall,
    runs: batterRuns,
    extras,
    wicket,
    kind,
    legal,
    batter,
    bowler: match.bowler,
    batterRuns,
    commentary: fallback,
    at: new Date().toISOString(),
  };

  balls.push(b);

  match.lastSeq = lastSequence;
  match.lastBall = b.commentary;

  if (legal && match.legal % 6 === 0) {
    const over = b.over + 1;

    const overRuns = balls
      .filter((x) => x.over === over - 1)
      .reduce((sum, x) => sum + x.runs + x.extras, 0);

    for (const pick of predictions.filter(
      (x) =>
        x.matchId === 'demo' &&
        x.innings === match.innings &&
        x.over === over
    )) {
      pick.points = scorePrediction(pick.bucket, overRuns);
    }
  }

  if (legal && match.legal % 6 === 0) {
    match.bowler = bowlers[
      Math.floor(match.legal / 6) % bowlers.length
    ];
  }

  if (
    match.legal >= MAX_LEGAL_BALLS ||
    match.total >= match.target ||
    match.wickets >= 10
  ) {
    match.status = 'COMPLETE';
    running = false;
  }

  persistAndEmit({ type: 'ball', ball: b, match });

  void generateMatchText(
    `Delivery ${b.over}.${b.ball}: ${b.batter} faced ${b.bowler}; ${b.kind}; batter runs ${b.batterRuns}; extras ${b.extras}; wicket ${b.wicket}.`,
    fallback
  ).then((commentary) => {
    if (commentary === fallback || !balls.includes(b)) return;

    b.commentary = commentary;
    match.lastBall = commentary;

    persistAndEmit({
      type: 'commentary',
      seq: b.seq,
      commentary,
    });

  });

  return b;
}

let running =
  (process.env.SIMULATOR_ENABLED ?? (process.env.NODE_ENV === 'test' ? 'false' : 'true')) ===
  'true';
let timer: ReturnType<typeof setInterval> | undefined;
const tokenUser = (req: any, res: any, next: any) => {
  try {
    const authorization = String(req.headers.authorization || '');
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new Error('Missing bearer token');
    const t = match[1];
    req.user = jwt.verify(t, secret);
    next();
  } catch {
    res.status(401).json({ error: 'Authentication required' });
  }
};
const admin = (req: any, res: any, next: any) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
};
const safeUser = ({
  passwordHash: _passwordHash,
  password: _legacyPassword,
  ...u
}: User & { password?: string }) => u;
app.post('/api/auth/signup', async (req, res) => {
  const s = z
    .object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().min(1).max(60),
    })
    .safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: 'Invalid signup details' });
  if (users.some((u) => u.email === s.data.email.toLowerCase()))
    return res.status(409).json({ error: 'Email already registered' });
  const u: User = {
    id: id(),
    name: s.data.name.trim(),
    email: s.data.email.toLowerCase(),
    role: 'fan',
    passwordHash: await bcrypt.hash(s.data.password, 10),
  };
  users.push(u);
  persistWithoutEvent();
  res.status(201).json({
    token: jwt.sign({ id: u.id, role: u.role, name: u.name, email: u.email }, secret, {
      expiresIn: '7d',
    }),
    user: safeUser(u),
  });
});
app.post('/api/auth/login', async (req, res) => {
  const credentials = z
    .object({ email: z.string().email(), password: z.string().min(1) })
    .safeParse(req.body);
  if (!credentials.success) return res.status(400).json({ error: 'Invalid login details' });
  const u = users.find((x) => x.email === credentials.data.email.toLowerCase());
  if (!u || !(await bcrypt.compare(credentials.data.password, u.passwordHash)))
    return res.status(401).json({ error: 'Invalid email or password' });
  res.json({
    token: jwt.sign({ id: u.id, role: u.role, name: u.name, email: u.email }, secret, {
      expiresIn: '7d',
    }),
    user: safeUser(u),
  });
});
app.get('/api/matches', (_, res) => res.json({ matches: [{ ...match, balls: undefined }] }));
app.get('/api/matches/:id', (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  res.json(match);
});
app.get('/api/matches/:id/balls', (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const since = Number(req.query.since || 0);
  if (!Number.isSafeInteger(since) || since < 0)
    return res.status(400).json({ error: 'since must be a non-negative integer' });
  res.json({ balls: balls.filter((b) => b.seq > since) });
});
app.post('/api/matches/:id/predictions', tokenUser, (req: any, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const s = z
    .object({
      innings: z.number().int().positive(),
      over: z.number().int().positive(),
      bucket: z.enum(['0-5', '6-10', '11+']),
    })
    .safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: 'Invalid prediction' });
  if (match.status !== 'LIVE') return res.status(409).json({ error: 'Match is complete' });
  const nextOver = Math.floor(match.legal / 6) + 1;
  if (s.data.innings !== match.innings || s.data.over !== nextOver || s.data.over > MAX_OVERS)
    return res
      .status(400)
      .json({ error: 'Prediction must target the current innings and next over' });
  if (balls.some((b) => b.over + 1 === s.data.over))
    return res.status(409).json({ error: 'That over is locked' });
  if (
    predictions.some(
      (p) =>
        p.userId === req.user.id &&
        p.matchId === req.params.id &&
        p.innings === s.data.innings &&
        p.over === s.data.over
    )
  )
    return res.status(409).json({ error: 'Prediction already submitted' });
  const p = {
    id: id(),
    userId: req.user.id,
    matchId: req.params.id,
    ...s.data,
    createdAt: new Date().toISOString(),
    points: 0,
  };
  predictions.push(p);
  persistWithoutEvent();
  res.status(201).json(p);
});
app.get('/api/matches/:id/predictions/mine', tokenUser, (req: any, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const mine = predictions.filter(
    (prediction) => prediction.userId === req.user.id && prediction.matchId === req.params.id
  );
  res.json({ predictions: mine });
});
app.get('/api/matches/:id/leaderboard', (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const grouped = new Map<string, any>();
  for (const p of predictions) {
    let u = grouped.get(p.userId);
    if (!u) {
      const user = users.find((x) => x.id === p.userId);
      u = { id: p.userId, name: user?.name || 'Fan', points: 0, correct: 0, predictions: 0 };
      grouped.set(p.userId, u);
    }
    u.points += p.points;
    if (p.points === 10) u.correct++;
    u.predictions++;
  }
  res.json({ leaderboard: [...grouped.values()].sort((a, b) => b.points - a.points) });
});
app.post('/api/matches/:id/chat', tokenUser, async (req: any, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const text = String(req.body.text || '').trim();
  if (text.length < 1 || text.length > 400)
    return res.status(400).json({ error: 'Message must be 1–400 characters' });
  const now = Date.now();
  const recent = chats.filter(
    (message) => message.userId === req.user.id && now - Date.parse(message.createdAt) < 10000
  );
  if (recent.length >= 5) return res.status(429).json({ error: 'Please slow down' });
  const moderation = await moderateChat(text);
  if (!moderation.approved) return res.status(422).json({ error: moderation.reason });
  const m = {
    id: id(),
    userId: req.user.id,
    name: req.user.name,
    text,
    createdAt: new Date().toISOString(),
  };
  chats.push(m);
  persistAndEmit({ type: 'chat', message: m });
  res.status(201).json(m);
});
app.get('/api/matches/:id/chat', (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  res.json({ messages: chats.slice(-100) });
});
app.post('/api/matches/:id/ask', async (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const parsed = z.object({ question: z.string().trim().min(1).max(300) }).safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: 'Enter a question up to 300 characters' });
  const question = parsed.data.question;
  const q = question.toLowerCase();
  let answer = "I don't have enough match data to answer that question.";
  if (/current score|score now|what is the score/.test(q))
    answer = `${match.batting} are ${match.total}/${match.wickets}, chasing ${match.target}.`;
  else if (/required run rate|run rate required/.test(q))
    answer = `The required run rate is ${match.requiredRate} runs per over.`;
  else if (/run rate/.test(q)) answer = `The current run rate is ${match.runRate} runs per over.`;
  else if (/required|need.*win|runs.*win/.test(q))
    answer = `${Math.max(0, match.target - match.total)} runs are required to reach the target of ${match.target}.`;
  else if (/top scor|best strike/.test(q)) {
    const stats = new Map<string, { runs: number; balls: number }>();
    for (const b of balls) {
      const s = stats.get(b.batter) || { runs: 0, balls: 0 };
      s.runs += b.batterRuns;
      if (b.legal) s.balls++;
      stats.set(b.batter, s);
    }
    const [name, s] = [...stats.entries()].sort((a, b) => b[1].runs - a[1].runs)[0] || [];
    if (name)
      answer = `${name} leads the current innings with ${s.runs} runs from ${s.balls} balls.`;
  } else if (/six/.test(q))
    answer = `${balls.filter((b) => b.runs === 6).length} sixes have been hit in the tracked innings.`;
  else if (/wicket/.test(q))
    answer = `${match.wickets} wickets have fallen. ${
      balls
        .filter((b) => b.wicket)
        .map((b) => b.batter)
        .join(', ') || 'No dismissal recorded yet'
    }.`;
  else if (/previous over/.test(q))
    answer = `${match.lastBall} The score is ${match.total}/${match.wickets} after ${overLabel(match.legal)} overs.`;
  const knownNames = [...batters, ...bowlers, 'India', 'Australia', 'IND', 'AUS'];
  res.json({ answer: await generateGroundedAnswer(question, answer, knownNames) });
});
app.post('/api/matches/:id/simulate', tokenUser, admin, (req: any, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'Match not found' });
  const action = z.enum(['start', 'pause', 'resume', 'step', 'restart']).safeParse(req.body.action);
  if (!action.success)
    return res.status(400).json({ error: 'Action must be start, pause, resume, step or restart' });
  if (action.data === 'restart') {
    balls.splice(0, balls.length);
    predictions.splice(0, predictions.length);
    chats.splice(0, chats.length);
    Object.assign(match, {
      ...initialMatch,
      cycle: Number(match.cycle || 1) + 1,
      lastSeq: lastSequence,
    });
    running = process.env.NODE_ENV !== 'test';
    persistAndEmit({ type: 'match-restarted', match, lastSeq: lastSequence });
    return res.json({ running, ballsGenerated: balls.length, match });
  }
  if (match.status !== 'LIVE' && action.data !== 'pause')
    return res.status(409).json({ error: 'Match is complete' });
  if (action.data === 'pause') running = false;
  else if (action.data === 'start' || action.data === 'resume') running = true;
  else makeBall();
  res.json({ running, ballsGenerated: balls.length });
});
app.get('/api/admin/stats', tokenUser, admin, (_, res) =>
  res.json({
    running,
    ballsGenerated: balls.length,
    connections: clients.size,
    users: users.length,
    aiProvider: process.env.GEMINI_API_KEY ? 'gemini' : 'deterministic fallback',
    moderation: process.env.GEMINI_API_KEY
      ? 'gemini with deterministic fallback'
      : 'deterministic fallback',
    repository: repositoryMode,
    eventBus: eventBusMode,
  })
);
const server = createServer(app);
const wss = new WebSocketServer({
  server, path: '/ws',
  verifyClient: ({ origin }: { origin: string }) => !origin || isAllowedOrigin(origin),
});
wss.on('connection', (socket, req) => {
  const url = new URL(req.url || '/ws', 'http://localhost');
  const matchId = url.searchParams.get('matchId') || 'demo';
  const since = Number(url.searchParams.get('since') || 0);
  if (matchId !== 'demo' || !Number.isSafeInteger(since) || since < 0) {
    socket.close(1008, 'Invalid matchId or sequence cursor');
    return;
  }
  clients.add(socket);
  socket.send(JSON.stringify({ type: 'replay', balls: balls.filter((b) => b.seq > since), match }));
  socket.on('close', () => clients.delete(socket));
  socket.on('error', () => clients.delete(socket));
});
app.use('/api/test', (req, res, next) => {
  if (process.env.NODE_ENV === 'production') return tokenUser(req, res, () => admin(req, res, next));
  next();
}, createTestRouter({
  websocket: () => ({ available: server.listening, connections: clients.size }),
  match: () => match,
}));
const port = Number(process.env.PORT || 5000);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a valid port number');
async function bootstrapAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || users.some((user) => user.email === email)) return;
  const passwordHash = await bcrypt.hash(password, 10);
  users.push({ id: id(), email, name: 'Match Admin', role: 'admin', passwordHash });
  await persistState({ users, predictions, chats, balls, match, lastSeq: lastSequence });
}
const startup = process.env.NODE_ENV !== 'test'
  ? repositoryReady
    .then(() => shuttingDown ? undefined : bootstrapAdmin())
    .then(async () => {
      if (shuttingDown) return;
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => reject(error);
        server.once('error', onError);
        server.listen(port, '0.0.0.0', () => {
          server.off('error', onError);
          resolve();
        });
      });
      if (shuttingDown) return;
      console.log(`Krikbuzz API listening on port ${port}`);
      const interval = Number(process.env.SIMULATOR_INTERVAL_MS || 2500);
      timer = setInterval(() => {
        if (running && match.status === 'LIVE') makeBall();
      }, Number.isFinite(interval) ? Math.max(1000, interval) : 2500);
      timer.unref();
    })
    .catch(async (error: unknown) => {
      console.error(error instanceof RepositoryStartupError
        ? `${error.code ? '[' + error.code + '] ' : ''}${error.message}`
        : 'API initialization failed.');
      process.exitCode = 1;
      await closeRepository();
    })
  : Promise.resolve();
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  if (timer) clearInterval(timer);
  // Initialization may still be connecting or writing the initial admin.
  await startup;
  await repositoryReady.catch(() => undefined);
  for (const client of clients) client.close(1001, 'Server shutting down');
  const deadline = setTimeout(() => {
    for (const client of clients) client.terminate();
    server.closeAllConnections();
  }, 5000);
  deadline.unref();
  if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  clearTimeout(deadline);
  await closeRepository();
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const originError = error instanceof Error && error.message === 'Origin is not allowed by CORS';
  res.status(originError ? 403 : 500).json({ error: originError ? 'Origin not allowed' : 'Request failed' });
});
export { app, server, makeBall, match, balls };

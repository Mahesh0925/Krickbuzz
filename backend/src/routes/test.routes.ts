import { Router } from 'express';
import { checkDatabase, checkRedis } from '../repository.js';

type TestState = {
  websocket: () => { available: boolean; connections: number };
  match: () => { status: string; total: number; wickets: number; legal: number; lastSeq: number } | undefined;
};

export function createTestRouter(state: TestState) {
  const router = Router();
  // Bound memory by using a single process-wide window for these diagnostic routes.
  let windowStart = Date.now();
  let requests = 0;
  router.use((_req, res, next) => {
    if (Date.now() - windowStart >= 60000) { windowStart = Date.now(); requests = 0; }
    if (++requests > 120) return res.status(429).json({ error: 'Too many diagnostic requests' });
    res.set('Cache-Control', 'no-store');
    next();
  });
  const matchCheck = () => {
    const match = state.match();
    return match ? { exists: true, status: match.status, score: match.total,
      wickets: match.wickets, overs: `${Math.floor(match.legal / 6)}.${match.legal % 6}`,
      lastSeq: match.lastSeq } : { exists: false };
  };
  router.get('/ping', (_req, res) => res.json({ success: true, status: 'ok' }));
  router.get('/database', async (_req, res) => res.json(await checkDatabase()));
  router.get('/redis', async (_req, res) => res.json(await checkRedis()));
  router.get('/websocket', (_req, res) => res.json(state.websocket()));
  router.get('/match', (_req, res) => res.json(matchCheck()));
  router.get('/summary', async (_req, res) => {
    const [database, redis] = await Promise.all([checkDatabase(), checkRedis()]);
    res.json({ success: database.status !== 'unavailable' && redis.status !== 'unavailable',
      database, redis, websocket: state.websocket(), match: matchCheck() });
  });
  return router;
}

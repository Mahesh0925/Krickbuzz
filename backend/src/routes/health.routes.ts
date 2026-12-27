import { Router } from 'express';
import { checkDatabase, checkRedis } from '../repository.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const [database, redis] = await Promise.all([checkDatabase(), checkRedis()]);
  const healthy = database.status !== 'unavailable' && redis.status !== 'unavailable';
  res.set('Cache-Control', 'no-store').status(healthy ? 200 : 503).json({
    success: healthy,
    service: 'krikbuzz-api',
    status: healthy ? 'healthy' : 'unhealthy',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    environment: process.env.NODE_ENV || 'development',
    checks: { database: database.status, redis: redis.status },
  });
});

import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../src/repository.js', () => ({
  checkDatabase: async () => ({ status: 'unavailable', responseTimeMs: 1500 }),
  checkRedis: async () => ({ status: 'skipped', responseTimeMs: 0 }),
}));

import { healthRouter } from '../src/routes/health.routes.js';

describe('health dependency failures', () => {
  it('returns 503 with safe status information', async () => {
    const app = express();
    app.use('/api/health', healthRouter);
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      success: false, status: 'unhealthy',
      checks: { database: 'unavailable', redis: 'skipped' },
    });
    expect(response.body.checks).toEqual({ database: 'unavailable', redis: 'skipped' });
  });
});

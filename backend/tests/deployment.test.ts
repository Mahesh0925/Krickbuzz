import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import { app, server } from '../src/server.js';

describe('deployment endpoints', () => {
  afterAll(async () => {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves public health and read-only diagnostics in development', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ success: true, status: 'healthy', service: 'krikbuzz-api' });
    expect(Date.parse(health.body.timestamp)).not.toBeNaN();
    for (const [path, expected] of [
      ['ping', { success: true }],
      ['database', { status: 'skipped' }],
      ['redis', { status: 'skipped' }],
      ['websocket', { available: false, connections: 0 }],
      ['match', { exists: true, status: 'LIVE' }],
      ['summary', { success: true }],
    ] as const) {
      const response = await request(app).get('/api/test/' + path);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject(expected);
    }
  });

  it('restricts production diagnostics and permits health without credentials', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect((await request(app).get('/api/test/summary')).status).toBe(401);
      const secret = process.env.JWT_SECRET || 'local-demo-secret-change-me';
      const fan = jwt.sign({ role: 'fan' }, secret);
      const admin = jwt.sign({ role: 'admin' }, secret);
      expect((await request(app).get('/api/test/summary').set('Authorization', 'Bearer ' + fan)).status).toBe(403);
      expect((await request(app).get('/api/test/summary').set('Authorization', 'Bearer ' + admin)).status).toBe(200);
      expect((await request(app).get('/api/health')).status).toBe(200);
    } finally { process.env.NODE_ENV = previous; }
  });

  it('checks HTTP and WebSocket origins', async () => {
    expect((await request(app).get('/api/health').set('Origin', 'https://evil.example')).status).toBe(403);
    const local = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(local.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test port');
    const url = 'ws://127.0.0.1:' + address.port + '/ws';
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url, { origin: 'http://localhost:5173' });
      socket.once('error', reject);
      socket.once('open', () => { socket.close(); resolve(); });
    });
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url, { origin: 'https://evil.example' });
      socket.once('open', () => { socket.close(); reject(new Error('Unexpected connection')); });
      socket.once('error', () => resolve());
    });
  });
});

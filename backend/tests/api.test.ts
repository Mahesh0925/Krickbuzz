import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { app, balls, makeBall, match, server } from '../src/server.js';

describe('HTTP API', () => {
  afterAll(async () => {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns the health contract', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ success: true, service: 'krikbuzz-api', status: 'healthy', checks: { database: 'skipped', redis: 'skipped' } });
  });

  it('signs up fans and rejects admin actions for them', async () => {
    const email = `fan-${Date.now()}@example.com`;
    const signup = await request(app)
      .post('/api/auth/signup')
      .send({ email, password: 'password123', name: 'Test Fan' });
    expect(signup.status).toBe(201);
    expect(signup.body.user.role).toBe('fan');
    expect(signup.body.user.passwordHash).toBeUndefined();
    expect(signup.body.user.password).toBeUndefined();

    const allowedChat = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ text: 'Great over, keep it going!' });
    expect(allowedChat.status).toBe(201);
    expect((await request(app).get('/api/matches/demo/chat')).body.messages).toContainEqual(
      expect.objectContaining({ text: 'Great over, keep it going!' })
    );
    const moderated = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ text: 'This is shit' });
    expect(moderated.status).toBe(422);

    const prediction = {
      innings: 2,
      over: 1,
      bucket: '6-10',
    };
    const submitted = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send(prediction);
    expect(submitted.status).toBe(201);
    const mine = await request(app)
      .get('/api/matches/demo/predictions/mine')
      .set('Authorization', `Bearer ${signup.body.token}`);
    expect(mine.body.predictions).toContainEqual(expect.objectContaining(prediction));
    const duplicate = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send(prediction);
    expect(duplicate.status).toBe(409);

    const denied = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ action: 'pause' });
    expect(denied.status).toBe(403);
  });

  it('rejects duplicate signup', async () => {
    const email = `duplicate-${Date.now()}@example.com`;
    const body = { email, password: 'password123', name: 'Another Fan' };
    expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(201);
    expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(409);
  });

  it('replays sequenced balls after a cursor and broadcasts only later deliveries', async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind a port');

    makeBall();
    makeBall();
    const replaySocket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?since=0`);
    const replay = await new Promise<any>((resolve, reject) => {
      replaySocket.once('error', reject);
      replaySocket.once('message', (data) => resolve(JSON.parse(data.toString())));
    });
    expect(replay.type).toBe('replay');
    expect(replay.balls.map((ball: { seq: number }) => ball.seq)).toEqual(
      balls.map((ball) => ball.seq)
    );

    const cursor = balls.at(-1)!.seq;
    const liveSocket = new WebSocket(`ws://127.0.0.1:${address.port}/ws?since=${cursor}`);
    const initial = await new Promise<any>((resolve, reject) => {
      liveSocket.once('error', reject);
      liveSocket.once('message', (data) => resolve(JSON.parse(data.toString())));
    });
    expect(initial).toMatchObject({ type: 'replay', balls: [] });
    const liveEvent = new Promise<any>((resolve, reject) => {
      liveSocket.once('error', reject);
      liveSocket.on('message', (data) => {
        const event = JSON.parse(data.toString());
        if (event.type === 'ball') resolve(event);
      });
    });
    makeBall();
    const event = await liveEvent;
    expect(event.ball.seq).toBe(cursor + 1);
    expect(event.ball.seq).toBe(event.match.lastSeq);
    replaySocket.close();
    liveSocket.close();
  });

  it('lets an admin restart a completed match and clears its innings deliveries', async () => {
    const previousSequence = match.lastSeq;
    const previousCycle = match.cycle;
    match.status = 'COMPLETE';
    match.total = 188;
    const adminToken = jwt.sign(
      { role: 'admin' },
      process.env.JWT_SECRET || 'local-demo-secret-change-me'
    );

    const restarted = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'restart' });
    expect(restarted.status).toBe(200);
    expect(restarted.body.match).toMatchObject({ status: 'LIVE', total: 0, wickets: 0, legal: 0 });
    expect(restarted.body.match.cycle).toBe(previousCycle + 1);
    expect(restarted.body.match.lastSeq).toBe(previousSequence);
    expect((await request(app).get('/api/matches/demo/balls?since=0')).body.balls).toEqual([]);
    expect((await request(app).get('/api/matches/demo/leaderboard')).body.leaderboard).toEqual([]);
  });
});

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';

const isolated = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: '',
  REDIS_URL: '',
  JWT_SECRET: 'isolated-smoke-test-secret-32-characters',
  FRONTEND_URL: 'https://frontend.example',
  GEMINI_API_KEY: '',
  ADMIN_EMAIL: 'admin@example.test',
  ADMIN_PASSWORD: 'smoke-admin-password',
  SIMULATOR_ENABLED: 'false',
};

const invalid = spawnSync(process.execPath, ['--input-type=module', '-e',
  "import('./backend/dist/config.js')"], {
  env: { ...isolated, NODE_ENV: 'production', JWT_SECRET: '', DATABASE_URL: '', FRONTEND_URL: '' },
  encoding: 'utf8',
});
assert.notEqual(invalid.status, 0);
assert.match(invalid.stderr, /Missing required environment variables: JWT_SECRET, DATABASE_URL, FRONTEND_URL/);
const valid = spawnSync(process.execPath, ['--input-type=module', '-e',
  "import { isAllowedOrigin } from './backend/dist/config.js'; if (!isAllowedOrigin('https://frontend.example') || isAllowedOrigin('http://localhost:5173')) process.exit(1)"], {
  env: { ...isolated, NODE_ENV: 'production', DATABASE_URL: 'postgresql://example.invalid/db' },
  encoding: 'utf8',
});
assert.equal(valid.status, 0, valid.stderr);

const probe = createServer();
probe.listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const child = spawn(process.execPath, ['backend/dist/server.js'], {
  env: { ...isolated, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
child.stdout.on('data', (data) => { output += data; });
child.stderr.on('data', (data) => { output += data; });
const base = 'http://127.0.0.1:' + port;
const request = async (path, options) => {
  const response = await fetch(base + path, options);
  return { status: response.status, headers: response.headers, body: await response.json() };
};
const post = (path, body, token) => request(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: JSON.stringify(body),
});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Server exited: ' + output);
    try { ready = (await request('/api/health')).status === 200; } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'Server did not become ready: ' + output);
  const health = await request('/api/health', { headers: { Origin: 'https://frontend.example' } });
  assert.equal(health.headers.get('access-control-allow-origin'), 'https://frontend.example');
  assert.equal(health.body.checks.database, 'skipped');
  assert.equal((await request('/api/health', { headers: { Origin: 'https://evil.example' } })).status, 403);
  for (const name of ['ping', 'database', 'redis', 'websocket', 'match', 'summary']) {
    assert.equal((await request('/api/test/' + name)).status, 200, name);
  }
  const signup = await post('/api/auth/signup', { email: 'fan@example.test', password: 'smoke-fan-password', name: 'Fan' });
  assert.equal(signup.status, 201);
  const login = await post('/api/auth/login', { email: 'fan@example.test', password: 'smoke-fan-password' });
  assert.equal(login.status, 200);
  assert.equal((await post('/api/matches/demo/predictions', { innings: 2, over: 1, bucket: '6-10' }, login.body.token)).status, 201);
  assert.equal((await post('/api/matches/demo/chat', { text: 'Great match!' }, login.body.token)).status, 201);
  assert.equal((await post('/api/matches/demo/ask', { question: 'What is the score?' })).status, 200);
  assert.equal((await post('/api/matches/demo/simulate', { action: 'step' }, login.body.token)).status, 403);
  const admin = await post('/api/auth/login', { email: 'admin@example.test', password: 'smoke-admin-password' });
  assert.equal(admin.status, 200);
  const socket = new WebSocket(base.replace(/^http/, 'ws') + '/ws?since=0', { origin: 'https://frontend.example' });
  const [replay] = await once(socket, 'message');
  assert.equal(JSON.parse(replay.toString()).type, 'replay');
  const message = once(socket, 'message');
  assert.equal((await post('/api/matches/demo/simulate', { action: 'step' }, admin.body.token)).status, 200);
  const [delivery] = await message;
  const event = JSON.parse(delivery.toString());
  assert.equal(event.type, 'ball');
  assert.equal(event.ball.seq, event.match.lastSeq);
  const restart = await post('/api/matches/demo/simulate', { action: 'restart' }, admin.body.token);
  assert.equal(restart.body.match.lastSeq, event.ball.seq);
  socket.close();
  await once(socket, 'close');
  console.log('Deployment smoke checks passed in isolated in-memory mode.');
} finally {
  child.kill('SIGTERM');
  if (child.exitCode === null) await once(child, 'exit');
}

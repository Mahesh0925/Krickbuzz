import { describe, expect, it } from 'vitest';
import { databaseStartupError, redisStartupError } from '../src/startup-errors.js';

describe('safe startup diagnostics', () => {
  it('identifies missing tables and authentication failures', () => {
    expect(databaseStartupError({ code: 'P2021' }).message).toContain('AppState');
    expect(databaseStartupError({ code: 'P2021' }).code).toBe('P2021');
    expect(databaseStartupError({ code: 'not-a-safe-code' }).code).toBe('PRISMA_UNKNOWN');
    expect(databaseStartupError({ errorCode: 'P1000' }).message).toContain('authentication');
    const connectionError = new Error("Can't reach database server at secret-host");
    connectionError.name = 'PrismaClientInitializationError';
    expect(databaseStartupError(connectionError).message).toContain('unreachable');
    expect(databaseStartupError(connectionError).message).not.toContain('secret-host');
    expect(redisStartupError(new Error('WRONGPASS secret')).message).toContain('authentication');
    expect(redisStartupError({ code: 'ECONNREFUSED' }).message).toContain('unreachable');
  });

  it('never forwards raw provider messages', () => {
    const error = new Error('postgresql://user:secret@host/db');
    expect(databaseStartupError(error).message).not.toContain('secret');
    expect(redisStartupError(error).message).not.toContain('secret');
  });
});

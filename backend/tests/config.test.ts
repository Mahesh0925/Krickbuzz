import { describe, expect, it } from 'vitest';
import { validateDatabaseUrl, validateRedisUrl } from '../src/config.js';

describe('database configuration', () => {
  it('accepts PostgreSQL URIs and rejects malformed values without exposing them', () => {
    expect(() => validateDatabaseUrl('postgresql://user:example@db.example:5432/postgres?sslmode=require')).not.toThrow();
    for (const value of [undefined, 'psql postgresql://user:secret@db.example/postgres', 'https://db.example']) {
      try {
        validateDatabaseUrl(value);
        throw new Error('Expected validation failure');
      } catch (error) {
        expect((error as Error).message).toBe('DATABASE_URL must be a valid PostgreSQL connection URI');
      }
    }
  });
});

describe('Redis configuration', () => {
  it('accepts an optional Redis URI and TLS URI', () => {
    expect(() => validateRedisUrl(undefined)).not.toThrow();
    expect(() => validateRedisUrl('redis://localhost:6379')).not.toThrow();
    expect(() => validateRedisUrl('rediss://default:example@redis.example:6379')).not.toThrow();
  });

  it('rejects commands and malformed URLs without exposing credentials', () => {
    for (const value of ['redis-cli -u rediss://default:secret@redis.example:6379', 'https://redis.example']) {
      let message = '';
      try { validateRedisUrl(value); } catch (error) { message = (error as Error).message; }
      expect(message).toContain('REDIS_URL');
      expect(message).not.toContain('secret');
      expect(message).not.toContain(value);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { validateRedisUrl } from '../src/config.js';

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

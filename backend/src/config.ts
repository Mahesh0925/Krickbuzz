import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

// Workspace commands run from backend. Also support the repository's local .env.
// Tests use their explicitly supplied environment and never load local secrets.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });
}

const production = process.env.NODE_ENV === 'production';

export function validateEnvironment(): void {
  validateRedisUrl(process.env.REDIS_URL);
  if (!production) return;
  const required = ['JWT_SECRET', 'DATABASE_URL', 'FRONTEND_URL'] as const;
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (process.env.JWT_SECRET!.length < 32) throw new Error('JWT_SECRET must be at least 32 characters in production');
  validateDatabaseUrl(process.env.DATABASE_URL);
}

export function validateDatabaseUrl(value: string | undefined): void {
  try {
    const url = new URL(value || '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        !url.pathname.slice(1) || url.hash || /\s/.test(value || '')) throw new Error();
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URI');
  }
}

export function validateRedisUrl(value: string | undefined): void {
  if (!value) return;
  try {
    const url = new URL(value);
    if (/[\s]/.test(value) || !['redis:', 'rediss:'].includes(url.protocol) || !url.hostname) {
      throw new Error();
    }
  } catch {
    // URL errors can contain the original input, including credentials.
    throw new Error('REDIS_URL must be a redis:// or rediss:// connection URI without a command prefix');
  }
}

validateEnvironment();

if (production && process.env.DATABASE_URL) {
  const database = new URL(process.env.DATABASE_URL);
  if (/^db\..+\.supabase\.co$/i.test(database.hostname)) {
    console.warn('Direct Supabase endpoint configured. Render may require the Supabase Session pooler URI for IPv4 access.');
  }
  console.info('Production DATABASE_URL is configured as a PostgreSQL URI.');
}

const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',').map((origin) => origin.trim()).filter(Boolean);
if (production && configuredOrigins.length === 0) {
  throw new Error('FRONTEND_URL must contain at least one frontend origin');
}
function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') ||
    hostname.startsWith('127.') || hostname === '[::1]';
}
const origins = new Set(configuredOrigins.map((origin) => {
  let url: URL;
  try { url = new URL(origin); } catch { throw new Error('FRONTEND_URL must contain valid origins'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash || (production && url.protocol !== 'https:') ||
      (production && isLoopback(url.hostname))) {
    throw new Error('FRONTEND_URL must contain valid frontend origins');
  }
  return url.origin;
}));

export function isAllowedOrigin(origin: string): boolean {
  if (origins.has(origin)) return true;
  if (production) return false;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) &&
      isLoopback(url.hostname) && url.origin === origin;
  } catch { return false; }
}

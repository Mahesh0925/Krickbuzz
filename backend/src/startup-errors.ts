import { createHash } from 'node:crypto';

export class RepositoryStartupError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

function databaseConfiguration(): Record<string, unknown> {
  try {
    const url = new URL(process.env.DATABASE_URL || '');
    const schema = url.searchParams.get('schema') || 'public';
    const sslMode = url.searchParams.get('sslmode');
    const poolMode = url.searchParams.get('pgbouncer');
    const limit = url.searchParams.get('connection_limit');
    // Exclude credentials and query parameters other than the schema from the fingerprint.
    const target = [url.hostname, url.port || '5432', url.pathname, schema].join('|');
    return {
      targetFingerprint: createHash('sha256').update(target).digest('hex').slice(0, 16),
      schema: /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(schema) ? schema : '[REDACTED]',
      sslMode: sslMode && ['disable', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(sslMode) ? sslMode : 'unspecified',
      pgBouncer: poolMode === 'true' || poolMode === 'false' ? poolMode : 'unspecified',
      poolLimit: limit && /^\d{1,6}$/.test(limit) ? Number(limit) : 'unspecified',
    };
  } catch {
    return { configured: Boolean(process.env.DATABASE_URL), validUrl: false };
  }
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const value = error as { code?: unknown; errorCode?: unknown };
  return String(value.code || value.errorCode || '');
}

// Prisma messages and metadata can contain connection details. Scrub them before
// emitting anything, including the stack, which usually repeats the message.
function redactDatabaseDetails(value: unknown): unknown {
  const secrets = new Set<string>();
  for (const key of ['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'ADMIN_PASSWORD', 'GEMINI_API_KEY']) {
    const secret = process.env[key];
    if (secret) {
      secrets.add(secret);
      secrets.add(encodeURIComponent(secret));
    }
  }
  try {
    const url = new URL(process.env.DATABASE_URL || '');
    for (const part of [url.username, url.password]) {
      if (part.length >= 3) secrets.add(part);
      try { const decoded = decodeURIComponent(part); if (decoded.length >= 3) secrets.add(decoded); } catch { /* invalid encoding */ }
    }
  } catch { /* The URL may itself be invalid. */ }
  const scrub = (text: string): string => {
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
      text = text.split(secret).join('[REDACTED]');
    }
    return text
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>]+/gi, '[REDACTED URI]')
      .replace(/\b(password|passwd|pwd|user(?:name)?|token|secret|authorization|api[_-]?key)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[REDACTED]');
  };
  const visit = (item: unknown, depth: number): unknown => {
    if (typeof item === 'string') return scrub(item);
    if (item === null || typeof item === 'boolean' || typeof item === 'number') return item;
    if (depth > 5) return '[TRUNCATED]';
    if (Array.isArray(item)) return item.slice(0, 30).map((entry) => visit(entry, depth + 1));
    if (item && typeof item === 'object') {
      return Object.fromEntries(Object.entries(item).slice(0, 30).map(([key, entry]) => [
        scrub(key), /password|passwd|secret|token|authorization|credential|url|uri|connection|query|args|payload|parameter|api.?key/i.test(key)
          ? '[REDACTED]' : visit(entry, depth + 1),
      ]));
    }
    return undefined;
  };
  return visit(value, 0);
}

export function logDatabaseError(error: unknown, operation: string): void {
  const details = error && typeof error === 'object'
    ? error as { name?: unknown; code?: unknown; errorCode?: unknown; message?: unknown; meta?: unknown; stack?: unknown }
    : { message: typeof error === 'string' ? error : 'Non-error rejection' };
  const code = errorCode(error);
  console.error('Database operation failed', JSON.stringify(redactDatabaseDetails({
    operation,
    name: details.name || 'UnknownError',
    code: /^P\d{4}$/.test(code) ? code : null,
    message: details.message || 'No error message',
    meta: 'meta' in details ? details.meta ?? null : null,
    stack: 'stack' in details ? details.stack ?? null : null,
    configuration: databaseConfiguration(),
  })));
}

export function databaseStartupError(error: unknown): RepositoryStartupError {
  const messages: Record<string, string> = {
    P1000: 'Database authentication failed. Check the database username and password in DATABASE_URL.',
    P1001: 'Database is unreachable. Check the host, port and network access in DATABASE_URL.',
    P1002: 'Database connection timed out. Check connection settings and availability.',
    P1003: 'The configured database does not exist. Check the database name in DATABASE_URL.',
    P1008: 'Database operation timed out. Check connectivity and connection limits.',
    P1010: 'Database access was denied. Check the database user permissions.',
    P1011: 'Database TLS connection failed. Check the connection URI and SSL settings.',
    P1012: 'Database configuration is invalid. Check the PostgreSQL connection URI.',
    P1017: 'The database closed the connection. Check the pooler and network availability.',
    P2010: 'A database query failed. Check schema compatibility and permissions.',
    P2021: 'Database schema is missing a required table. Initialize the Prisma schema, including AppState.',
    P2022: 'Database schema is missing a required column. Review and apply the Prisma schema.',
    P2024: 'The database connection pool timed out. Check connection limits.',
    P2037: 'The database has too many open connections. Check pool limits.',
  };
  let code = errorCode(error);
  // Some Prisma initialization failures omit errorCode.
  if (!code && error instanceof Error && error.name === 'PrismaClientInitializationError') {
    if (/can't reach database server/i.test(error.message)) code = 'P1001';
    else if (/authentication failed/i.test(error.message)) code = 'P1000';
    else if (/timed out/i.test(error.message)) code = 'P1002';
    else if (/certificate|TLS|SSL/i.test(error.message)) code = 'P1011';
  }
  const reportedCode = /^P\d{4}$/.test(code) ? code : 'PRISMA_UNKNOWN';
  return new RepositoryStartupError(messages[code] ||
    'Database initialization failed. Check DATABASE_URL, the AppState table and database permissions.', reportedCode);
}

export function redisStartupError(error: unknown): RepositoryStartupError {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : '';
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT' || code === 'EAI_AGAIN') {
    return new RepositoryStartupError('Redis is unreachable. Check REDIS_URL and provider availability, or remove REDIS_URL if unused.');
  }
  if (/^(WRONGPASS|NOAUTH|ERR invalid password)/i.test(message)) {
    return new RepositoryStartupError('Redis authentication failed. Check the credentials in REDIS_URL.');
  }
  return new RepositoryStartupError('Redis initialization failed. Check REDIS_URL and TLS settings, or remove REDIS_URL if unused.');
}

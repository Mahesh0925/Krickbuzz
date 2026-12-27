export class RepositoryStartupError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const value = error as { code?: unknown; errorCode?: unknown };
  return String(value.code || value.errorCode || '');
}

export function databaseStartupError(error: unknown): RepositoryStartupError {
  const messages: Record<string, string> = {
    P1000: 'Database authentication failed. Check the Supabase database username and password in DATABASE_URL.',
    P1001: 'Database is unreachable. Check the Supabase pooler host, port and network access in DATABASE_URL.',
    P1002: 'Database connection timed out. Check the Supabase pooler settings and availability.',
    P1003: 'The configured database does not exist. Check the database name in DATABASE_URL.',
    P1008: 'Database operation timed out. Check connectivity and connection limits.',
    P1010: 'Database access was denied. Check the database user permissions.',
    P1011: 'Database TLS connection failed. Check the Supabase connection URI and SSL settings.',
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
  const reportedCode = /^P\d{4}$/.test(errorCode(error)) ? errorCode(error) : 'PRISMA_UNKNOWN';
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

import { createClient } from 'redis';
import './config.js';
import { databaseStartupError, logDatabaseError, redisStartupError } from './startup-errors.js';

export type PersistedState = {
  users: unknown[];
  predictions: unknown[];
  chats: unknown[];
  balls: unknown[];
  match: Record<string, unknown>;
  /** Monotonic delivery cursor. Kept outside the current innings' ball list. */
  lastSeq?: number;
};

const prisma = process.env.DATABASE_URL
  ? new (await import('@prisma/client').then(
      (module) => (module as unknown as { PrismaClient: new () => any }).PrismaClient
    ))()
  : undefined;
const redisOptions = process.env.REDIS_URL
  ? { url: process.env.REDIS_URL, socket: { connectTimeout: 2500, reconnectStrategy: false as const } }
  : undefined;
const redisPublisher = redisOptions
  ? createClient(redisOptions)
  : undefined;
const redisSubscriber = redisOptions
  ? createClient(redisOptions)
  : undefined;
redisPublisher?.on('error', () => console.error('Redis publisher connection error'));
redisSubscriber?.on('error', () => console.error('Redis subscriber connection error'));
let writeQueue = Promise.resolve();
let eventHandler: ((event: unknown) => void) | undefined;

export const repositoryMode = prisma ? 'prisma' : 'memory';
export const eventBusMode = redisPublisher ? 'redis-pubsub' : 'process-local';

export type ConnectionCheck = { status: 'connected' | 'unavailable' | 'skipped'; responseTimeMs: number };

async function checkConnection(operation?: () => Promise<unknown>): Promise<ConnectionCheck> {
  if (!operation) return { status: 'skipped', responseTimeMs: 0 };
  const start = Date.now();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      operation(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('timeout')), 1500); }),
    ]);
    return { status: 'connected', responseTimeMs: Date.now() - start };
  } catch {
    return { status: 'unavailable', responseTimeMs: Date.now() - start };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function checkDatabase(): Promise<ConnectionCheck> {
  return checkConnection(prisma ? () => prisma.$queryRaw`SELECT 1` : undefined);
}

export function checkRedis(): Promise<ConnectionCheck> {
  return checkConnection(redisPublisher ? () => redisPublisher.ping() : undefined);
}

export async function initializeRepository(): Promise<PersistedState | undefined> {
  if (redisPublisher && redisSubscriber) {
    try {
      await Promise.all([redisPublisher.connect(), redisSubscriber.connect()]);
      await redisSubscriber.subscribe('krikbuzz:events', (message) => {
        try {
          eventHandler?.(JSON.parse(message));
        } catch {
          console.error('Ignoring malformed Redis event');
        }
      });
    } catch (error) {
      throw redisStartupError(error);
    }
  }
  if (!prisma) return undefined;
  let operation = 'PrismaClient.$connect';
  try {
    await prisma.$connect();
    operation = 'AppState.findUnique';
    const snapshot = await prisma.appState.findUnique({ where: { id: 'demo' } });
    if (process.env.NODE_ENV === 'production') console.info('PostgreSQL connected; AppState is readable.');
    return (snapshot?.payload as PersistedState | undefined) ?? undefined;
  } catch (error) {
    logDatabaseError(error, operation);
    throw databaseStartupError(error);
  }
}

export function persistState(state: PersistedState): Promise<void> {
  if (!prisma) return Promise.resolve();
  // Capture the state when queued so later mutations cannot change this write.
  const snapshot = JSON.parse(JSON.stringify(state)) as PersistedState;
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      try {
        await prisma!.appState.upsert({
          where: { id: 'demo' },
          create: { id: 'demo', payload: snapshot as never },
          update: { payload: snapshot as never },
        });
      } catch (error) {
        logDatabaseError(error, 'AppState.upsert');
        const failure = databaseStartupError(error);
        console.error(`Prisma state snapshot failed [${failure.code}]: ${failure.message}`);
        throw failure;
      }
    });
  return writeQueue;
}

export function subscribeToEvents(handler: (event: unknown) => void): void {
  eventHandler = handler;
}

export async function publishEvent(event: unknown): Promise<boolean> {
  if (redisPublisher?.isOpen) {
    try {
      await redisPublisher.publish('krikbuzz:events', JSON.stringify(event));
      return true;
    } catch {
      console.error('Redis event publish failed');
    }
  }
  return false;
}

export async function closeRepository(): Promise<void> {
  await writeQueue.catch(() => undefined);
  await Promise.allSettled([
    prisma?.$disconnect(),
    redisPublisher?.isOpen ? redisPublisher.quit() : Promise.resolve(),
    redisSubscriber?.isOpen ? redisSubscriber.quit() : Promise.resolve(),
  ]);
}

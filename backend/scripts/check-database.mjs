import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Prisma, PrismaClient } from '@prisma/client';

// Existing environment variables take precedence over the local file.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const url = process.env.DATABASE_URL;
let parsed;
try { parsed = new URL(url); } catch { /* Report a safe configuration error below. */ }
if (!parsed || !['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
  console.error('DATABASE_URL is missing or is not a valid PostgreSQL URI.');
  process.exit(1);
}
const schema = parsed.searchParams.get('schema') || 'public';
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) {
  console.error('DATABASE_URL schema must be a PostgreSQL identifier.');
  process.exit(1);
}
const text = fs.readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const scalars = new Set(['String', 'Int', 'DateTime', 'Json', 'Boolean', 'Float', 'Bytes', 'BigInt', 'Decimal']);
for (const match of text.matchAll(/enum\s+(\w+)\s*\{/g)) scalars.add(match[1]);
const models = [...text.matchAll(/model\s+(\w+)\s*\{([^}]+)\}/g)].map((match) => {
  const [, name, body] = match;
  const table = body.match(/@@map\("([^"]+)"\)/)?.[1] || name;
  const columns = body.split('\n').flatMap((line) => {
    const field = line.trim().match(/^(\w+)\s+(\w+)(\??)(?:\s|$)(.*)/);
    if (!field || !scalars.has(field[2])) return [];
    return [{ name: field[4].match(/@map\("([^"]+)"\)/)?.[1] || field[1],
      type: field[2], nullable: field[3] === '?' }];
  });
  return { name, table, columns };
});
const names = models.map((model) => model.table);
const client = new PrismaClient();
const types = {
  String: ['text', 'varchar', 'bpchar'], Int: ['int4'], DateTime: ['timestamp', 'timestamptz'],
  Json: ['jsonb', 'json'], Boolean: ['bool'], Float: ['float8', 'float4'],
  Bytes: ['bytea'], BigInt: ['int8'], Decimal: ['numeric'],
};
try {
  const tables = await client.$queryRaw`
    SELECT c.oid::text AS oid, c.relname::text AS name, c.relrowsecurity AS rls,
      row_security_active(c.oid) AS rls_active,
      has_table_privilege(current_user, c.oid, 'SELECT') AS can_select,
      has_table_privilege(current_user, c.oid, 'INSERT') AS can_insert,
      has_table_privilege(current_user, c.oid, 'UPDATE') AS can_update,
      has_table_privilege(current_user, c.oid, 'DELETE') AS can_delete,
      CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
        THEN has_table_privilege('anon', c.oid, 'SELECT') ELSE false END AS anon_select,
      CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
        THEN has_table_privilege('authenticated', c.oid, 'SELECT') ELSE false END AS authenticated_select
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p') AND c.relname IN (${Prisma.join(names)})`;
  const columns = await client.$queryRaw`
    SELECT c.relname::text AS table_name, a.attname::text AS name, t.typname::text AS type, NOT a.attnotnull AS nullable
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = ${schema} AND c.relname IN (${Prisma.join(names)})
      AND a.attnum > 0 AND NOT a.attisdropped`;
  const [namespace] = await client.$queryRaw`
    SELECT has_schema_privilege(current_user, oid, 'USAGE') AS usage,
      has_schema_privilege(current_user, oid, 'CREATE') AS can_create
    FROM pg_catalog.pg_namespace WHERE nspname = ${schema}`;
  console.log(JSON.stringify({ database: 'connected', schema, schemaPermissions: namespace || 'missing' }));
  let blocking = !namespace?.usage;
  for (const model of models) {
    const table = tables.find((item) => item.name === model.table);
    if (!table) {
      console.log(JSON.stringify({ model: model.name, table: model.table, status: 'missing' }));
      if (model.name === 'AppState') blocking = true;
      continue;
    }
    const problems = [];
    for (const field of model.columns) {
      const column = columns.find((item) => item.table_name === model.table && item.name === field.name);
      if (!column) problems.push(field.name + ' missing');
      else if (!(types[field.type] || [field.type]).includes(column.type)) problems.push(field.name + ' type mismatch');
      else if (field.nullable !== column.nullable) problems.push(field.name + ' nullability mismatch');
    }
    const permissions = { select: table.can_select, insert: table.can_insert, update: table.can_update, delete: table.can_delete };
    console.log(JSON.stringify({ model: model.name, table: model.table, status: problems.length ? 'mismatch' : 'present',
      problems, permissions, rlsEnabled: table.rls, rlsActiveForConnection: table.rls_active,
      publicRoleSelect: { anon: table.anon_select, authenticated: table.authenticated_select } }));
    if (model.name === 'AppState' && !table.rls && (table.anon_select || table.authenticated_select)) {
      console.warn('AppState has SELECT grants for API roles with RLS disabled. Review Supabase API exposure and access policies.');
    }
    if (model.name === 'AppState' && (problems.length || !permissions.select || !permissions.insert || !permissions.update || table.rls_active)) {
      blocking = true;
    }
  }
  if (blocking) process.exitCode = 1;
} catch (error) {
  const code = error && typeof error === 'object' && (error.code || error.errorCode);
  console.error('Database inspection failed. Prisma code:', typeof code === 'string' && /^P\d{4}$/.test(code) ? code : 'UNKNOWN');
  const message = error instanceof Error ? error.message : '';
  const categories = [
    [/can't reach database server|connection refused|ENOTFOUND/i, 'network or DNS'],
    [/authentication failed|password authentication failed/i, 'authentication'],
    [/timed out|timeout/i, 'timeout'],
    [/certificate|SSL|TLS/i, 'TLS'],
    [/permission denied|access denied/i, 'permissions'],
    [/does not exist|not exist/i, 'missing object'],
    [/syntax error|query validation|invalid.*invocation/i, 'query or configuration'],
  ].filter(([pattern]) => pattern.test(message)).map(([, label]) => label);
  console.error('Safe diagnostic categories:', categories.join(', ') || 'unclassified');
  console.error('Check DATABASE_URL, connectivity, TLS and database permissions. No connection URI was logged.');
  process.exitCode = 1;
} finally {
  await client.$disconnect();
}

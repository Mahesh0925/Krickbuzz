import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../../', import.meta.url));
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL in the environment or the repository root .env first.');
  process.exit(1);
}
const commands = {
  diff: ['migrate', 'diff', '--from-schema-datasource', 'backend/prisma/schema.prisma',
    '--to-schema-datamodel', 'backend/prisma/schema.prisma', '--script'],
  push: ['db', 'push', '--schema', 'backend/prisma/schema.prisma', '--skip-generate'],
};
const args = commands[process.argv[2]];
if (!args) {
  console.error('Choose diff or push.');
  process.exit(1);
}
const require = createRequire(import.meta.url);
const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), ...args], {
  cwd: root, env: process.env, stdio: 'inherit',
});
process.exit(result.status ?? 1);

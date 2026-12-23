import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

export interface TestServer {
  /** A pool whose tables live in `schema`. Without `user` it belongs to the superuser. */
  createPool(schema: string, user?: string): pg.Pool;
  migrate(schema: string, files: readonly string[]): Promise<void>;
  createUser(name: string): Promise<void>;
  stop(): Promise<void>;
}

async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('no free port');
  return address.port;
}

/** Starts a real PostgreSQL server in a temporary folder. */
export async function startTestServer(): Promise<TestServer> {
  const folder = await mkdtemp(path.join(tmpdir(), 'propylon-pg-'));
  const password = randomBytes(16).toString('hex');
  const port = await findFreePort();
  const log: string[] = [];
  const server = new EmbeddedPostgres({
    databaseDir: path.join(folder, 'data'),
    port,
    password,
    persistent: true,
    initdbFlags: [
      '--encoding=UTF8',
      '--locale-provider=builtin',
      '--builtin-locale=C.UTF-8',
      '--locale=C',
      '--no-sync',
    ],
    postgresFlags: ['-c', 'fsync=off', '-c', 'listen_addresses=127.0.0.1', '-c', 'deadlock_timeout=100ms'],
    onLog: (message) => log.push(String(message)),
    onError: (error) => log.push(String(error)),
  });
  try {
    await server.initialise();
    await server.start();
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw new Error(`PostgreSQL did not start:\n${log.join('')}`, { cause: error });
  }

  const pools: pg.Pool[] = [];
  const disconnections: Promise<void>[] = [];
  const createPool = (schema: string, user = 'postgres'): pg.Pool => {
    const options = `-c search_path=${schema}`;
    const pool = new pg.Pool({ host: '127.0.0.1', port, user, password, database: 'postgres', options });
    pool.on('connect', (client) => {
      disconnections.push(new Promise((resolve) => client.once('end', resolve)));
    });
    pools.push(pool);
    return pool;
  };
  const admin = createPool('public');
  return {
    createPool,
    migrate: async (schema, files) => {
      await admin.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      const pool = createPool(schema);
      for (const file of files) {
        await pool.query(await readFile(new URL(import.meta.resolve(`propylon/migrations/${file}`)), 'utf8'));
      }
    },
    createUser: async (name) => {
      await admin.query(`CREATE ROLE ${name} LOGIN PASSWORD '${password}'`);
    },
    stop: async () => {
      await Promise.all(pools.map((pool) => pool.end()));
      // `pool.end()` resolves before its sockets close. Stopping the server then sends
      // clients an error that nothing handles.
      await Promise.all(disconnections);
      await server.stop();
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

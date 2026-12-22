import { execFile } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { MongoClient, type MongoClientOptions } from 'mongodb';

export const MONGODB_IMAGE = 'mongo:8.0';

const START_TIMEOUT_MS = 60_000;

export interface TestServer {
  connect(options?: MongoClientOptions): Promise<MongoClient>;
  stop(): Promise<void>;
}

async function docker(timeout: number, ...args: readonly string[]): Promise<string> {
  const { stdout } = await promisify(execFile)('docker', [...args], { timeout });
  return stdout.trim();
}

/** Why the tests cannot run here, or `false`. */
export async function whyNoDocker(): Promise<string | false> {
  try {
    await docker(15_000, 'version', '--format', '{{.Server.Version}}');
    return false;
  } catch {
    return 'Docker is not running, so there is no MongoDB to test against';
  }
}

/** Starts a real MongoDB server in a container that Docker removes at the end. */
export async function startTestServer({ replicaSet = true } = {}): Promise<TestServer> {
  const id = await docker(
    600_000,
    ...['run', '--detach', '--rm', '--publish', '127.0.0.1::27017', '--tmpfs', '/data/db', MONGODB_IMAGE],
    ...['--bind_ip_all', '--setParameter', 'enableTestCommands=1', ...(replicaSet ? ['--replSet', 'rs0'] : [])],
  );
  const clients: MongoClient[] = [];
  const stop = async (): Promise<void> => {
    await Promise.all(clients.map((client) => client.close()));
    await docker(30_000, 'rm', '--force', id);
  };
  try {
    const [address] = (await docker(10_000, 'port', id, '27017/tcp')).split('\n');
    const url = `mongodb://${address}/?directConnection=true`;
    const connect = async (options: MongoClientOptions = {}): Promise<MongoClient> => {
      const client = new MongoClient(url, { serverSelectionTimeoutMS: 5_000, ...options });
      clients.push(client);
      return client.connect();
    };
    await waitUntilReady(connect, replicaSet);
    return { connect, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function waitUntilReady(connect: () => Promise<MongoClient>, replicaSet: boolean): Promise<void> {
  const end = performance.now() + START_TIMEOUT_MS;
  let isStarted = false;
  for (;;) {
    try {
      const admin = (await connect()).db('admin');
      if (replicaSet && !isStarted) {
        await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] } });
        isStarted = true;
      }
      if ((await admin.command({ hello: 1 }))['isWritablePrimary'] === true) return;
    } catch (error) {
      if (performance.now() > end) throw error;
    }
    if (performance.now() > end) throw new Error('MongoDB did not become ready');
    await wait(200);
  }
}

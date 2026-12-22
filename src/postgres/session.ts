/** The part of a `pg` client that the adapter uses. */
export interface PostgresClient {
  query(config: {
    text: string;
    values?: unknown[];
    query_timeout?: number;
  }): Promise<{ readonly rows: readonly unknown[]; readonly rowCount: number | null }>;
  on(event: 'error', listener: (error: Error) => void): unknown;
  removeListener(event: 'error', listener: (error: Error) => void): unknown;
  /** `true` closes the connection instead of keeping it. */
  release(destroy?: boolean): void;
}

/** A `pg` pool, or anything with the same `connect`. */
export interface PostgresPool {
  connect(): Promise<PostgresClient>;
}

export type ScopeColumn = 'scope_id' | 'tenant_id';

export interface SessionOptions {
  readonly timeoutMs: number;
  readonly scopeColumn: ScopeColumn;
  readonly scopeId: string;
  readonly readOnly?: boolean;
}

/** The row that holds the platform scope. It cannot be a tenant ID. */
export const PLATFORM_ID = '@platform';

// Serialization failure, deadlock, lock not available, unique and foreign key violation: another change came first, or
// the record is a duplicate or points to nothing.
const CONFLICT_STATES: ReadonlySet<string> = new Set(['40001', '40P01', '55P03', '23505', '23503']);
const CLIENT_GRACE_MS = 1_000;

function sqlState(error: unknown): string | null {
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : null;
}

export function isConflict(error: unknown): boolean {
  return CONFLICT_STATES.has(sqlState(error) ?? '');
}

function ignoreConnectionError(): void {
  // Without a listener, a connection that breaks between two statements stops the process. The next statement fails.
}

/** One transaction on one connection. Every statement runs for one scope, which row security checks as well. */
export class Session {
  readonly #client: PostgresClient;
  readonly #options: SessionOptions;
  readonly #touched = new Set<string>();
  #scopeId: string;
  #isOpen = true;
  #failure: unknown = null;

  private constructor(client: PostgresClient, options: SessionOptions) {
    this.#client = client;
    this.#options = options;
    this.#scopeId = options.scopeId;
  }

  /**
   * Runs `work` and then `finish` in a transaction that sees one consistent state. An error of the database reaches the
   * caller, also when `work` hides it.
   */
  static async run<T>(
    pool: PostgresPool,
    options: SessionOptions,
    work: (session: Session) => Promise<T>,
    finish: (session: Session) => Promise<void> = async () => {},
  ): Promise<T> {
    const client = await pool.connect();
    client.on('error', ignoreConnectionError);
    const session = new Session(client, options);
    let isReusable = false;
    try {
      await session.#begin();
      const data = await work(session);
      if (session.#failure !== null) throw session.#failure;
      await finish(session);
      session.#isOpen = false;
      await session.#send(session.#touched.size > 0 ? 'COMMIT' : 'ROLLBACK');
      isReusable = true;
      return data;
    } catch (error) {
      session.#isOpen = false;
      isReusable = await session.#rollBack();
      throw isConflict(session.#failure) ? session.#failure : error;
    } finally {
      client.removeListener('error', ignoreConnectionError);
      client.release(!isReusable);
    }
  }

  /** The scopes with writes. */
  get touched(): ReadonlySet<string> {
    return this.#touched;
  }

  /** Reads one JSON document, so that type parsers of the pool cannot change dates or numbers. */
  async readJson<T>(scopeId: string, text: string, values: readonly unknown[]): Promise<T> {
    const { rows } = await this.#query(scopeId, text, values);
    const row = rows[0] as { readonly json: string } | undefined;
    if (row === undefined) throw new Error('propylon: the database returned no row');
    return JSON.parse(row.json) as T;
  }

  /** Changes data of a scope, and returns the number of rows. */
  async write(scopeId: string, text: string, values: readonly unknown[]): Promise<number> {
    if (!this.#touched.has(scopeId)) {
      const scopes = `propylon_scopes WHERE ${this.#options.scopeColumn} = $1`;
      if (!(await this.readJson<boolean>(scopeId, `SELECT exists(SELECT FROM ${scopes})::text AS json`, [scopeId]))) {
        throw new Error('propylon: the scope does not exist. Run the setup first');
      }
      this.#touched.add(scopeId);
    }
    return this.execute(scopeId, text, values);
  }

  /** As `write`, but does not mark the scope as changed. */
  async execute(scopeId: string, text: string, values: readonly unknown[]): Promise<number> {
    return (await this.#query(scopeId, text, values)).rowCount ?? 0;
  }

  async #query(scopeId: string, text: string, values: readonly unknown[]) {
    if (!this.#isOpen) throw new Error('propylon: this change has ended. Await every call inside it');
    if (scopeId !== this.#scopeId) {
      await this.#send(`SELECT set_config('app.tenant_id', $1, true)`, [scopeId]);
      this.#scopeId = scopeId;
    }
    return this.#send(text, values);
  }

  async #begin(): Promise<void> {
    const { timeoutMs, scopeId, readOnly } = this.#options;
    await this.#send(`BEGIN ISOLATION LEVEL REPEATABLE READ${readOnly === true ? ' READ ONLY' : ''}`);
    const settings = `SELECT set_config('statement_timeout', $1, true), set_config('app.tenant_id', $2, true)`;
    await this.#send(settings, [`${timeoutMs}ms`, scopeId]);
  }

  async #send(text: string, values: readonly unknown[] = []) {
    try {
      // The server stops a slow statement first. The client limit is for a server that does not answer.
      const query_timeout = this.#options.timeoutMs + CLIENT_GRACE_MS;
      return await this.#client.query({ text, values: [...values], query_timeout });
    } catch (error) {
      this.#failure ??= error;
      throw error;
    }
  }

  /** Returns whether the connection can go back to the pool. Closing it ends the transaction as well. */
  async #rollBack(): Promise<boolean> {
    const isConnectionBroken = this.#failure !== null && sqlState(this.#failure) === null;
    if (isConnectionBroken) return false;
    try {
      await this.#send('ROLLBACK');
      return true;
    } catch {
      // The caller gets the first error. Closing the connection rolls back too.
      return false;
    }
  }
}

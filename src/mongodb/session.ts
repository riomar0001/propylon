import type { ClientSession, Db, MongoClient } from 'mongodb';
import { collection } from './collections.js';
import { where } from './records.js';

export interface OperationOptions {
  readonly maxTimeMS: number;
  readonly session?: ClientSession;
  readonly readConcern?: { readonly level: 'snapshot' };
}

/** Runs one operation against the database, with the options that it needs here. */
export type Send = <T>(operation: (db: Db, options: OperationOptions) => Promise<T>) => Promise<T>;

/** The document that holds the platform scope. It cannot be a tenant ID. */
export const PLATFORM_ID = '@platform';

// Lock timeout, write conflict and duplicate key: another change came first, or the record exists already.
const CONFLICT_CODES: ReadonlySet<unknown> = new Set([24, 112, 11000]);
const MAX_TIME_EXPIRED = 50;
const COMMIT_WAIT_MS = 100;

/** The store refuses a write that the database itself would accept, such as a reference to nothing. */
export class RefusedWrite extends Error {
  override readonly name = 'RefusedWrite';
}

export function isConflict(error: unknown): boolean {
  if (error instanceof RefusedWrite) return true;
  return typeof error === 'object' && error !== null && 'code' in error && CONFLICT_CODES.has(error.code);
}

function isCommitUnknown(error: unknown): boolean {
  if (!(error instanceof Error) || !('hasErrorLabel' in error) || typeof error.hasErrorLabel !== 'function')
    return false;
  const isTimeout = 'code' in error && error.code === MAX_TIME_EXPIRED;
  return !isTimeout && error.hasErrorLabel('UnknownTransactionCommitResult') === true;
}

/**
 * Sends the commit again when its answer is lost, which is safe: MongoDB commits a transaction once. Without this, the
 * change may be saved but reported as failed, or stay open on the server and block its scope for a minute.
 */
async function commit(transaction: ClientSession, timeoutMs: number): Promise<void> {
  const end = performance.now() + timeoutMs;
  for (;;) {
    try {
      return await transaction.commitTransaction();
    } catch (error) {
      if (!isCommitUnknown(error) || performance.now() + COMMIT_WAIT_MS > end) throw error;
      await new Promise((resolve) => setTimeout(resolve, COMMIT_WAIT_MS));
    }
  }
}

/** One transaction. Everything in it sees one consistent state. */
export class Session {
  readonly #db: Db;
  readonly #options: OperationOptions;
  readonly #touched = new Set<string>();
  #isOpen = true;
  #failure: unknown = null;

  private constructor(db: Db, options: OperationOptions) {
    this.#db = db;
    this.#options = options;
  }

  /** Runs `work` and then `finish`. An error of the database reaches the caller, also when `work` hides it. */
  static async run<T>(
    client: MongoClient,
    db: Db,
    maxTimeMS: number,
    work: (session: Session) => Promise<T>,
    finish: (session: Session) => Promise<void>,
  ): Promise<T> {
    const transaction = client.startSession();
    const session = new Session(db, { maxTimeMS, session: transaction });
    try {
      transaction.startTransaction({
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
        maxCommitTimeMS: maxTimeMS,
      });
      const data = await work(session);
      if (session.#failure !== null) throw session.#failure;
      await finish(session);
      session.#isOpen = false;
      if (session.#touched.size > 0) await commit(transaction, maxTimeMS);
      return data;
    } catch (error) {
      session.#isOpen = false;
      throw isConflict(session.#failure) ? session.#failure : error;
    } finally {
      // Also ends a transaction that is still open, without saving it.
      await transaction.endSession();
    }
  }

  /** The scopes with writes. */
  get touched(): ReadonlySet<string> {
    return this.#touched;
  }

  readonly send: Send = async (operation) => {
    if (!this.#isOpen) throw new Error('propylon: this change has ended. Await every call inside it');
    try {
      return await operation(this.#db, this.#options);
    } catch (error) {
      this.#failure ??= error;
      throw error;
    }
  };

  /** Call before the first write to a scope. */
  async touch(scopeId: string): Promise<void> {
    if (this.#touched.has(scopeId)) return;
    const scope = await this.send((db, options) => collection(db, 'scopes').findOne(where({ _id: scopeId }), options));
    if (scope === null) throw new Error('propylon: the scope does not exist. Run the setup first');
    this.#touched.add(scopeId);
  }

  /** Refuses the whole change, also when `work` hides the error. */
  refuse(reason: string): never {
    const error = new RefusedWrite(`propylon: ${reason}`);
    this.#failure ??= error;
    throw error;
  }
}

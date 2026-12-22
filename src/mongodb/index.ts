import type { Db, MongoClient } from 'mongodb';
import {
  assertScope,
  PLATFORM_SCOPE,
  type AtomicResult,
  type AuditFilter,
  type DecisionSnapshot,
  type InvitationRecord,
  type MultiTenantStorageAdapter,
  type Revisions,
  type Scope,
  type ScopeTx,
  type StorageAdapter,
  type StoredAuditEntry,
  type SupportSessionRecord,
  type Tenancy,
  type TenantRecord,
} from '../storage.js';
import { collection, createIndexes } from './collections.js';
import { decode, where, type Row } from './records.js';
import { isConflict, PLATFORM_ID, Session, type Send } from './session.js';
import { MongoTx, readSnapshot, scopeIdOf } from './tx.js';

export interface MongoAdapterOptions {
  /**
   * A `MongoClient` of the `mongodb` package. Its server must be a replica set. Give the client a
   * `connectTimeoutMS`, a `serverSelectionTimeoutMS` and a `socketTimeoutMS`: the operation timeout does not cover a server
   * without an answer.
   */
  readonly client: MongoClient;
  /** Default: the database that the connection string names. */
  readonly databaseName?: string;
  /** The longest time for one operation (LIB-35). Default: 5 seconds. */
  readonly operationTimeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 600_000;

/**
 * A tenant change writes one of these documents and a platform change writes all of them, so MongoDB refuses one of the
 * two when they overlap. With one single document, all tenants would also disturb each other.
 */
const PLATFORM_LOCKS = 64;

function lockOf(tenantId: string): number {
  let hash = 0;
  for (const character of tenantId) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
  return hash % PLATFORM_LOCKS;
}

const LOCK_IDS: readonly number[] = Array.from({ length: PLATFORM_LOCKS }, (_, index) => index);

class MongoStore implements Omit<MultiTenantStorageAdapter, 'tenancy'> {
  readonly tenancy: Tenancy;
  readonly #client: MongoClient;
  readonly #db: Db;
  readonly #timeoutMs: number;

  constructor(client: MongoClient, databaseName: string | undefined, tenancy: Tenancy, timeoutMs: number) {
    this.tenancy = tenancy;
    this.#client = client;
    // The client may read or convert values in another way for the rest of the app.
    this.#db = client.db(databaseName, {
      readPreference: 'primary',
      promoteValues: true,
      promoteLongs: true,
      useBigInt64: false,
      raw: false,
    });
    this.#timeoutMs = timeoutMs;
  }

  async loadDecisionSnapshot(scope: Scope, userId: string): Promise<DecisionSnapshot> {
    assertScope(scope, this.tenancy);
    return readSnapshot(this.#read, scope, userId);
  }

  async getRevisions(scope: Scope): Promise<Revisions> {
    assertScope(scope, this.tenancy);
    const ids: unknown[] = [scopeIdOf(scope), PLATFORM_ID];
    const rows = await this.#read((db, options) =>
      collection(db, 'scopes')
        .find({ _id: { $in: ids } } as Row, options)
        .toArray(),
    );
    const revisionOf = (id: string): number => Number(rows.find((row) => String(row._id) === id)?.['revision'] ?? 0);
    return {
      scopeRevision: revisionOf(scopeIdOf(scope)),
      platformRevision: this.tenancy === 'multi' ? revisionOf(PLATFORM_ID) : null,
    };
  }

  async readAuditLog(scope: Scope, filter: AuditFilter): Promise<readonly StoredAuditEntry[]> {
    assertScope(scope, this.tenancy);
    const { actorId, operation, targetId, beforeSequence, limit } = filter;
    // For MongoDB, a limit of zero means no limit.
    if (!Number.isInteger(limit) || limit < 1) return [];
    const wanted = {
      ...where({ scopeId: scopeIdOf(scope), actorId, operation, 'target.id': targetId }),
      ...(beforeSequence === undefined ? {} : { sequence: { $lt: beforeSequence } }),
    };
    const rows = await this.#read((db, options) =>
      collection(db, 'audit_log')
        .find(wanted, { ...options, sort: { sequence: -1 }, limit })
        .toArray(),
    );
    return rows.map(decode<StoredAuditEntry>);
  }

  async runAtomicScopeChange<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    return this.#change(scope, (session) => work(new MongoTx(session, scope)));
  }

  async seedScope<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    assertScope(scope, this.tenancy);
    if (scope.kind === 'tenant') throw new TypeError('propylon: create a tenant with createTenantAtomically');
    // Nothing can be written before the setup, so no record exists that these rules did not check.
    await createIndexes(this.#db, this.tenancy, this.#timeoutMs);
    return this.#change(scope, async (session) => {
      const mine = where({ _id: scopeIdOf(scope) });
      const existing = await session.send((db, options) => collection(db, 'scopes').findOne(mine, options));
      if (existing === null) {
        await this.#insertScope(session, scopeIdOf(scope), scope.kind === 'platform' ? 'Platform' : null);
        if (scope.kind === 'platform') await this.#insertLocks(session);
      }
      return work(new MongoTx(session, scope));
    });
  }

  async createTenantAtomically<T>(
    tenant: TenantRecord,
    work: (platformTx: ScopeTx, tenantTx: ScopeTx) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    const scope: Scope = { kind: 'tenant', tenantId: tenant.id };
    return this.#change(scope, async (session) => {
      await this.#insertScope(session, tenant.id, tenant.name, tenant.status);
      return work(new MongoTx(session, PLATFORM_SCOPE), new MongoTx(session, scope));
    });
  }

  async createSupportSession(
    tenantId: string,
    prepare: (platformTx: ScopeTx, tenantTx: ScopeTx | null) => Promise<SupportSessionRecord>,
  ): Promise<AtomicResult<SupportSessionRecord>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    return this.#change(scope, async (session) => {
      const platformTx = new MongoTx(session, PLATFORM_SCOPE);
      const supportSession = await prepare(platformTx, await platformTx.forTenant(tenantId));
      await new MongoTx(session, scope).insertSupportSession(supportSession);
      return supportSession;
    });
  }

  async createInvitation(
    tenantId: string,
    prepare: (tx: ScopeTx) => Promise<InvitationRecord>,
  ): Promise<AtomicResult<InvitationRecord>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    return this.#change(scope, async (session) => {
      const tx = new MongoTx(session, scope);
      const invitation = await prepare(tx);
      await tx.insertInvitation(invitation);
      return invitation;
    });
  }

  async consumeInvitation<T>(
    tenantId: string,
    secretHash: string,
    accept: (tx: ScopeTx, invitation: InvitationRecord | null) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    return this.#change(scope, async (session) => {
      const tx = new MongoTx(session, scope);
      const invitation = await tx.findPendingInvitation(secretHash);
      const result = await accept(tx, invitation);
      if (invitation !== null) await tx.setInvitationStatus(invitation.id, 'accepted');
      return result;
    });
  }

  /** One query outside a transaction. `snapshot` shows only data that a majority of the servers has. */
  readonly #read: Send = (operation) =>
    operation(this.#db, { maxTimeMS: this.#timeoutMs, readConcern: { level: 'snapshot' } });

  async #insertScope(session: Session, id: string, name: string | null, status = 'active'): Promise<void> {
    const row: Row = { _id: id, name, status, ownerId: null, pendingOwnerId: null, revision: 0 };
    await session.send((db, options) => collection(db, 'scopes').insertOne(row, options));
  }

  async #insertLocks(session: Session): Promise<void> {
    const rows: Row[] = LOCK_IDS.map((id) => ({ _id: id, changes: 0 }));
    await session.send((db, options) => collection(db, 'platform_locks').insertMany(rows, options));
  }

  async #change<T>(scope: Scope, work: (session: Session) => Promise<T>): Promise<AtomicResult<T>> {
    assertScope(scope, this.tenancy);
    try {
      const data = await Session.run(this.#client, this.#db, this.#timeoutMs, work, (session) =>
        this.#raiseRevisions(session),
      );
      return { ok: true, data };
    } catch (error) {
      if (isConflict(error)) return { ok: false, code: 'CONFLICT' };
      throw error;
    }
  }

  /**
   * The check of STO-2. In a transaction, MongoDB refuses to update a document that another transaction changed after
   * this one began. So a change commits only if no revision that it depends on has moved.
   */
  async #raiseRevisions(session: Session): Promise<void> {
    const touched = [...session.touched];
    if (touched.length === 0) return;
    if (this.tenancy === 'multi') {
      const locks = touched.includes(PLATFORM_ID) ? LOCK_IDS : [...new Set(touched.map(lockOf))];
      await this.#raise(session, 'platform_locks', 'changes', locks);
    }
    await this.#raise(session, 'scopes', 'revision', touched);
  }

  async #raise(
    session: Session,
    name: 'platform_locks' | 'scopes',
    field: string,
    ids: readonly (string | number)[],
  ): Promise<void> {
    const filter: Row = { _id: { $in: ids } };
    const { matchedCount } = await session.send((db, options) =>
      collection(db, name).updateMany(filter, { $inc: { [field]: 1 } }, options),
    );
    if (matchedCount !== ids.length) throw new Error('propylon: a scope document is missing. Run the setup first');
  }
}

function assertClient(client: unknown): asserts client is MongoClient {
  const isClient =
    typeof client === 'object' &&
    client !== null &&
    'startSession' in client &&
    typeof client.startSession === 'function' &&
    'db' in client &&
    typeof client.db === 'function';
  if (!isClient) throw new TypeError('propylon: createMongoAdapter needs a MongoClient');
}

/** A store in MongoDB. The setup (`seed`) creates the collections and indexes. */
export function createMongoAdapter(
  options: MongoAdapterOptions & { readonly tenancy?: 'single' },
): StorageAdapter & { readonly tenancy: 'single' };
export function createMongoAdapter(
  options: MongoAdapterOptions & { readonly tenancy: 'multi' },
): MultiTenantStorageAdapter;
export function createMongoAdapter(options: MongoAdapterOptions & { readonly tenancy?: Tenancy }): StorageAdapter {
  const { client, databaseName, tenancy = 'single', operationTimeoutMs = DEFAULT_TIMEOUT_MS } = options;
  assertClient(client);
  if (tenancy !== 'single' && tenancy !== 'multi') throw new TypeError('propylon: tenancy must be "single" or "multi"');
  if (!Number.isInteger(operationTimeoutMs) || operationTimeoutMs < 1 || operationTimeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError(`propylon: operationTimeoutMs must be a whole number from 1 to ${MAX_TIMEOUT_MS}`);
  }
  return new MongoStore(client, databaseName, tenancy, operationTimeoutMs) as unknown as StorageAdapter;
}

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
import { auditEntry, listOf } from './records.js';
import {
  isConflict,
  PLATFORM_ID,
  Session,
  type PostgresPool,
  type ScopeColumn,
  type SessionOptions,
} from './session.js';
import { PostgresTx, readSnapshot, scopeColumnOf, scopeIdOf } from './tx.js';

export type { PostgresClient, PostgresPool } from './session.js';

export interface PostgresAdapterOptions {
  /** A `pg` pool. Give it a `connectionTimeoutMillis`: the statement timeout does not cover waiting for a connection. */
  readonly pool: PostgresPool;
  /** The longest time for one statement (LIB-35). Default: 5 seconds. */
  readonly statementTimeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 600_000;

class PostgresStore implements Omit<MultiTenantStorageAdapter, 'tenancy'> {
  readonly tenancy: Tenancy;
  readonly #pool: PostgresPool;
  readonly #timeoutMs: number;
  readonly #s: ScopeColumn;

  constructor(pool: PostgresPool, tenancy: Tenancy, timeoutMs: number) {
    this.tenancy = tenancy;
    this.#pool = pool;
    this.#timeoutMs = timeoutMs;
    this.#s = scopeColumnOf(tenancy);
  }

  async loadDecisionSnapshot(scope: Scope, userId: string): Promise<DecisionSnapshot> {
    return this.#readOnly(scope, (session) => readSnapshot(session, scope, userId));
  }

  async getRevisions(scope: Scope): Promise<Revisions> {
    const revision = (id: string) =>
      `coalesce((SELECT access_revision FROM propylon_scopes WHERE ${this.#s} = ${id}), 0)`;
    const platform = this.tenancy === 'multi' ? revision(`'${PLATFORM_ID}'`) : 'null';
    const json = `json_build_object('scopeRevision', ${revision('$1')}, 'platformRevision', ${platform})`;
    return this.#readOnly(scope, (session) =>
      session.readJson(scopeIdOf(scope), `SELECT ${json}::text AS json`, [scopeIdOf(scope)]),
    );
  }

  async readAuditLog(scope: Scope, filter: AuditFilter): Promise<readonly StoredAuditEntry[]> {
    const page = `(SELECT * FROM propylon_audit_log WHERE ${this.#s} = $1
      AND ($2::text IS NULL OR actor_id = $2) AND ($3::text IS NULL OR operation = $3)
      AND ($4::text IS NULL OR target_id = $4) AND ($5::bigint IS NULL OR sequence < $5)
      ORDER BY sequence DESC LIMIT $6) AS page`;
    const text = listOf(auditEntry(scope.kind === 'tenant' ? 'tenant_id' : 'null'), page, 'sequence DESC');
    const { actorId = null, operation = null, targetId = null, beforeSequence = null, limit } = filter;
    return this.#readOnly(scope, (session) =>
      session.readJson(scopeIdOf(scope), text, [scopeIdOf(scope), actorId, operation, targetId, beforeSequence, limit]),
    );
  }

  async runAtomicScopeChange<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    return this.#change(scope, (session) => work(new PostgresTx(session, scope)));
  }

  async seedScope<T>(scope: Scope, work: (tx: ScopeTx) => Promise<T>): Promise<AtomicResult<T>> {
    assertScope(scope, this.tenancy);
    if (scope.kind === 'tenant') throw new TypeError('propylon: create a tenant with createTenantAtomically');
    const insert =
      scope.kind === 'app'
        ? 'INSERT INTO propylon_scopes (scope_id) VALUES ($1) ON CONFLICT DO NOTHING'
        : `INSERT INTO propylon_scopes (tenant_id, name, status) VALUES ($1, 'Platform', 'active') ON CONFLICT DO NOTHING`;
    return this.#change(scope, async (session) => {
      await session.execute(scopeIdOf(scope), insert, [scopeIdOf(scope)]);
      return work(new PostgresTx(session, scope));
    });
  }

  async createTenantAtomically<T>(
    tenant: TenantRecord,
    work: (platformTx: ScopeTx, tenantTx: ScopeTx) => Promise<T>,
  ): Promise<AtomicResult<T>> {
    const scope: Scope = { kind: 'tenant', tenantId: tenant.id };
    const insert = 'INSERT INTO propylon_scopes (tenant_id, name, status) VALUES ($1, $2, $3)';
    return this.#change(scope, async (session) => {
      await session.execute(tenant.id, insert, [tenant.id, tenant.name, tenant.status]);
      return work(new PostgresTx(session, PLATFORM_SCOPE), new PostgresTx(session, scope));
    });
  }

  async createSupportSession(
    tenantId: string,
    prepare: (platformTx: ScopeTx, tenantTx: ScopeTx | null) => Promise<SupportSessionRecord>,
  ): Promise<AtomicResult<SupportSessionRecord>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    return this.#change(scope, async (session) => {
      const platformTx = new PostgresTx(session, PLATFORM_SCOPE);
      const supportSession = await prepare(platformTx, await platformTx.forTenant(tenantId));
      await new PostgresTx(session, scope).insertSupportSession(supportSession);
      return supportSession;
    });
  }

  async createInvitation(
    tenantId: string,
    prepare: (tx: ScopeTx) => Promise<InvitationRecord>,
  ): Promise<AtomicResult<InvitationRecord>> {
    const scope: Scope = { kind: 'tenant', tenantId };
    return this.#change(scope, async (session) => {
      const tx = new PostgresTx(session, scope);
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
      const tx = new PostgresTx(session, scope);
      const invitation = await tx.findPendingInvitation(secretHash);
      const result = await accept(tx, invitation);
      if (invitation !== null) await tx.setInvitationStatus(invitation.id, 'accepted');
      return result;
    });
  }

  #options(scope: Scope): SessionOptions {
    assertScope(scope, this.tenancy);
    return { timeoutMs: this.#timeoutMs, scopeColumn: this.#s, scopeId: scopeIdOf(scope) };
  }

  #readOnly<T>(scope: Scope, read: (session: Session) => Promise<T>): Promise<T> {
    return Session.run(this.#pool, { ...this.#options(scope), readOnly: true }, read);
  }

  async #change<T>(scope: Scope, work: (session: Session) => Promise<T>): Promise<AtomicResult<T>> {
    const options = this.#options(scope);
    try {
      const data = await Session.run(this.#pool, options, work, (session) => this.#raiseRevisions(session));
      return { ok: true, data };
    } catch (error) {
      if (isConflict(error)) return { ok: false, code: 'CONFLICT' };
      throw error;
    }
  }

  /**
   * The check of STO-2. Under REPEATABLE READ, PostgreSQL refuses to update or lock a row that another transaction
   * changed after this one began. So a change commits only if no revision that it depends on has moved.
   */
  async #raiseRevisions(session: Session): Promise<void> {
    const [first] = session.touched;
    if (first === undefined) return;
    // A tenant's guards also read platform data. Every change locks the platform row first, so these locks cannot
    // form a circle.
    if (this.tenancy === 'multi' && !session.touched.has(PLATFORM_ID)) {
      const lock = 'SELECT FROM propylon_scopes WHERE tenant_id = $1 FOR SHARE';
      await this.#requireOneRow(session.execute(first, lock, [PLATFORM_ID]));
    }
    const raise = `UPDATE propylon_scopes SET access_revision = access_revision + 1 WHERE ${this.#s} = $1`;
    const tenants = [...session.touched].filter((id) => id !== PLATFORM_ID).sort();
    const inOrder = session.touched.has(PLATFORM_ID) ? [PLATFORM_ID, ...tenants] : tenants;
    for (const id of inOrder) await this.#requireOneRow(session.execute(id, raise, [id]));
  }

  async #requireOneRow(rows: Promise<number>): Promise<void> {
    if ((await rows) !== 1)
      throw new Error('propylon: a scope row is missing or hidden. Check the setup and the policies');
  }
}

function assertPool(pool: unknown): asserts pool is PostgresPool {
  const isPool = typeof pool === 'object' && pool !== null && 'connect' in pool && typeof pool.connect === 'function';
  if (!isPool) throw new TypeError('propylon: createPostgresAdapter needs a pg pool');
}

/** A store in PostgreSQL. Run the files of `propylon/migrations` first. */
export function createPostgresAdapter(
  options: PostgresAdapterOptions & { readonly tenancy?: 'single' },
): StorageAdapter & { readonly tenancy: 'single' };
export function createPostgresAdapter(
  options: PostgresAdapterOptions & { readonly tenancy: 'multi' },
): MultiTenantStorageAdapter;
export function createPostgresAdapter(
  options: PostgresAdapterOptions & { readonly tenancy?: Tenancy },
): StorageAdapter {
  const { pool, tenancy = 'single', statementTimeoutMs = DEFAULT_TIMEOUT_MS } = options;
  assertPool(pool);
  if (tenancy !== 'single' && tenancy !== 'multi') throw new TypeError('propylon: tenancy must be "single" or "multi"');
  if (!Number.isInteger(statementTimeoutMs) || statementTimeoutMs < 1 || statementTimeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError(`propylon: statementTimeoutMs must be a whole number from 1 to ${MAX_TIMEOUT_MS}`);
  }
  return new PostgresStore(pool, tenancy, statementTimeoutMs) as unknown as StorageAdapter;
}

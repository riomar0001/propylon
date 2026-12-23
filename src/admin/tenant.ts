import { addUser, ensureIdentityIsFree, requirementFor } from './administration.js';
import { Change, parseActor, type Actor } from './change.js';
import type { Engine } from '../runtime/engine.js';
import { fail, Rejection, succeed, type MutationResult } from '../errors.js';
import { parseInstant } from '../core/instants.js';
import {
  invalidField,
  readFields,
  readId,
  readPeriod,
  readSignInName,
  type PeriodInput,
  type TenantId,
} from '../core/parse.js';
import type { Registry } from '../runtime/state.js';
import type {
  InvitationRecord,
  MultiTenantStorageAdapter,
  RoleRecord,
  ScopeTx,
  Scope,
  SupportSessionRecord,
} from '../storage.js';

const DAY_MS = 86_400_000;
const DEFAULT_INVITATION_MS = 7 * DAY_MS;
const MAX_INVITATION_MS = 30 * DAY_MS;

/** How a Tenant Admin controls support access. Every method needs the system role of the tenant. */
export interface SupportSessionApi {
  list(tenantId: TenantId, actor: Actor): Promise<MutationResult<readonly SupportSessionRecord[]>>;
  /** Starts a pending session (MT-20). */
  approve(
    tenantId: TenantId,
    actor: Actor,
    input: { readonly sessionId: string },
  ): Promise<MutationResult<SupportSessionRecord>>;
  /** Ends a session, or refuses a pending one. */
  end(
    tenantId: TenantId,
    actor: Actor,
    input: { readonly sessionId: string },
  ): Promise<MutationResult<{ readonly sessionId: string }>>;
}

export interface InvitationApi {
  /**
   * Send `secret` to the invited person only, and do not log it: the store keeps a hash. Without `roleId` the person gets
   * the default role, if there is one.
   */
  create(
    tenantId: TenantId,
    actor: Actor,
    input: {
      readonly signInName: string;
      readonly roleId?: string;
      /** The period of the role. */
      readonly period?: PeriodInput;
      /** At most 30 days from now. Defaults to 7 days. */
      readonly expiresAt?: string;
    },
  ): Promise<MutationResult<{ readonly invitationId: string; readonly secret: string; readonly expiresAt: string }>>;
  revoke(
    tenantId: TenantId,
    actor: Actor,
    input: { readonly invitationId: string },
  ): Promise<MutationResult<{ readonly invitationId: string }>>;
  /**
   * `verifiedSignInName` must be a name that your sign-in proved for `userId` (MT-25). Never take it from the request.
   * Every refusal is `NOT_FOUND`, except `ALREADY_EXISTS` for a person who is a member already.
   */
  accept(
    tenantId: TenantId,
    input: { readonly secret: string; readonly userId: string; readonly verifiedSignInName: string },
  ): Promise<MutationResult<{ readonly userId: string }>>;
}

export interface TenantMembershipApi {
  readonly supportSessions: SupportSessionApi;
  readonly invitations: InvitationApi;
  /** The only change that people make to their own access (ADM-10). */
  leaveTenant(tenantId: TenantId, actor: Actor): Promise<MutationResult<{ readonly userId: string }>>;
}

function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createTenantMembership(
  engine: Engine,
  storage: MultiTenantStorageAdapter,
  registry: Registry,
): TenantMembershipApi {
  const { settings } = engine;
  const scopeOf = (tenantId: TenantId): Scope => ({ kind: 'tenant', tenantId });

  function write<T>(
    tenantId: TenantId,
    actor: Actor,
    operation: string,
    work: (change: Change) => Promise<T>,
  ): Promise<MutationResult<T>> {
    const scope = scopeOf(tenantId);
    return engine.change({ operation, scope }, async (now) => {
      const parsed = parseActor(actor);
      return storage.runAtomicScopeChange(scope, async (tx) => {
        const change = await Change.open(tx, registry, settings, now, parsed);
        change.requireSignedIn();
        return work(change);
      });
    });
  }

  async function mustGetSession(tx: ScopeTx, rawInput: unknown): Promise<SupportSessionRecord> {
    const sessionId = readId(readFields(rawInput, ['sessionId']).sessionId, 'sessionId');
    const [session] = await tx.listSupportSessions({ id: sessionId });
    if (session === undefined) throw new Rejection('NOT_FOUND');
    return session;
  }

  /** The inviter must be able to add this person with this role, now and again at acceptance (MT-26). */
  async function ensureCanInvite(
    inviter: Change,
    roleId: string | null,
    endsAt: string | null,
    userId: string | null,
  ): Promise<void> {
    const scope = inviter.tx.scope;
    inviter.requirePermissions(requirementFor(scope, registry, 'createUser'));
    if (roleId === null) return;
    inviter.requirePermissions(requirementFor(scope, registry, 'assignRole'));
    await inviter.ensureCanGiveRole(await inviter.mustGetRole(roleId), endsAt, userId);
  }

  async function invitedRole(change: Change, invitation: InvitationRecord): Promise<RoleRecord | null> {
    if (invitation.roleId !== null) return change.mustGetRole(invitation.roleId);
    return (await change.tx.listRoles()).find((role) => role.isDefault) ?? null;
  }

  async function join(tx: ScopeTx, now: Date, userId: string, invitation: InvitationRecord): Promise<void> {
    const { invitedBy, startsAt, endsAt, signInName } = invitation;
    const inviter = await Change.open(tx, registry, settings, now, parseActor(invitedBy));
    if (!inviter.isLive({ startsAt, endsAt })) throw new Rejection('NOT_FOUND');
    await ensureCanInvite(inviter, invitation.roleId, endsAt, userId);

    const change = await Change.open(tx, registry, settings, now, parseActor(userId));
    await ensureIdentityIsFree(change, userId, signInName);
    const role = await invitedRole(change, invitation);
    await addUser(
      change,
      { userId, signInName },
      role === null ? null : { role, period: { startsAt, endsAt }, givenBy: invitedBy },
      { operation: 'accept_invitation', reason: null },
    );
  }

  return {
    supportSessions: {
      list: async (tenantId, actor) =>
        engine.attempt({ operation: 'listSupportSessions', scope: scopeOf(tenantId) }, async () => {
          const parsed = parseActor(actor);
          const now = engine.now();
          const result = await storage.runAtomicScopeChange(scopeOf(tenantId), async (tx) => {
            (await Change.open(tx, registry, settings, now, parsed)).requireSystemAdmin();
            return tx.listSupportSessions({});
          });
          return result.ok ? succeed(result.data) : fail('CONFLICT');
        }),

      approve: (tenantId, actor, rawInput) =>
        write(tenantId, actor, 'approveSupportSession', async (change) => {
          change.requireSystemAdmin();
          const session = await mustGetSession(change.tx, rawInput);
          change.ensureNotSelf(session.staffId);
          if (session.status === 'approved') return session;
          if (session.status !== 'pending' || !change.isLive(session)) throw new Rejection('NOT_FOUND');
          await change.ensureCanGiveRole(await change.mustGetRole(session.roleId), session.endsAt, session.staffId);
          const approval = { status: 'approved', approvedBy: change.actor.subjectId, startsAt: change.at } as const;
          await change.tx.updateSupportSession(session.id, approval);
          await change.audit({
            operation: 'approve_support_session',
            target: { type: 'support-session', id: session.id },
            before: { status: session.status },
            after: { ...approval, staffId: session.staffId, roleId: session.roleId, endsAt: session.endsAt },
          });
          return { ...session, ...approval };
        }),

      end: (tenantId, actor, rawInput) =>
        write(tenantId, actor, 'endSupportSession', async (change) => {
          change.requireSystemAdmin();
          const session = await mustGetSession(change.tx, rawInput);
          if (session.status === 'ended') return { sessionId: session.id };
          await change.tx.updateSupportSession(session.id, { status: 'ended' });
          await change.audit({
            operation: 'end_support_session',
            target: { type: 'support-session', id: session.id },
            before: { status: session.status },
            after: { status: 'ended' },
          });
          return { sessionId: session.id };
        }),
    },

    invitations: {
      create: async (tenantId, actor, rawInput) => {
        const secret = newSecret();
        const secretHash = await hashSecret(secret);
        const scope = scopeOf(tenantId);
        const result = await engine.change({ operation: 'createInvitation', scope }, async (now) => {
          const parsed = parseActor(actor);
          const input = readFields(rawInput, ['signInName', 'roleId', 'period', 'expiresAt']);
          const signInName = readSignInName(input.signInName);
          const roleId = input.roleId === undefined ? null : readId(input.roleId, 'roleId');
          if (roleId === null && input.period !== undefined) throw invalidField('period');
          const { startsAt, endsAt } = readPeriod(input.period, now);
          const expiresAt = readExpiry(input.expiresAt, now);

          return storage.createInvitation(tenantId, async (tx) => {
            const change = await Change.open(tx, registry, settings, now, parsed);
            await ensureCanInvite(change, roleId, endsAt, null);
            const invitation: InvitationRecord = {
              id: crypto.randomUUID(),
              signInName,
              roleId,
              startsAt,
              endsAt,
              secretHash,
              expiresAt,
              invitedBy: change.actor.subjectId,
              status: 'pending',
            };
            await change.audit({
              operation: 'create_invitation',
              target: { type: 'invitation', id: invitation.id },
              after: { roleId, startsAt, endsAt, expiresAt },
            });
            return invitation;
          });
        });
        if (!result.ok) return result;
        return succeed({ invitationId: result.data.id, secret, expiresAt: result.data.expiresAt });
      },

      revoke: (tenantId, actor, rawInput) =>
        write(tenantId, actor, 'revokeInvitation', async (change) => {
          change.requirePermissions(requirementFor(change.tx.scope, registry, 'createUser'));
          const invitationId = readId(readFields(rawInput, ['invitationId']).invitationId, 'invitationId');
          const invitation = await change.tx.getInvitation(invitationId);
          if (invitation === null || invitation.status === 'accepted') throw new Rejection('NOT_FOUND');
          if (invitation.status === 'revoked') return { invitationId };
          await change.tx.revokeInvitation(invitationId);
          await change.audit({
            operation: 'revoke_invitation',
            target: { type: 'invitation', id: invitationId },
            before: { status: 'pending' },
            after: { status: 'revoked' },
          });
          return { invitationId };
        }),

      accept: (tenantId, rawInput) =>
        engine.change({ operation: 'acceptInvitation', scope: scopeOf(tenantId) }, async (now) => {
          const input = readFields(rawInput, ['secret', 'userId', 'verifiedSignInName']);
          const secretHash = await hashSecret(readId(input.secret, 'secret'));
          const userId = readId(input.userId, 'userId');
          const verifiedName = readSignInName(input.verifiedSignInName).toLowerCase();

          return storage.consumeInvitation(tenantId, secretHash, async (tx, invitation) => {
            const isValid =
              invitation !== null &&
              Date.parse(invitation.expiresAt) > now.getTime() &&
              invitation.signInName.toLowerCase() === verifiedName;
            if (!isValid) throw new Rejection('NOT_FOUND');
            if ((await tx.getUser(userId)) !== null) throw new Rejection('ALREADY_EXISTS', { field: 'userId' });
            const { tenant } = await tx.loadDecisionSnapshot(userId);
            if (tenant?.status !== 'active') throw new Rejection('NOT_FOUND');
            try {
              await join(tx, now, userId, invitation);
            } catch (error) {
              // Why the inviter may no longer invite is not for the invited person to know.
              if (error instanceof Rejection) throw new Rejection('NOT_FOUND');
              throw error;
            }
            return { userId };
          });
        }),
    },

    leaveTenant: (tenantId, actor) =>
      write(tenantId, actor, 'leaveTenant', async (change) => {
        const { subjectId: userId } = change.actor;
        await change.ensureNotOwner(userId);
        await change.ensureAnotherAdmin(userId);
        const { ownerId, pendingOwnerId } = await change.tx.getScope();
        if (ownerId === userId || pendingOwnerId === userId) {
          await change.tx.setOwner({
            ownerId: ownerId === userId ? null : ownerId,
            pendingOwnerId: pendingOwnerId === userId ? null : pendingOwnerId,
          });
        }
        const held = await change.tx.listAssignments({ userId });
        await change.tx.removeUser(userId);
        await change.audit({
          operation: 'leave_tenant',
          target: { type: 'user', id: userId },
          before: { roleIds: held.map((assignment) => assignment.roleId) },
        });
        return { userId };
      }),
  };
}

function readExpiry(value: unknown, now: Date): string {
  if (value === undefined) return new Date(now.getTime() + DEFAULT_INVITATION_MS).toISOString();
  const instant = parseInstant(value);
  if (instant === null || instant <= now.getTime() || instant - now.getTime() > MAX_INVITATION_MS) {
    throw invalidField('expiresAt');
  }
  return new Date(instant).toISOString();
}

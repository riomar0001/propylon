// The database text has microseconds and a session time zone. Records hold UTC text in milliseconds.
const instant = (column: string): string => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const record = (fields: Readonly<Record<string, string>>): string =>
  `json_build_object(${Object.entries(fields)
    .map(([name, expression]) => `'${name}', ${expression}`)
    .join(', ')})`;

const period = { startsAt: instant('starts_at'), endsAt: instant('ends_at') };
const revocation = { revokedAt: instant('revoked_at'), revokedBy: 'revoked_by' };

/** How each table becomes a record of `storage.ts`. Every part is a constant of this file, and never input. */
export const TENANT = record({ id: 'tenant_id', name: 'name', status: 'status' });

export const USER = record({
  id: 'm.user_id',
  signInName: 'a.sign_in_name',
  status: 'm.status',
  version: 'm.version',
  defaultRolePending: 'm.default_role_pending',
});

export const ROLE = record({
  id: 'id',
  name: 'name',
  description: 'description',
  isSystem: 'is_system',
  isDefault: 'is_default',
  permissions: 'permissions',
  version: 'version',
});

export const ASSIGNMENT = record({
  id: 'id',
  userId: 'user_id',
  roleId: 'role_id',
  ...period,
  givenBy: 'given_by',
  ...revocation,
});

export const GRANT = record({
  id: 'id',
  userId: 'user_id',
  featureKey: 'feature_key',
  action: 'action',
  ...period,
  reason: 'reason',
  givenBy: 'given_by',
  ...revocation,
});

export const FEATURE = record({ key: 'key', status: 'status', version: 'version' });

export const PLATFORM_FEATURE = record({
  key: 'key',
  status: 'status',
  version: 'version',
  previewTenants: 'preview_tenants',
  defaultTenantStatus: 'default_tenant_status',
});

export const ENTITLEMENT = record({
  id: 'id',
  tenantId: 'tenant_id',
  featureKey: 'feature_key',
  ...period,
  origin: 'origin',
});

export const SUPPORT_SESSION = record({
  id: 'id',
  tenantId: 'tenant_id',
  staffId: 'staff_id',
  roleId: 'role_id',
  reason: 'reason',
  status: 'status',
  approvedBy: 'approved_by',
  ...period,
});

export const INVITATION = record({
  id: 'id',
  signInName: 'sign_in_name',
  roleId: 'role_id',
  ...period,
  secretHash: 'secret_hash',
  expiresAt: instant('expires_at'),
  invitedBy: 'invited_by',
  status: 'status',
});

export const auditEntry = (tenantId: string): string =>
  record({
    sequence: 'sequence',
    id: 'id',
    at: instant('at'),
    actorId: 'actor_id',
    actorKind: 'actor_kind',
    onBehalfOf: 'on_behalf_of',
    tenantId,
    operation: 'operation',
    target: record({ type: 'target_type', id: 'target_id' }),
    before: 'before',
    after: 'after',
    reason: 'reason',
    result: 'result',
    requestId: 'request_id',
  });

/** Selects one JSON list. */
export const listOf = (json: string, source: string, order: string): string =>
  `SELECT coalesce(json_agg(${json} ORDER BY ${order}), '[]')::text AS json FROM ${source}`;

/** Selects one record as JSON, or `null`. */
export const oneOf = (json: string, source: string): string =>
  `SELECT coalesce((SELECT ${json} FROM ${source}), 'null')::text AS json`;

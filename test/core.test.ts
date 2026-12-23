import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkDecision,
  checkDelegation,
  evaluateAccess,
  evaluateTenantGate,
  heldUntil,
  parseInstant,
  type AccessState,
} from 'propylon/core';
import {
  DECISION_VECTORS,
  DELEGATION_VECTORS,
  FIXTURE,
  GATE_VECTORS,
  type VectorAssignment,
  type VectorGrant,
} from 'propylon/testing';

const now = new Date(FIXTURE.now);

function state(
  assignments: readonly VectorAssignment[] = [],
  grants: readonly VectorGrant[] = [],
  userStatus: string | null = 'active',
): AccessState {
  return {
    userStatus,
    features: Object.entries(FIXTURE.features).map(([key, f]) => ({
      key,
      gate: f.status,
      supportedActions: f.supported,
    })),
    roles: Object.entries(FIXTURE.roles).map(([id, r]) => ({
      id,
      isSystem: r.system === true,
      permissions: r.permissions ?? {},
    })),
    assignments: assignments.map((a) => ({
      roleId: a.role,
      startsAt: a.starts ?? null,
      endsAt: a.ends ?? null,
      revokedAt: a.revoked ? FIXTURE.now : null,
    })),
    grants: grants.map((g) => ({
      featureKey: g.feature,
      action: g.action,
      startsAt: g.starts ?? null,
      endsAt: g.ends ?? null,
      revokedAt: null,
    })),
  };
}

for (const vector of DECISION_VECTORS) {
  test(`decision ${vector.id}`, () => {
    const decision = checkDecision(state(vector.assignments, vector.grants, vector.user), vector.require, now);
    if (vector.error !== undefined) {
      assert.deepEqual(decision, { allowed: false, code: vector.error, httpStatus: 403 });
      return;
    }
    const missing = vector.missing ?? {};
    if (Object.keys(missing).length === 0) {
      assert.deepEqual(decision, { allowed: true });
      return;
    }
    assert.deepEqual(decision, { allowed: false, code: 'MISSING_PERMISSIONS', missing, httpStatus: 403 });
  });
}

for (const vector of DELEGATION_VECTORS) {
  test(`delegation ${vector.id}`, () => {
    const result = checkDelegation({
      actor: state(vector.assignments, vector.grants),
      permissions: vector.give.permissions ?? {},
      systemRole: vector.give.system_role === true,
      endsAt: vector.give.ends ?? null,
      now,
    });
    assert.equal(result.ok ? 'OK' : result.code, vector.result);
  });
}

for (const vector of GATE_VECTORS) {
  test(`gate ${vector.id}`, () => {
    const gate = evaluateTenantGate(
      {
        isCore: vector.core === true,
        platformStatus: vector.platform,
        previewTenants: vector.preview ?? [],
        defaultTenantStatus: 'off',
        tenantStatus: vector.tenant_status ?? null,
        entitlements: vector.entitled ? [{ startsAt: null, endsAt: null }] : [],
      },
      { id: 't1', status: vector.tenant ?? 'active' },
      now,
    );
    assert.equal(gate, vector.gate);
  });
}

test('an ended entitlement closes the gate at its end instant', () => {
  const feature = {
    isCore: false,
    platformStatus: 'on',
    previewTenants: [],
    defaultTenantStatus: 'on',
    tenantStatus: null,
    entitlements: [{ startsAt: null, endsAt: '2030-01-15T12:00:00Z' }],
  };
  const tenant = { id: 't1', status: 'active' };
  assert.equal(evaluateTenantGate(feature, tenant, new Date('2030-01-15T11:59:59.999Z')), 'on');
  assert.equal(evaluateTenantGate(feature, tenant, now), 'off');
});

test('a user without a record has nothing', () => {
  assert.deepEqual(evaluateAccess(state([{ role: 'admin' }], [], null), now), {
    isSystemAdmin: false,
    permissions: {},
  });
  assert.deepEqual(evaluateAccess(state([{ role: 'admin' }], [], 'weird'), now).permissions, {});
});

test('names from Object.prototype are not permissions', () => {
  const decision = checkDecision(state([{ role: 'admin' }]), { constructor: ['view'] }, now);
  assert.equal(decision.allowed, false);
});

test('assigning a role counts saved unsupported actions but does not reject them as new (ADM-5)', () => {
  const permissions = { mail: ['view', 'delete'] };
  const admin = checkDelegation({
    actor: state([{ role: 'admin' }]),
    permissions,
    newlyAdded: {},
    systemRole: false,
    endsAt: null,
    now,
  });
  assert.deepEqual(admin, { ok: true });
  const reader = checkDelegation({
    actor: state([{ role: 'reader' }]),
    permissions,
    newlyAdded: {},
    systemRole: false,
    endsAt: null,
    now,
  });
  assert.equal(reader.ok ? 'OK' : reader.code, 'MISSING_PERMISSIONS');
});

test('an unreadable end for the given period never passes delegation', () => {
  const result = checkDelegation({
    actor: state([{ role: 'writer', ends: '2030-02-01T00:00:00Z' }]),
    permissions: { docs: ['view'] },
    systemRole: false,
    endsAt: 'soon',
    now,
  });
  assert.equal(result.ok ? 'OK' : result.code, 'OUTLASTS_GIVER');
});

test('heldUntil merges unordered periods only up to the first gap', () => {
  const time = (offset: number) => new Date(now.getTime() + offset).toISOString();
  const periods = state([
    { role: 'admin', starts: time(101) },
    { role: 'admin', starts: time(50), ends: time(100) },
    { role: 'admin', ends: time(50) },
    { role: 'admin', ends: time(25) },
  ]);
  assert.equal(heldUntil(periods, 'system-role', now), now.getTime() + 100);
  assert.equal(heldUntil(periods, 'system-role', new Date(NaN)), 'not-held');
});

test('heldUntil accepts more simultaneous grants than the argument limit', () => {
  const grant = { feature: 'docs', action: 'view' };
  const many = state(
    [],
    Array.from({ length: 150_000 }, () => grant),
  );
  assert.equal(heldUntil(many, grant, now), 'forever');
});

test('heldUntil reports the instant, forever, or not held', () => {
  const temporary = state([{ role: 'writer', ends: '2030-02-01T00:00:00Z' }]);
  assert.equal(heldUntil(temporary, { feature: 'docs', action: 'view' }, now), Date.parse('2030-02-01T00:00:00Z'));
  assert.equal(heldUntil(state([{ role: 'admin' }]), 'system-role', now), 'forever');
  assert.equal(heldUntil(temporary, 'system-role', now), 'not-held');
});

// defensive-programming/10-conformance.md, vectors: timestamps
const TIMESTAMPS: readonly (readonly [string, string | null])[] = [
  ['2030-01-15T12:00:00Z', '2030-01-15T12:00:00.000Z'],
  ['2030-01-15T12:00:00-06:00', '2030-01-15T18:00:00.000Z'],
  ['2030-12-31T20:00:00-05:00', '2031-01-01T01:00:00.000Z'],
  ['2030-01-15T12:00:00', null],
  ['2030-01-15', null],
  ['2030-01-15T12:00:00 CST', null],
  ['2028-02-29T00:00:00Z', '2028-02-29T00:00:00.000Z'],
  ['2100-02-29T00:00:00Z', null],
  ['2030-02-30T00:00:00Z', null],
  ['2030-01-15T24:00:00Z', null],
  ['2030-01-15T12:00:00+25:00', null],
  ['2030-01-15T12:00:00Z x', null],
  ['2030-01-15T12:00:00.123456Z', null],
  ['soon', null],
];

for (const [text, expected] of TIMESTAMPS) {
  test(`timestamp ${text}`, () => {
    const parsed = parseInstant(text);
    assert.equal(parsed === null ? null : new Date(parsed).toISOString(), expected);
  });
}

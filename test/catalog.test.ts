import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  defineCatalog,
  defineOperations,
  parsePeriod,
  parsePermissionSet,
  parseTenantId,
  type ParsedPermissionSet,
  type TenantId,
} from 'propylon';

const catalog = defineCatalog({
  invoices: { name: 'Invoices', description: 'Customer billing', defaultStatus: 'on' },
  reports: { name: 'Reports', defaultStatus: 'internal' },
});

const operations = defineOperations(catalog, {
  health: { access: 'public' },
  myProfile: { access: 'signed-in' },
  editInvoice: { access: 'permission', require: { invoices: ['view', 'edit'] } },
  exportData: {
    access: 'permission',
    require: { invoices: ['view'] },
    conditionalRequire: { reports: ['view'] },
  },
  systemStatus: { access: 'system-admin' },
});

test('defineCatalog adds the six core features, locked on (LIB-8, MOD-6)', () => {
  const core = Object.values(catalog.features).filter((feature) => feature.isCore);
  assert.deepEqual(core.map((feature) => feature.key).sort(), [
    'audit-log',
    'features',
    'roles',
    'user-grants',
    'user-roles',
    'users',
  ]);
  assert.ok(core.every((feature) => feature.defaultStatus === 'on'));
});

test('a core feature can get a custom name but stays core and on', () => {
  const custom = defineCatalog({ users: { name: 'Staff' } });
  assert.equal(custom.features['users']?.name, 'Staff');
  assert.equal(custom.features['users']?.isCore, true);
  assert.throws(() => defineCatalog({ users: { name: 'Staff', defaultStatus: 'off' } }), /users/);
});

test('defineCatalog rejects bad feature keys at compile time and at startup (LIB-9)', () => {
  // @ts-expect-error uppercase key
  assert.throws(() => defineCatalog({ Invoices: { name: 'x' } }), /Invoices/);
  // @ts-expect-error blank key
  assert.throws(() => defineCatalog({ '': { name: 'x' } }), /key/);
  // @ts-expect-error underscore
  assert.throws(() => defineCatalog({ my_invoices: { name: 'x' } }), /my_invoices/);
  // @ts-expect-error starts with a digit
  assert.throws(() => defineCatalog({ '2fa': { name: 'x' } }), /2fa/);
});

test('defineCatalog rejects bad definitions at startup', () => {
  // @ts-expect-error unknown status
  assert.throws(() => defineCatalog({ docs: { name: 'Docs', defaultStatus: 'maybe' } }), /defaultStatus/);
  assert.throws(() => defineCatalog({ docs: { name: ' ' } }), /name/);
  // @ts-expect-error unknown field
  assert.throws(() => defineCatalog({ docs: { name: 'Docs', status: 'on' } }), /status/);
});

test('custom actions keep one base action, which comes first (LIB-10)', () => {
  const custom = defineCatalog(
    { posts: { name: 'Posts' } },
    { actions: ['create', 'read', 'edit', 'delete', 'publish'], baseAction: 'read' },
  );
  assert.deepEqual(custom.actions, ['read', 'create', 'edit', 'delete', 'publish']);
  const ops = defineOperations(custom, {
    publish: { access: 'permission', require: { posts: ['read', 'publish'] } },
  });
  assert.deepEqual(ops.supportedActions['posts'], ['read', 'publish']);
  assert.deepEqual(ops.supportedActions['roles'], ['read', 'create', 'edit', 'delete']);
  assert.throws(
    () => defineCatalog({}, { actions: ['read', 'create', 'edit', 'delete'], baseAction: 'see' as 'read' }),
    /see/,
  );
  assert.throws(() => defineCatalog({}, { actions: ['view', 'publish'] }), /create/);
});

test('supported actions come from every operation, in canonical order (LIB-11)', () => {
  assert.deepEqual(operations.supportedActions['invoices'], ['view', 'edit']);
  assert.deepEqual(operations.supportedActions['reports'], ['view']);
  assert.deepEqual(operations.supportedActions['audit-log'], ['view']);
  assert.deepEqual(operations.supportedActions['user-grants'], ['view', 'create', 'delete']);
});

test('the snapshot pins features and supported actions (LIB-14, MOD-3)', () => {
  const entry = (name: string, isCore: boolean, defaultStatus: string, supportedActions: string[]) => ({
    name,
    isCore,
    defaultStatus,
    supportedActions,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(catalog.snapshot(operations))), {
    'audit-log': entry('Audit log', true, 'on', ['view']),
    features: entry('Features', true, 'on', ['view', 'edit']),
    invoices: entry('Invoices', false, 'on', ['view', 'edit']),
    reports: entry('Reports', false, 'internal', ['view']),
    roles: entry('Roles', true, 'on', ['view', 'create', 'edit', 'delete']),
    'user-grants': entry('User grants', true, 'on', ['view', 'create', 'delete']),
    'user-roles': entry('User roles', true, 'on', ['view', 'create', 'edit', 'delete']),
    users: entry('Users', true, 'on', ['view', 'create', 'edit']),
  });
  assert.throws(() => defineCatalog({ docs: { name: 'Docs' } }).snapshot(operations), /catalog/);
});

test('defineOperations rejects bad requirements at compile time and at startup (LIB-12, DEC-9)', () => {
  assert.throws(
    // @ts-expect-error edit without view
    () => defineOperations(catalog, { a: { access: 'permission', require: { invoices: ['edit'] } } }),
    /view/,
  );
  assert.throws(
    // @ts-expect-error unknown feature
    () => defineOperations(catalog, { a: { access: 'permission', require: { invoices: ['view'], nope: ['view'] } } }),
    /nope/,
  );
  assert.throws(
    // @ts-expect-error unknown action
    () => defineOperations(catalog, { a: { access: 'permission', require: { invoices: ['view', 'fly'] } } }),
    /fly/,
  );
  assert.throws(() => defineOperations(catalog, { a: { access: 'permission', require: {} } }), /empty/);
  // @ts-expect-error no access class
  assert.throws(() => defineOperations(catalog, { a: {} }), /access/);
  // @ts-expect-error unknown access class
  assert.throws(() => defineOperations(catalog, { a: { access: 'anyone' } }), /access/);
  assert.throws(
    // @ts-expect-error requirement on a public operation
    () => defineOperations(catalog, { a: { access: 'public', require: { invoices: ['view'] } } }),
    /require/,
  );
});

test('view may stand in any position at runtime and is moved to the front (LIB-12)', () => {
  const ops = defineOperations(catalog, {
    edit: { access: 'permission', require: { invoices: ['edit', 'view'] as unknown as ['view', 'edit'] } },
  });
  const edit = ops.definitions.edit;
  assert.ok(edit.access === 'permission');
  assert.deepEqual(edit.require, { invoices: ['view', 'edit'] });
});

test('parsePermissionSet accepts a valid set in canonical order and freezes it (LIB-16)', () => {
  const parsed = parsePermissionSet({ reports: ['view'], invoices: ['edit', 'view'] }, catalog);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.data, { invoices: ['view', 'edit'], reports: ['view'] });
  assert.ok(Object.isFrozen(parsed.data) && Object.isFrozen(parsed.data.invoices));
  // @ts-expect-error a raw object is not a parsed permission set
  const raw: ParsedPermissionSet = { invoices: ['view'] };
  assert.ok(raw);
});

const BAD_PERMISSION_SETS: readonly (readonly [string, unknown])[] = [
  ['unknown feature', { nope: ['view'] }],
  ['inherited name', { constructor: ['view'] }],
  ['prototype key in JSON', '{"__proto__": ["view"]}'],
  ['unknown action', { invoices: ['view', 'fly'] }],
  ['action without view', { invoices: ['edit'] }],
  ['repeated action', { invoices: ['view', 'view'] }],
  ['empty action list', { invoices: [] }],
  ['repeated key in JSON', '{"invoices": ["view", "edit"], "invoices": ["view"]}'],
  ['repeated key with an escape', '{"invoices": ["view", "edit"], "\\u0069nvoices": ["view"]}'],
  ['broken JSON', '{"invoices": ["view"]'],
  ['array', []],
  ['null', null],
  ['number', 3],
  ['actions as text', { invoices: 'view' }],
];

for (const [name, input] of BAD_PERMISSION_SETS) {
  test(`parsePermissionSet rejects: ${name} (API-4)`, () => {
    const parsed = parsePermissionSet(input, catalog);
    assert.equal(parsed.ok ? 'OK' : parsed.code, 'INVALID_PERMISSIONS');
  });
}

test('parsePermissionSet reads JSON text', () => {
  const parsed = parsePermissionSet('{"invoices": ["view", "edit"]}', catalog);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.data, { invoices: ['view', 'edit'] });
});

test('parsePeriod normalizes to UTC and checks the order (MOD-17, STO-13)', () => {
  const now = new Date('2030-01-15T12:00:00Z');
  const parsed = parsePeriod({ endsAt: '2030-02-01T00:00:00-06:00' }, { now });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.data, { startsAt: null, endsAt: '2030-02-01T06:00:00.000Z' });

  const code = (input: unknown, options?: { now: Date }) => {
    const result = parsePeriod(input, options);
    return result.ok ? 'OK' : result.code;
  };
  assert.equal(code({ endsAt: '2030-02-01T00:00:00' }, { now }), 'INVALID_PERIOD');
  assert.equal(code({ startsAt: '2030-02-01T00:00:00Z', endsAt: '2030-02-01T00:00:00Z' }, { now }), 'INVALID_PERIOD');
  assert.equal(code({ endsAt: '2030-01-15T12:00:00Z' }, { now }), 'INVALID_PERIOD');
  assert.equal(code({ endsAt: '2030-01-15T12:00:00Z' }), 'OK');
  assert.equal(code({ endsAt: '2030-01-15T12:00:01Z' }, { now }), 'OK');
  assert.equal(code({ ends: '2031-01-01T00:00:00Z' }, { now }), 'INVALID_PERIOD');
  assert.equal(code('forever', { now }), 'INVALID_PERIOD');
});

test('parseTenantId rejects blank and unsafe values', () => {
  const parsed = parseTenantId('acme-1');
  assert.ok(parsed.ok);
  const id: TenantId = parsed.data;
  assert.equal(id, 'acme-1');
  for (const bad of ['', ' ', null, undefined, 7, '@platform', 'a/b', 'a'.repeat(129)]) {
    assert.equal(parseTenantId(bad).ok, false);
  }
});

test('a feature key that every object already has is refused', () => {
  assert.throws(() => defineCatalog({ constructor: { name: 'X' } }), /reserved/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MyAccess } from 'propylon';
import { createAccessView, describeRole, togglePermission } from 'propylon/client';
import { createWorld, data } from './helpers.ts';

const access: MyAccess<'docs' | 'mail', 'view' | 'edit'> = {
  userId: 'ann',
  isSystemAdmin: false,
  permissions: { docs: ['view', 'edit'] },
  roles: [],
};

test('can() answers from my_access only, with typed names', () => {
  const view = createAccessView(access);
  assert.equal(view.can('docs', 'edit'), true);
  assert.equal(view.can('mail', 'view'), false);
  // @ts-expect-error unknown feature
  assert.equal(view.can('constructor', 'view'), false);
  // @ts-expect-error unknown action
  assert.equal(view.can('docs', 'delete'), false);
  assert.equal(
    createAccessView({ ...access, isSystemAdmin: true }).can('mail', 'view'),
    false,
    'a closed feature stays closed',
  );
});

test('it reads the JSON of the myAccess operation', async () => {
  const { admin } = await createWorld();
  const response = JSON.parse(JSON.stringify(data(await admin.myAccess('manager')))) as MyAccess;
  assert.equal(createAccessView(response).can('docs', 'edit'), true);
});

test('choosing an action chooses view, and clearing view clears the rest (UI-5)', () => {
  const empty = {};
  const edit = togglePermission(empty, 'docs', 'edit');
  assert.deepEqual(edit, { docs: ['view', 'edit'] });
  assert.deepEqual(empty, {});
  const more = togglePermission(edit, 'docs', 'create');
  assert.deepEqual(more, { docs: ['view', 'create', 'edit'] });
  assert.deepEqual(togglePermission(more, 'docs', 'edit'), { docs: ['view', 'create'] });
  assert.deepEqual(togglePermission(more, 'docs', 'view'), {});
  const custom = togglePermission({}, 'docs', 'run', { actions: ['read', 'run'], baseAction: 'read' });
  assert.deepEqual(custom, { docs: ['read', 'run'] });
  assert.throws(() => togglePermission({}, 'docs', 'fly'), /fly/);
});

test('describeRole lists supported options and keeps unused permissions apart (UI-4, UI-6, UI-7)', () => {
  const role = { permissions: { docs: ['view'] }, unusedPermissions: { docs: ['delete'], gone: ['view'] } };
  const features = [
    { key: 'docs', name: 'Docs', supportedActions: ['view', 'edit'] },
    { key: 'mail', name: 'Mail', supportedActions: ['view'] },
    { key: 'idle', name: 'Idle', supportedActions: [] },
  ];
  assert.deepEqual(describeRole(role, features, access), {
    features: [
      {
        key: 'docs',
        name: 'Docs',
        options: [
          { action: 'view', isSelected: true, canGive: true },
          { action: 'edit', isSelected: false, canGive: true },
        ],
      },
      { key: 'mail', name: 'Mail', options: [{ action: 'view', isSelected: false, canGive: false }] },
    ],
    unused: [
      { feature: 'docs', action: 'delete' },
      { feature: 'gone', action: 'view' },
    ],
    selectedCount: 1,
  });
  const forAdmin = describeRole(role, features, { ...access, isSystemAdmin: true });
  assert.equal(forAdmin.features[1]?.options[0]?.canGive, true);
});

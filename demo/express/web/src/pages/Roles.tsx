import { describeRole, togglePermission, type PermissionSet } from 'propylon/client';
import { useState, type FormEvent } from 'react';
import type { FeatureView, RoleView } from '../api.ts';
import { useChange, useData, useSession } from '../hooks.ts';
import { ConfirmButton, Dialog, Field, PageHead, Pending, Refusal } from '../ui.tsx';

const ACTIONS = ['view', 'create', 'edit', 'delete'];
const EMPTY = { permissions: {}, unusedPermissions: {} };

interface EditorProps {
  readonly role: RoleView | null;
  readonly features: readonly FeatureView[];
  readonly onClose: (isSaved: boolean) => void;
}

function RoleEditor({ role, features, onClose }: EditorProps) {
  const { access, can } = useSession();
  const { change, error, isBusy } = useChange();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [isDefault, setIsDefault] = useState(role?.isDefault ?? false);
  const [permissions, setPermissions] = useState<PermissionSet>(role?.permissions ?? {});
  const isReadOnly = !can('roles', role ? 'edit' : 'create');

  const rows = describeRole({ ...(role ?? EMPTY), permissions }, features, access).features;

  async function save(event: FormEvent) {
    event.preventDefault();
    const fields = { name, description, permissions, isDefault };
    const isSaved = role
      ? await change('PUT', `roles/${role.id}`, { ...fields, expectedVersion: role.version })
      : await change('POST', 'roles', fields);
    if (isSaved) onClose(true);
  }

  async function remove() {
    if (role && (await change('DELETE', `roles/${role.id}`))) onClose(true);
  }

  return (
    <Dialog title={role ? role.name : 'New role'} onClose={() => onClose(false)}>
      <form onSubmit={(event) => void save(event)}>
        <fieldset disabled={isReadOnly}>
          <div className="pair">
            <Field label="Name">
              <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Description">
              <input maxLength={80} value={description} onChange={(event) => setDescription(event.target.value)} />
            </Field>
          </div>
          <div className="scroll" tabIndex={0} role="group" aria-label="Permissions">
            <table className="matrix">
              <thead>
                <tr>
                  <th scope="col">Feature</th>
                  {ACTIONS.map((action) => (
                    <th key={action} scope="col">
                      {action}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((feature) => (
                  <tr key={feature.key}>
                    <th scope="row">{feature.name}</th>
                    {ACTIONS.map((action) => {
                      const option = feature.options.find((candidate) => candidate.action === action);
                      return (
                        <td key={action}>
                          {option && (
                            <label className="tick">
                              <input
                                type="checkbox"
                                aria-label={`${feature.name}: ${action}`}
                                checked={option.isSelected}
                                disabled={!option.canGive}
                                onChange={() => setPermissions(togglePermission(permissions, feature.key, action))}
                              />
                            </label>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="check">
            <input type="checkbox" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} />
            Give this role to new accounts by default
          </label>
        </fieldset>
        <Refusal error={error} />
        <div className="dialog-actions">
          {role && can('roles', 'delete') && (
            <span className="start">
              <ConfirmButton
                label="Delete role"
                confirmLabel="Confirm delete"
                disabled={isBusy}
                onConfirm={() => void remove()}
              />
            </span>
          )}
          <button type="button" onClick={() => onClose(false)}>
            {isReadOnly ? 'Close' : 'Cancel'}
          </button>
          {!isReadOnly && (
            <button type="submit" className="primary" disabled={isBusy}>
              {role ? 'Save role' : 'Create role'}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function summarize({ isSystem, permissions }: RoleView, features: readonly FeatureView[]): string {
  if (isSystem) return 'Every action on open and internal features';
  const names = features.filter(({ key }) => key in permissions).map(({ name }) => name);
  return names.join(', ') || 'None';
}

export function Roles() {
  const { can } = useSession();
  const roles = useData<readonly RoleView[]>('roles');
  const features = useData<readonly FeatureView[]>('features');
  const [editing, setEditing] = useState<RoleView | 'new' | null>(null);
  const isReady = roles.data && features.data;

  return (
    <>
      <PageHead
        title="Roles"
        action={
          isReady &&
          can('roles', 'create') && (
            <button type="button" className="primary" onClick={() => setEditing('new')}>
              New role
            </button>
          )
        }
      >
        A role is a set of permissions. An edit reaches everyone who holds the role at once.
      </PageHead>
      {!isReady && (
        <Pending
          error={roles.error ?? features.error}
          onRetry={() => {
            roles.reload();
            features.reload();
          }}
        />
      )}
      {roles.data && features.data && (
        <table>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Has access to</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {roles.data.map((role) => (
              <tr key={role.id}>
                <th scope="row">
                  {role.name}
                  <small>
                    {role.isSystem ? 'Built in, cannot be changed' : role.description || 'No description'}
                    {role.isDefault && '. Default for new accounts'}
                  </small>
                </th>
                <td>{summarize(role, features.data ?? [])}</td>
                <td className="row-actions">
                  {!role.isSystem && (
                    <button type="button" onClick={() => setEditing(role)}>
                      {can('roles', 'edit') ? 'Edit' : 'View'}
                      <span className="sr-only"> {role.name}</span>
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && features.data && (
        <RoleEditor
          role={editing === 'new' ? null : editing}
          features={features.data}
          onClose={(isSaved) => {
            setEditing(null);
            if (isSaved) roles.reload();
          }}
        />
      )}
    </>
  );
}

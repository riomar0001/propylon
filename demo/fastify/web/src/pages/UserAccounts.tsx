import { useState, type FormEvent } from 'react';
import type { RoleView, UserRow } from '../api.ts';
import { useChange, useData, useSession } from '../hooks.ts';
import { Dialog, Field, formatTime, PageHead, Pending, Refusal } from '../ui.tsx';

const DURATIONS = [
  { name: 'No end date', minutes: null },
  { name: '1 minute', minutes: 1 },
  { name: '1 day', minutes: 1440 },
  { name: '7 days', minutes: 10_080 },
] as const;

function NewUser({ roles, onClose }: { roles: readonly RoleView[]; onClose: (isSaved: boolean) => void }) {
  const { change, error, isBusy } = useChange();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles.find(({ isDefault }) => isDefault)?.id ?? '');

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await change('POST', 'users', { name, email, ...(roleId && { roleId }) })) onClose(true);
  }

  return (
    <Dialog title="New user account" onClose={() => onClose(false)}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Name">
          <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Email">
          <input
            required
            type="email"
            maxLength={80}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        {roles.length > 0 && (
          <Field label="Role">
            <select value={roleId} onChange={(event) => setRoleId(event.target.value)}>
              {roles.map(({ id, name: roleName, isDefault }) => (
                <option key={id} value={id}>
                  {roleName}
                  {isDefault ? ' (default)' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Refusal error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            Create account
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface ManageProps {
  readonly user: UserRow;
  readonly roles: readonly RoleView[];
  readonly onChanged: () => void;
  readonly onClose: () => void;
}

function ManageUser({ user, roles, onChanged, onClose }: ManageProps) {
  const { can } = useSession();
  const { change, error, isBusy } = useChange();
  const available = roles.filter(({ id }) => !user.roles.some((held) => held.id === id));
  const [chosenId, setChosenId] = useState('');
  const [duration, setDuration] = useState(0);
  const roleId = available.some(({ id }) => id === chosenId) ? chosenId : '';
  const isActive = user.status === 'active';

  async function run(method: string, path: string, body?: unknown) {
    if (await change(method, `users/${user.id}/${path}`, body)) onChanged();
  }

  function assign(event: FormEvent) {
    event.preventDefault();
    const minutes = DURATIONS[duration]?.minutes ?? null;
    const endsAt = minutes === null ? undefined : new Date(Date.now() + minutes * 60_000).toISOString();
    void run('POST', 'roles', { roleId, endsAt });
  }

  return (
    <Dialog title={user.name} onClose={onClose}>
      <p className="muted">{user.email}</p>
      <h3>Roles</h3>
      {!isActive && <p className="muted">Reactivate this account to see and change its roles.</p>}
      {isActive && user.roles.length === 0 && <p className="muted">This account has no role.</p>}
      <ul className="held">
        {user.roles.map(({ id, name, endsAt }) => (
          <li key={id}>
            <span>
              <b>{name}</b>
              <small>{endsAt ? `Ends ${formatTime(endsAt)}` : 'No end date'}</small>
            </span>
            {can('user-roles', 'delete') && (
              <button type="button" disabled={isBusy} onClick={() => void run('DELETE', `roles/${id}`)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {isActive && can('user-roles', 'create') && available.length > 0 && (
        <form className="inline" onSubmit={assign}>
          <Field label="Add a role">
            <select required value={roleId} onChange={(event) => setChosenId(event.target.value)}>
              <option value="" disabled>
                Choose a role
              </option>
              {available.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ends after">
            <select value={duration} onChange={(event) => setDuration(Number(event.target.value))}>
              {DURATIONS.map(({ name }, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" className="primary" disabled={isBusy}>
            Add role
          </button>
        </form>
      )}
      <Refusal error={error} />
      {can('users', 'edit') && (
        <div className="dialog-actions split">
          <p className="muted">
            {isActive ? 'Suspending closes this person’s access at once.' : 'Reactivating brings the same roles back.'}
          </p>
          <button
            type="button"
            className={isActive ? 'danger' : 'primary'}
            disabled={isBusy}
            onClick={() => void run('PUT', 'status', { status: isActive ? 'suspended' : 'active' })}
          >
            {isActive ? 'Suspend account' : 'Reactivate account'}
          </button>
        </div>
      )}
    </Dialog>
  );
}

export function UserAccounts() {
  const { can } = useSession();
  const users = useData<readonly UserRow[]>('users');
  const roles = useData<readonly RoleView[]>(can('roles', 'view') ? 'roles' : null);
  const [isCreating, setIsCreating] = useState(false);
  const [managedId, setManagedId] = useState<string | null>(null);
  const managed = users.data?.find(({ id }) => id === managedId);
  const canManage = can('users', 'edit') || can('user-roles', 'create') || can('user-roles', 'delete');

  return (
    <>
      <PageHead
        title="User Accounts"
        action={
          users.data &&
          can('users', 'create') && (
            <button type="button" className="primary" onClick={() => setIsCreating(true)}>
              New account
            </button>
          )
        }
      >
        Give people roles, add a role that ends by itself, or suspend an account.
      </PageHead>
      {!users.data && <Pending error={users.error} onRetry={users.reload} />}
      {users.data && (
        <table>
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Roles</th>
              <th scope="col">Status</th>
              {canManage && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {users.data.map((user) => (
              <tr key={user.id}>
                <th scope="row">
                  {user.name}
                  <small>{user.email}</small>
                </th>
                <td>
                  {user.status === 'suspended'
                    ? 'Access closed'
                    : user.roles.map(({ name, endsAt }) => name + (endsAt ? ' (temporary)' : '')).join(', ') ||
                      'No role'}
                </td>
                <td>
                  <span className={`status ${user.status}`}>{user.status === 'active' ? 'Active' : 'Suspended'}</span>
                </td>
                {canManage && (
                  <td className="row-actions">
                    <button type="button" onClick={() => setManagedId(user.id)}>
                      Manage<span className="sr-only"> {user.name}</span>
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isCreating && (
        <NewUser
          roles={roles.data ?? []}
          onClose={(isSaved) => {
            setIsCreating(false);
            if (isSaved) users.reload();
          }}
        />
      )}
      {managed && (
        <ManageUser
          user={managed}
          roles={roles.data ?? []}
          onChanged={users.reload}
          onClose={() => setManagedId(null)}
        />
      )}
    </>
  );
}

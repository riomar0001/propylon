import { useState, type FormEvent } from 'react';
import { useChange, useData, useSession } from '../hooks.ts';
import { PRODUCT_NAV } from '../nav.ts';
import type { Organization } from '../platform.ts';
import { Dialog, Field, formatTime, PageHead, Pending, Refusal } from '../ui.tsx';

const TRIAL_MINUTES = 2;
const isRunning = ({ endsAt }: { readonly endsAt: string | null }) =>
  endsAt === null || Date.parse(endsAt) > Date.now();
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

function NewOrganization({ onClose }: { onClose: (isSaved: boolean) => void }) {
  const { change, error, isBusy } = useChange();
  const [name, setName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [email, setEmail] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await change('POST', 'organizations', { name, adminName, email })) onClose(true);
  }

  return (
    <Dialog title="New organization" onClose={() => onClose(false)}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Organization name">
          <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="First administrator">
          <input required maxLength={80} value={adminName} onChange={(event) => setAdminName(event.target.value)} />
        </Field>
        <Field label="Administrator’s email">
          <input
            required
            type="email"
            maxLength={80}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <Refusal error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            Create organization
          </button>
        </div>
      </form>
    </Dialog>
  );
}

interface ManageProps {
  readonly organization: Organization;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}

function ManageOrganization({ organization, onChanged, onClose }: ManageProps) {
  const { can } = useSession();
  const { change, error, isBusy } = useChange();
  const { id, name, status, entitlements } = organization;
  const isActive = status === 'active';

  async function run(method: string, path: string, body?: unknown) {
    if (await change(method, `organizations/${id}/${path}`, body)) onChanged();
  }

  return (
    <Dialog title={name} onClose={onClose}>
      <h3>Plan</h3>
      <ul className="held">
        {PRODUCT_NAV.map(({ feature, name: featureName }) => {
          const current = entitlements?.find((entry) => entry.featureKey === feature && isRunning(entry));
          return (
            <li key={feature}>
              <span>
                <b>{featureName}</b>
                <small>
                  {!current && 'Not in the plan'}
                  {current &&
                    (current.endsAt ? `${current.origin}, ends ${formatTime(current.endsAt)}` : current.origin)}
                </small>
              </span>
              {current && can('entitlements', 'delete') && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void run('DELETE', `entitlements/${current.id}`)}
                >
                  Remove<span className="sr-only"> {featureName}</span>
                </button>
              )}
              {!current && can('entitlements', 'create') && (
                <span className="row-actions">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void run('POST', 'entitlements', {
                        feature,
                        origin: 'Trial',
                        period: { endsAt: minutesFromNow(TRIAL_MINUTES) },
                      })
                    }
                  >
                    Try {TRIAL_MINUTES} minutes<span className="sr-only"> of {featureName}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void run('POST', 'entitlements', { feature, origin: 'Added to the plan' })}
                  >
                    Add<span className="sr-only"> {featureName}</span>
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Refusal error={error} />
      {can('tenants', 'edit') && (
        <div className="dialog-actions split">
          <p className="muted">
            {isActive
              ? 'Suspending closes it for every member and keeps the data.'
              : 'Reactivating restores all access.'}
          </p>
          <button
            type="button"
            className={isActive ? 'danger' : 'primary'}
            disabled={isBusy}
            onClick={() => void run('PUT', 'status', { status: isActive ? 'suspended' : 'active' })}
          >
            {isActive ? 'Suspend organization' : 'Reactivate organization'}
          </button>
        </div>
      )}
    </Dialog>
  );
}

function RequestSupport({ organization, onClose }: { organization: Organization; onClose: () => void }) {
  const { change, error, isBusy } = useChange();
  const [reason, setReason] = useState('');
  const [roleName, setRoleName] = useState('Viewer');
  const [isSent, setIsSent] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const body = { roleName, reason, endsAt: minutesFromNow(60) };
    if (await change('POST', `organizations/${organization.id}/support-sessions`, body)) setIsSent(true);
  }

  if (isSent) {
    return (
      <Dialog title="Request sent" onClose={onClose}>
        <p>
          An administrator of {organization.name} has to approve it under Support Access. Then sign in again as the
          support agent, and {organization.name} is in the organization menu.
        </p>
        <div className="dialog-actions">
          <button type="button" className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Ask for access to ${organization.name}`} onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Reason, which the organization will see">
          <input required maxLength={80} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Field label="Role during the session">
          <select value={roleName} onChange={(event) => setRoleName(event.target.value)}>
            <option>Viewer</option>
            <option>Editor</option>
          </select>
        </Field>
        <Refusal error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            Ask for one hour
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function describePlan({ entitlements }: Organization): string {
  if (!entitlements) return 'Hidden from your role';
  const running = entitlements.filter(isRunning);
  const names = PRODUCT_NAV.filter(({ feature }) => running.some(({ featureKey }) => featureKey === feature));
  return names.map(({ name }) => name).join(', ') || 'No features';
}

export function Organizations() {
  const { can } = useSession();
  const { data, error, reload } = useData<readonly Organization[]>('organizations');
  const [isCreating, setIsCreating] = useState(false);
  const [open, setOpen] = useState<{ id: string; action: 'manage' | 'support' } | null>(null);
  const chosen = data?.find(({ id }) => id === open?.id);
  const canManage = can('tenants', 'edit');

  return (
    <>
      <PageHead
        title="Organizations"
        action={
          can('tenants', 'create') && (
            <button type="button" className="primary" onClick={() => setIsCreating(true)}>
              New organization
            </button>
          )
        }
      >
        Each organization is a tenant with its own accounts, roles, records and audit log. Your team manages plans here
        and cannot open the records.
      </PageHead>
      {!data && <Pending error={error} onRetry={reload} />}
      {data && (
        <table>
          <thead>
            <tr>
              <th scope="col">Organization</th>
              <th scope="col">Plan includes</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((organization) => (
              <tr key={organization.id}>
                <th scope="row">
                  {organization.name}
                  <small>{organization.id}</small>
                </th>
                <td>{describePlan(organization)}</td>
                <td>
                  <span className={`status ${organization.status}`}>
                    {organization.status === 'active' ? 'Active' : 'Suspended'}
                  </span>
                </td>
                <td className="row-actions">
                  {canManage ? (
                    <button type="button" onClick={() => setOpen({ id: organization.id, action: 'manage' })}>
                      Manage<span className="sr-only"> {organization.name}</span>
                    </button>
                  ) : (
                    can('support-access', 'create') && (
                      <button type="button" onClick={() => setOpen({ id: organization.id, action: 'support' })}>
                        Ask for access<span className="sr-only"> to {organization.name}</span>
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isCreating && (
        <NewOrganization
          onClose={(isSaved) => {
            setIsCreating(false);
            if (isSaved) reload();
          }}
        />
      )}
      {chosen && open?.action === 'manage' && (
        <ManageOrganization organization={chosen} onChanged={reload} onClose={() => setOpen(null)} />
      )}
      {chosen && open?.action === 'support' && <RequestSupport organization={chosen} onClose={() => setOpen(null)} />}
    </>
  );
}

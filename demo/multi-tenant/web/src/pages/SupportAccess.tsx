import type { RoleView } from '../api.ts';
import { useChange, useData, useSession } from '../hooks.ts';
import type { SupportSessionRecord } from '../platform.ts';
import { formatTime, PageHead, Pending, Refusal } from '../ui.tsx';

function stateOf({ status, endsAt }: SupportSessionRecord): 'Waiting for you' | 'Active' | 'Ended' {
  if (status === 'ended' || Date.parse(endsAt) <= Date.now()) return 'Ended';
  return status === 'pending' ? 'Waiting for you' : 'Active';
}

export function SupportAccess() {
  const { workspace } = useSession();
  const { data, error, reload } = useData<readonly SupportSessionRecord[]>('support-sessions');
  const roles = useData<readonly RoleView[]>('roles');
  const { change, error: refusal, isBusy } = useChange();

  async function run(id: string, action: 'approve' | 'end') {
    await change('POST', `support-sessions/${id}/${action}`);
    reload();
  }

  return (
    <>
      <PageHead title="Support Access">
        The platform team cannot open {workspace.name} unless you approve it. A session has one role and ends by itself.
      </PageHead>
      <Refusal error={refusal} />
      {!data && <Pending error={error} onRetry={reload} />}
      {data?.length === 0 && (
        <div className="empty">
          <h2>No requests</h2>
          <p>To see one, sign in as the platform support agent and ask for access to {workspace.name}.</p>
        </div>
      )}
      {data && data.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((session) => {
              const state = stateOf(session);
              return (
                <tr key={session.id}>
                  <th scope="row">
                    {session.reason}
                    <small>
                      {session.staffId}, until {formatTime(session.endsAt)}
                    </small>
                  </th>
                  <td>{roles.data?.find(({ id }) => id === session.roleId)?.name ?? 'Unknown role'}</td>
                  <td>{state}</td>
                  <td className="row-actions">
                    {state === 'Waiting for you' && (
                      <button
                        type="button"
                        className="primary"
                        disabled={isBusy}
                        onClick={() => void run(session.id, 'approve')}
                      >
                        Approve
                      </button>
                    )}
                    {state !== 'Ended' && (
                      <button type="button" disabled={isBusy} onClick={() => void run(session.id, 'end')}>
                        {state === 'Active' ? 'End session' : 'Refuse'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import { request, type ApiError, type AuditEntry, type AuditPage, type RoleView, type UserRow } from '../api.ts';
import { toApiError, useData, useSession } from '../hooks.ts';
import { PRODUCT_NAV } from '../nav.ts';
import { formatTime, PageHead, Pending, Refusal } from '../ui.tsx';

const LABELS: Record<string, string> = {
  create_user: 'Created account',
  suspend_user: 'Suspended account',
  reactivate_user: 'Reactivated account',
  assign_role: 'Gave a role to',
  revoke_role: 'Removed a role from',
  create_role: 'Created role',
  update_role: 'Edited role',
  delete_role: 'Deleted role',
  set_feature_status: 'Changed feature',
  set_owner: 'Set the owner',
};

const fieldOf = (value: unknown, field: string): string | undefined => {
  const found = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[field] : undefined;
  return typeof found === 'string' ? found : undefined;
};

/** The log stores IDs. Names come from the lists that this account may read. */
function useNames() {
  const { can, person } = useSession();
  const users = useData<readonly UserRow[]>(can('users', 'view') ? 'users' : null);
  const roles = useData<readonly RoleView[]>(can('roles', 'view') ? 'roles' : null);
  return useMemo(() => {
    const names = new Map<string, string>([
      ['setup', 'Setup script'],
      [person.id, person.name],
      ...PRODUCT_NAV.map(({ feature, name }) => [feature, name] as const),
    ]);
    for (const { id, name } of [...(users.data ?? []), ...(roles.data ?? [])]) names.set(id, name);
    return names;
  }, [users.data, roles.data, person]);
}

export function ChangeList({ entries }: { entries: readonly AuditEntry[] }) {
  const names = useNames();
  return (
    <ol className="changes">
      {entries.map(({ id, at, actorId, operation, target, before, after }) => {
        const name = names.get(target.id) ?? fieldOf(after, 'name') ?? fieldOf(before, 'name') ?? target.id;
        const roleId = fieldOf(after, 'roleId') ?? fieldOf(before, 'roleId');
        const status = operation === 'set_feature_status' ? fieldOf(after, 'status') : undefined;
        return (
          <li key={id}>
            <div>
              <p>
                {LABELS[operation] ?? operation.replaceAll('_', ' ')} <b>{name}</b>
                {status && ` to ${status}`}
                {roleId && `: ${names.get(roleId) ?? 'a deleted role'}`}
              </p>
              <small>
                {names.get(actorId) ?? actorId}, <time dateTime={at}>{formatTime(at)}</time>
              </small>
            </div>
            <details>
              <summary>Details</summary>
              <pre>{JSON.stringify({ operation, target, before, after }, null, 2)}</pre>
            </details>
          </li>
        );
      })}
    </ol>
  );
}

export function AuditLogs() {
  const { data, error, reload } = useData<AuditPage>('audit-logs');
  const [older, setOlder] = useState<readonly AuditPage[]>([]);
  const [refusal, setRefusal] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const pages = data ? [data, ...older] : [];
  const next = pages.at(-1)?.nextBeforeSequence ?? null;

  async function loadOlder() {
    setIsLoading(true);
    try {
      const page = await request<AuditPage>('GET', `audit-logs?before=${next}`);
      setOlder([...older, page]);
      setRefusal(null);
    } catch (cause) {
      setRefusal(toApiError(cause));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <PageHead title="Audit Logs">
        Propylon records who changed access and when, in the same step as the change. Newest first.
      </PageHead>
      {data ? (
        <ChangeList entries={pages.flatMap(({ entries }) => entries)} />
      ) : (
        <Pending error={error} onRetry={reload} />
      )}
      <Refusal error={refusal} />
      {next !== null && (
        <button type="button" className="more" disabled={isLoading} onClick={() => void loadOlder()}>
          Load older changes
        </button>
      )}
    </>
  );
}

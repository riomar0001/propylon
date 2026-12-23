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
  create_tenant: 'Created organization',
  set_tenant_status: 'Changed organization',
  grant_entitlement: 'Added to a plan:',
  revoke_entitlement: 'Removed from a plan:',
  update_platform_feature: 'Changed the release of',
  request_support_session: 'Asked for support access:',
  approve_support_session: 'Approved support access:',
  end_support_session: 'Ended support session',
};

const STATUS_CHANGES = new Set(['set_feature_status', 'set_tenant_status', 'update_platform_feature']);

const fieldOf = (value: unknown, field: string): string | undefined => {
  const found = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[field] : undefined;
  return typeof found === 'string' ? found : undefined;
};

/** The log stores IDs. Names come from the lists that this account may read. */
function useNames() {
  const { can, person, workspace } = useSession();
  const isTenant = !workspace.isPlatform;
  const users = useData<readonly UserRow[]>(isTenant && can('users', 'view') ? 'users' : null);
  const roles = useData<readonly RoleView[]>(isTenant && can('roles', 'view') ? 'roles' : null);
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
  const { workspace } = useSession();
  return (
    <ol className="changes">
      {entries.map(({ id, at, actorId, operation, target, before, after }) => {
        // An entitlement is known by its feature, and a support session by the person who has it.
        const subject =
          fieldOf(after, 'feature') ?? fieldOf(before, 'feature') ?? fieldOf(after, 'staffId') ?? target.id;
        const name = names.get(subject) ?? fieldOf(after, 'name') ?? fieldOf(before, 'name') ?? subject;
        // The platform team cannot read the roles of an organization.
        const roleId = workspace.isPlatform ? undefined : (fieldOf(after, 'roleId') ?? fieldOf(before, 'roleId'));
        const status = STATUS_CHANGES.has(operation) ? fieldOf(after, 'status') : undefined;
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
  const { workspace } = useSession();
  const { data, error, reload } = useData<AuditPage>('audit-logs');
  const [older, setOlder] = useState<readonly AuditPage[]>([]);
  const [refusal, setRefusal] = useState<ApiError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const pages = data ? [data, ...older] : [];
  const next = pages.at(-1)?.nextBeforeSequence ?? null;

  async function loadOlder() {
    setIsLoading(true);
    try {
      const page = await request<AuditPage>('GET', `${workspace.base}audit-logs?before=${next}`);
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
        {workspace.isPlatform
          ? 'Changes that your own team made on the platform. Each organization has a separate log. Newest first.'
          : `Who changed access in ${workspace.name}, including your platform team. Newest first.`}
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

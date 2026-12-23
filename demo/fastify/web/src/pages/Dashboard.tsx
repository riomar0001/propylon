import { Check, Minus } from 'lucide-react';
import type { AuditPage } from '../api.ts';
import { useData, useSession } from '../hooks.ts';
import { ACCESS_NAV, PRODUCT_NAV } from '../nav.ts';
import { PageHead, Pending } from '../ui.tsx';
import { ChangeList } from './AuditLogs.tsx';

const ACTIONS = ['view', 'create', 'edit', 'delete'];

export function Dashboard() {
  const { access, person, can } = useSession();
  const canReadLog = can('audit-log', 'view');
  const log = useData<AuditPage>(canReadLog ? 'audit-logs' : null);
  const roles = access.roles.map(({ name }) => name).join(' and ');

  return (
    <>
      <PageHead title="Dashboard">
        {roles
          ? `${person.name} has the ${roles} role. This is what the account can do right now.`
          : `${person.name} has no role, so every feature is closed to this account.`}
      </PageHead>
      <div className="columns">
        <section aria-labelledby="access-title">
          <h2 id="access-title">Your access</h2>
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
              {PRODUCT_NAV.map(({ feature, name, icon: Icon, tone }) => (
                <tr key={feature} className={can(feature, 'view') ? '' : 'closed'}>
                  <th scope="row">
                    <span className="with-icon">
                      <Icon className={`tone-${tone}`} size={18} aria-hidden />
                      {can(feature, 'view') ? <a href={`#/${feature}`}>{name}</a> : name}
                    </span>
                  </th>
                  {ACTIONS.map((action) => (
                    <td key={action}>
                      {can(feature, action) ? (
                        <Check className="tone-green" size={18} aria-label="Allowed" />
                      ) : (
                        <Minus className="tone-none" size={18} aria-label="Not allowed" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            An action needs two things: a feature that is open, and a role with the permission. Reports starts as
            internal, so only a System Admin sees it.
          </p>
        </section>
        {canReadLog && (
          <section aria-labelledby="changes-title">
            <div className="section-head">
              <h2 id="changes-title">Latest access changes</h2>
              <a href="#/audit-logs">All audit logs</a>
            </div>
            {log.data ? (
              <ChangeList entries={log.data.entries.slice(0, 6)} />
            ) : (
              <Pending error={log.error} onRetry={log.reload} />
            )}
          </section>
        )}
        {!canReadLog && !ACCESS_NAV.some(({ feature }) => can(feature, 'view')) && (
          <section aria-labelledby="more-title">
            <h2 id="more-title">Want to change this?</h2>
            <p>Sign out and choose the Administrator account. It can edit roles, open features and suspend accounts.</p>
          </section>
        )}
      </div>
    </>
  );
}

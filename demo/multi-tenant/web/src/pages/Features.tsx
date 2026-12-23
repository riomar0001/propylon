import type { FeatureView } from '../api.ts';
import { useChange, useData, useSession } from '../hooks.ts';
import { PRODUCT_NAV } from '../nav.ts';
import { PageHead, Pending, Refusal } from '../ui.tsx';

const STATES = [
  { status: 'on', name: 'On', result: 'Open to every role with the permission' },
  { status: 'internal', name: 'Internal', result: 'Open to Tenant Admins only' },
  { status: 'off', name: 'Off', result: 'Closed to everyone, including Tenant Admins' },
] as const;

export function Features() {
  const { can, workspace } = useSession();
  const { data, error, reload } = useData<readonly FeatureView[]>('features');
  const { change, error: refusal, isBusy } = useChange();
  const canEdit = can('features', 'edit');
  const product = PRODUCT_NAV.flatMap((item) => {
    const feature = data?.find(({ key }) => key === item.feature);
    return feature ? [{ ...item, view: feature }] : [];
  });
  const core = data?.filter(({ isCore }) => isCore) ?? [];

  async function setStatus({ key, version }: FeatureView, status: string) {
    await change('PUT', `features/${key}`, { status, expectedVersion: version });
    // Also after a refusal: another administrator may have changed the feature first.
    reload();
  }

  return (
    <>
      <PageHead title="Features">
        Open or close a feature for {workspace.name} only. The platform team decides which features the plan includes.
      </PageHead>
      <Refusal error={refusal} />
      {!data && <Pending error={error} onRetry={reload} />}
      {data && (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {product.map(({ view, icon: Icon, tone }) => (
                <tr key={view.key}>
                  <th scope="row">
                    <span className="with-icon">
                      <Icon className={`tone-${tone}`} size={18} aria-hidden />
                      <span>
                        {view.name}
                        <small>
                          {view.available
                            ? STATES.find(({ status }) => status === view.status)?.result
                            : 'Not in your plan. Your setting applies when the plan includes it.'}
                        </small>
                      </span>
                    </span>
                  </th>
                  <td>
                    <fieldset className="gate" disabled={!canEdit || isBusy}>
                      <legend className="sr-only">State of {view.name}</legend>
                      {STATES.map(({ status, name }) => (
                        <label key={status}>
                          <input
                            type="radio"
                            name={`state-${view.key}`}
                            checked={view.status === status}
                            onChange={() => void setStatus(view, status)}
                          />
                          <span>{name}</span>
                        </label>
                      ))}
                    </fieldset>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            {core.map(({ name }) => name).join(', ')} are built into Propylon. They stay on, so an administrator can
            always manage access.
          </p>
        </>
      )}
    </>
  );
}

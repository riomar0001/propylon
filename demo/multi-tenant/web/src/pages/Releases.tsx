import { useChange, useData, useSession } from '../hooks.ts';
import { PRODUCT_NAV } from '../nav.ts';
import type { Organization, Release } from '../platform.ts';
import { PageHead, Pending, Refusal } from '../ui.tsx';

const STATES = [
  { status: 'on', name: 'On', result: 'Ready for every plan that includes it' },
  { status: 'internal', name: 'Preview', result: 'Only for the organizations you select' },
  { status: 'off', name: 'Off', result: 'Closed in every organization' },
] as const;

export function Releases() {
  const { can } = useSession();
  const { data, error, reload } = useData<readonly Release[]>('releases');
  const organizations = useData<readonly Organization[]>('organizations');
  const { change, error: refusal, isBusy } = useChange();
  const isLocked = !can('platform-features', 'edit') || isBusy;

  async function update({ key, version }: Release, fields: object) {
    await change('PUT', `releases/${key}`, { ...fields, expectedVersion: version });
    // Also after a refusal: a colleague may have changed the release first.
    reload();
  }

  return (
    <>
      <PageHead title="Releases">
        Release a feature to every organization, or preview it with a few. A plan still has to include the feature.
      </PageHead>
      <Refusal error={refusal} />
      {!data && <Pending error={error} onRetry={reload} />}
      {data && (
        <table>
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col">Release</th>
            </tr>
          </thead>
          <tbody>
            {PRODUCT_NAV.map(({ feature, icon: Icon, tone }) => {
              const release = data.find(({ key }) => key === feature);
              if (!release) return null;
              const previews = release.previewTenants;
              return (
                <tr key={feature}>
                  <th scope="row">
                    <span className="with-icon">
                      <Icon className={`tone-${tone}`} size={18} aria-hidden />
                      <span>
                        {release.name}
                        <small>{STATES.find(({ status }) => status === release.status)?.result}</small>
                      </span>
                    </span>
                  </th>
                  <td>
                    <fieldset className="gate" disabled={isLocked}>
                      <legend className="sr-only">Release of {release.name}</legend>
                      {STATES.map(({ status, name }) => (
                        <label key={status}>
                          <input
                            type="radio"
                            name={`release-${feature}`}
                            checked={release.status === status}
                            onChange={() => void update(release, { status })}
                          />
                          <span>{name}</span>
                        </label>
                      ))}
                    </fieldset>
                    {release.status === 'internal' && (
                      <fieldset className="previews" disabled={isLocked}>
                        <legend className="sr-only">Organizations that preview {release.name}</legend>
                        {organizations.data?.map(({ id, name }) => (
                          <label key={id} className="check">
                            <input
                              type="checkbox"
                              checked={previews.includes(id)}
                              onChange={() =>
                                void update(release, {
                                  previewTenants: previews.includes(id)
                                    ? previews.filter((preview) => preview !== id)
                                    : [...previews, id],
                                })
                              }
                            />
                            {name}
                          </label>
                        ))}
                      </fieldset>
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

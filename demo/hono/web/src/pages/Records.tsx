import { useState, type FormEvent } from 'react';
import type { Item } from '../api.ts';
import { useChange, useData, useSession } from '../hooks.ts';
import type { PRODUCT_NAV } from '../nav.ts';
import { ConfirmButton, Dialog, Field, PageHead, Pending, Refusal } from '../ui.tsx';

type RecordPage = (typeof PRODUCT_NAV)[number];

function Editor({ page, item, onClose }: { page: RecordPage; item: Item | null; onClose: (isSaved: boolean) => void }) {
  const { change, error, isBusy } = useChange();
  const [name, setName] = useState(item?.name ?? '');
  const [detail, setDetail] = useState(item?.detail ?? '');

  async function save(event: FormEvent) {
    event.preventDefault();
    const path = item ? `${page.path}/${item.id}` : page.path;
    if (await change(item ? 'PUT' : 'POST', path, { name, detail })) onClose(true);
  }

  return (
    <Dialog title={item ? `Edit ${page.single}` : `New ${page.single}`} onClose={() => onClose(false)}>
      <form onSubmit={(event) => void save(event)}>
        <Field label="Name">
          <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={page.detail}>
          <input required maxLength={80} value={detail} onChange={(event) => setDetail(event.target.value)} />
        </Field>
        <Refusal error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            {item ? 'Save changes' : `Create ${page.single}`}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Records({ page }: { page: RecordPage }) {
  const { can } = useSession();
  const { data, error, reload } = useData<readonly Item[]>(page.path);
  const { change, error: refusal, isBusy } = useChange();
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const canEdit = can(page.feature, 'edit');
  const canDelete = can(page.feature, 'delete');

  async function remove(item: Item) {
    if (await change('DELETE', `${page.path}/${item.id}`)) reload();
  }

  return (
    <>
      <PageHead
        title={page.name}
        action={
          data &&
          can(page.feature, 'create') && (
            <button type="button" className="primary" onClick={() => setEditing('new')}>
              New {page.single}
            </button>
          )
        }
      >
        Buttons appear only for actions this account may take. The server checks each one again.
      </PageHead>
      <Refusal error={refusal} />
      {!data && <Pending error={error} onRetry={reload} />}
      {data?.length === 0 && (
        <div className="empty">
          <h2>No {page.name.toLowerCase()} yet</h2>
          <p>An account with the create permission can add the first one.</p>
        </div>
      )}
      {data && data.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">{page.detail}</th>
              {(canEdit || canDelete) && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {data.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.name}</th>
                <td>{item.detail}</td>
                {(canEdit || canDelete) && (
                  <td className="row-actions">
                    {canEdit && (
                      <button type="button" onClick={() => setEditing(item)}>
                        Edit
                      </button>
                    )}
                    {canDelete && (
                      <ConfirmButton
                        label="Delete"
                        confirmLabel="Confirm delete"
                        disabled={isBusy}
                        onConfirm={() => void remove(item)}
                      />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && (
        <Editor
          page={page}
          item={editing === 'new' ? null : editing}
          onClose={(isSaved) => {
            setEditing(null);
            if (isSaved) reload();
          }}
        />
      )}
    </>
  );
}

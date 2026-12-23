import { createAccessView } from 'propylon/client';
import { useEffect, useState } from 'react';
import { BACKENDS, type BackendKey } from '../../shared/backends.ts';
import {
  call,
  isOk,
  PEOPLE,
  Unreachable,
  type Answer,
  type FeatureView,
  type Invoice,
  type MyAccess,
  type Person,
} from './api.ts';
import { Choice } from './Choice.tsx';
import { SOURCES } from './sources.ts';
import { Verdict } from './Verdict.tsx';

const ADMIN = PEOPLE[0];
const GATES = [
  { key: 'on', name: 'On', note: 'Roles decide' },
  { key: 'internal', name: 'Internal', note: 'Admins only' },
  { key: 'off', name: 'Off', note: 'Nobody' },
] as const;
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

interface Loaded {
  readonly gate: FeatureView;
  readonly access: MyAccess | null;
  /** `null` when the server refused to list them. */
  readonly invoices: readonly Invoice[] | null;
  readonly list: Answer;
}

async function load(backend: BackendKey, person: Person): Promise<Loaded> {
  const [gate, access, list] = await Promise.all([
    call(backend, ADMIN, 'GET', '/feature'),
    call(backend, person, 'GET', '/me'),
    call(backend, person, 'GET', '/invoices'),
  ]);
  if (!isOk(gate)) throw new Unreachable('The feature gate could not be read');
  return {
    gate: gate.body as FeatureView,
    access: isOk(access) ? (access.body as MyAccess) : null,
    invoices: isOk(list) ? (list.body as Invoice[]) : null,
    list,
  };
}

export function App() {
  const [backendKey, setBackendKey] = useState<BackendKey>('express');
  const [personKey, setPersonKey] = useState<Person['key']>('editor');
  const [data, setData] = useState<Loaded | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hideDenied, setHideDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const backend = BACKENDS.find(({ key }) => key === backendKey)!;
  const person = PEOPLE.find(({ key }) => key === personKey)!;

  useEffect(() => {
    let isCurrent = true;
    setBusy(true);
    setFailed(false);
    load(backendKey, person)
      .then((loaded) => {
        if (!isCurrent) return;
        setData(loaded);
        setAnswer(loaded.list);
      })
      .catch((error: unknown) => {
        if (!isCurrent) return;
        console.error(error);
        setData(null);
        setFailed(true);
      })
      .finally(() => {
        if (isCurrent) setBusy(false);
      });
    return () => {
      isCurrent = false;
    };
  }, [backendKey, person, attempt]);

  /** Sends one request, then reloads the page data. `keepAnswer` leaves the reply to this request on screen. */
  async function send(as: Person, method: string, path: string, body?: unknown, keepAnswer = true) {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await call(backendKey, as, method, path, body);
      const loaded = await load(backendKey, person);
      setData(loaded);
      setAnswer(keepAnswer || !isOk(reply) ? reply : loaded.list);
    } catch (error) {
      console.error(error);
      setData(null);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const act = (method: string, path: string) => void send(person, method, path);
  const setGate = (status: string) =>
    void send(ADMIN, 'PUT', '/feature', { status, expectedVersion: data?.gate.version }, false);

  const view = data?.access ? createAccessView(data.access) : null;
  const can = (action: string) => view?.can('invoices', action) ?? false;

  function actionButton(action: string, label: string, method: string, path: string) {
    const isAllowed = can(action);
    if (!isAllowed && hideDenied) return null;
    return (
      <button
        type="button"
        className={isAllowed ? 'action' : 'action denied'}
        disabled={busy}
        onClick={() => act(method, path)}
      >
        {label}
        {!isAllowed && <span className="sr-only"> (the server will refuse this)</span>}
      </button>
    );
  }

  return (
    <div className="shell">
      <header>
        <a className="brand" href="https://github.com/riomar0001/propylon">
          <img src="/favicon.svg" alt="" width="26" height="26" />
          Propylon
        </a>
        <h1>One set of rules, five servers</h1>
        <p>
          Change the server, the account or the feature gate, then try an action. Every answer comes from the server.
        </p>
      </header>

      <div className="controls">
        <Choice legend="Server" options={BACKENDS} value={backendKey} onChange={setBackendKey} />
        <Choice legend="Signed in as" options={PEOPLE} value={personKey} onChange={setPersonKey} />
        <Choice
          legend="Invoices feature gate"
          options={GATES}
          value={data?.gate.status}
          disabled={!data || busy}
          onChange={setGate}
        />
      </div>

      <main aria-busy={busy}>
        <section className="panel invoices" aria-labelledby="invoices-title">
          <div className="panel-head">
            <h2 id="invoices-title">Invoices</h2>
            {data?.invoices && actionButton('create', 'New invoice', 'POST', '/invoices')}
          </div>

          {failed && (
            <div className="empty">
              <h3>{backend.name} is not answering</h3>
              <p>It may still be starting. Check the terminal that runs npm run dev, then try again.</p>
              <button type="button" className="action" onClick={() => setAttempt(attempt + 1)}>
                Try again
              </button>
            </div>
          )}
          {!failed && !data && <p className="empty">Loading invoices…</p>}
          {data && !data.invoices && (
            <div className="empty">
              <h3>No invoices to show</h3>
              <p>The server refused the list, so no invoice data reached the browser.</p>
            </div>
          )}
          {data?.invoices?.length === 0 && (
            <div className="empty">
              <h3>Every invoice is deleted</h3>
              <p>Create one as the Editor or the System Admin.</p>
            </div>
          )}
          {data?.invoices && data.invoices.length > 0 && (
            <ul>
              {data.invoices.map(({ id, customer, total, paid }) => (
                <li key={id}>
                  <span className="customer">
                    <b>{customer}</b>
                    <span>
                      #{id}, {paid ? 'paid' : 'unpaid'}
                    </span>
                  </span>
                  <span className="total">{money.format(total)}</span>
                  <span className="actions">
                    {!paid && actionButton('edit', 'Mark paid', 'PATCH', `/invoices/${id}`)}
                    {actionButton('delete', 'Delete', 'DELETE', `/invoices/${id}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <label className="hide">
            <input type="checkbox" checked={hideDenied} onChange={(event) => setHideDenied(event.target.checked)} />
            Hide actions this account can’t take
          </label>
          <p className="hint">Dashed actions are not permitted. Try one to see the server refuse it.</p>
        </section>

        <Verdict answer={failed ? null : answer} gate={data?.gate.status ?? null} person={person} />
      </main>

      <section className="source" aria-labelledby="source-title">
        <h2 id="source-title">How {backend.name} enforces it</h2>
        <p>
          These are the files that are running. The rules live in shared/access.ts and never change between servers.
        </p>
        {SOURCES[backendKey].map(({ file, code }) => (
          <figure key={file} className="panel">
            <figcaption>{file}</figcaption>
            <pre tabIndex={0} aria-label={file}>
              <code>{code}</code>
            </pre>
          </figure>
        ))}
      </section>
    </div>
  );
}

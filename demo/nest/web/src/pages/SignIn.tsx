import { useCallback, useEffect, useState } from 'react';
import { FRAMEWORK } from '../../../demo.ts';
import { request, session, type ApiError, type Person } from '../api.ts';
import { toApiError } from '../hooks.ts';
import { Refusal } from '../ui.tsx';

export function SignIn({ loadError, onSignedIn }: { loadError: ApiError | null; onSignedIn: () => Promise<void> }) {
  const [accounts, setAccounts] = useState<readonly Person[] | null>(null);
  const [error, setError] = useState<ApiError | null>(loadError);
  const [isBusy, setIsBusy] = useState(false);

  const load = useCallback(() => {
    request<readonly Person[]>('GET', 'accounts').then(
      (people) => {
        setAccounts(people);
        setError(null);
      },
      (cause: unknown) => setError(toApiError(cause)),
    );
  }, []);
  useEffect(load, [load]);

  async function signIn(userId: string) {
    setIsBusy(true);
    try {
      const { token } = await request<{ token: string }>('POST', 'sign-in', { userId });
      session.save(token);
      await onSignedIn();
    } catch (cause) {
      setError(toApiError(cause));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <main className="sign-in">
      <img src="/favicon.svg" alt="" width="40" height="40" />
      <h1>Propylon on {FRAMEWORK}</h1>
      <p>Choose an account to see what it can do. This demo has no passwords.</p>
      <Refusal error={error} />
      {!accounts && error && (
        <button type="button" onClick={load}>
          Try again
        </button>
      )}
      {!accounts && !error && <p>Loading accounts…</p>}
      <ul>
        {accounts?.map(({ id, name, email }) => (
          <li key={id}>
            <button type="button" disabled={isBusy} onClick={() => void signIn(id)}>
              <b>{name}</b>
              <small>{email}</small>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

import { createAccessView } from 'propylon/client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, request, type Profile } from './api.ts';

export interface SessionValue extends Profile {
  /** Loads the profile again, because a change to a role or a feature can change what this account may do. */
  readonly refresh: () => Promise<void>;
  readonly signOut: () => void;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a signed-in account');
  // Only for showing and hiding controls. The server checks every request again.
  const view = createAccessView(value.access);
  return { ...value, can: (feature: string, action: string) => view.can(feature, action) };
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  throw error;
}

/** Loads one path. `null` skips it. */
export function useData<T>(path: string | null) {
  const { signOut } = useSession();
  const [state, setState] = useState<{ path: string; data?: T; error?: ApiError } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (path === null) return;
    let isCurrent = true;
    request<T>('GET', path)
      .then((data) => {
        if (isCurrent) setState({ path, data });
      })
      .catch((cause: unknown) => {
        if (!isCurrent) return;
        const error = toApiError(cause);
        if (error.status === 401) signOut();
        else setState({ path, error });
      });
    return () => {
      isCurrent = false;
    };
  }, [path, version, signOut]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const current = state?.path === path ? state : null;
  return { data: current?.data, error: current?.error, reload };
}

/** Runs one change at a time and keeps the refusal of the server. */
export function useChange() {
  const { refresh, signOut } = useSession();
  const [error, setError] = useState<ApiError | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function change(method: string, path: string, body?: unknown): Promise<boolean> {
    if (isBusy) return false;
    setIsBusy(true);
    setError(null);
    try {
      await request(method, path, body);
      await refresh();
      return true;
    } catch (cause) {
      const refusal = toApiError(cause);
      if (refusal.status === 401) signOut();
      else setError(refusal);
      return false;
    } finally {
      setIsBusy(false);
    }
  }
  return { change, error, isBusy };
}

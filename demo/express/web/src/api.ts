import type { FeatureView, MyAccess, RoleView } from 'propylon/client';
import type { Item, Person, UserRow } from '../../server/store.ts';

export type { FeatureView, Item, MyAccess, Person, RoleView, UserRow };

export interface Profile {
  readonly person: Person;
  readonly access: MyAccess;
}

export interface AuditEntry {
  readonly id: string;
  readonly at: string;
  readonly actorId: string;
  readonly operation: string;
  readonly target: { readonly type: string; readonly id: string };
  readonly before: unknown;
  readonly after: unknown;
}

export interface AuditPage {
  readonly entries: readonly AuditEntry[];
  readonly nextBeforeSequence: number | null;
}

/** The server refused the request, or did not answer. `status` is 0 without an answer. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'propylon-demo-session';
export const session = {
  read: () => sessionStorage.getItem(TOKEN_KEY),
  save: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

const NO_ANSWER = 'The server is not answering. It may still be starting. Check the terminal, then try again.';

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = new Headers();
  const token = session.read();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('content-type', 'application/json');

  let response: Response;
  let reply: unknown;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    reply = await response.json();
  } catch (cause) {
    console.error(cause);
    throw new ApiError(0, 'NO_ANSWER', NO_ANSWER);
  }
  if (response.ok) return reply as T;
  const { code = 'UNKNOWN', message = 'The server refused the request.' } = (reply ?? {}) as Partial<ApiError>;
  throw new ApiError(response.status, code, message);
}

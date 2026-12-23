import type { FeatureView, MyAccess } from 'propylon/client';
import type { Invoice } from '../../shared/app.ts';
import type { BackendKey } from '../../shared/backends.ts';

export type { FeatureView, Invoice, MyAccess };

export const PEOPLE = [
  { key: 'admin', name: 'System Admin', note: 'Every action', session: 'admin-session' },
  { key: 'editor', name: 'Editor', note: 'View, create, edit', session: 'editor-session' },
  { key: 'viewer', name: 'Viewer', note: 'View only', session: 'viewer-session' },
  { key: 'nobody', name: 'Signed out', note: 'No session', session: null },
] as const;

export type Person = (typeof PEOPLE)[number];

export interface Answer {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly body: unknown;
}

/** The server is not running or did not answer with JSON. */
export class Unreachable extends Error {}

export async function call(
  backend: BackendKey,
  person: Person,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> {
  const headers = new Headers();
  if (person.session) headers.set('session', person.session);
  if (body !== undefined) headers.set('content-type', 'application/json');
  try {
    const response = await fetch(`/api/${backend}${path}`, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    return { method, path, status: response.status, body: await response.json() };
  } catch (error) {
    throw new Unreachable(`${method} ${path} got no answer`, { cause: error });
  }
}

export const isOk = ({ status }: Answer) => status >= 200 && status < 300;

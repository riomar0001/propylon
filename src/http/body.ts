import { Rejection } from '../errors.js';
import type { TenantId } from '../core/parse.js';

const TENANT_FIELDS = ['tenantId', 'tenant_id'];

export class BodyTooLarge extends Error {
  override readonly name = 'BodyTooLarge';
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    // Not JSON, so it has no fields. The handler decides whether that is a mistake.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function tenantValues(body: unknown): readonly unknown[] {
  if (typeof body === 'string') return tenantValues(readJson(body));
  if (body instanceof Uint8Array) return tenantValues(readJson(new TextDecoder().decode(body)));
  if (body instanceof FormData || body instanceof URLSearchParams) {
    return TENANT_FIELDS.flatMap((field) => body.getAll(field) as unknown[]);
  }
  if (Array.isArray(body)) return body.flatMap((item) => (typeof item === 'object' ? tenantValues(item) : []));
  if (typeof body !== 'object' || body === null) return [];
  const record = body as Record<string, unknown>;
  return TENANT_FIELDS.filter((field) => Object.hasOwn(record, field)).map((field) => record[field]);
}

/**
 * Refuses a body that names another tenant in a top-level `tenantId` or `tenant_id` (MT-3). The guards call it for you,
 * except with `bodyCheck: 'manual'`.
 */
export function assertBodyTenant(body: unknown, tenantId: TenantId): void {
  const isForeign = tenantValues(body).some((value) => value !== undefined && value !== tenantId);
  if (isForeign) throw new Rejection('INVALID_INPUT', { field: 'tenantId' });
}

async function readCapped(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      // Not awaited: a cloned body finishes cancelling only when its twin does. The answer is already decided.
      void reader.cancel().catch(() => {});
      throw new BodyTooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Reads a copy, so that the handler can still read the body. */
export async function assertRequestTenant(request: Request, tenantId: TenantId, maxBytes: number): Promise<void> {
  if (request.body === null) return;
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) throw new BodyTooLarge();
  const { body } = request.clone();
  if (body === null) return;
  const bytes = await readCapped(body, maxBytes);
  const type = request.headers.get('content-type') ?? '';

  if (/^\s*(multipart\/form-data|application\/x-www-form-urlencoded)\b/i.test(type)) {
    const form = await new Response(bytes, { headers: { 'content-type': type } }).formData().catch(() => {
      throw new Rejection('INVALID_INPUT', { field: 'body' });
    });
    assertBodyTenant(form, tenantId);
  }
  // Handlers often call `request.json()` whatever the type says, so the type is not trusted here.
  assertBodyTenant(bytes, tenantId);
}

import { bearerToken } from './bearer.js';

interface SupabaseAuth {
  getUser(token: string): Promise<{
    data: { user: { id: string } | null };
    error: { status?: number | undefined } | null;
  }>;
}

/** Verify an Authorization header with the server's Supabase Auth client. */
export async function getUserId(auth: SupabaseAuth, authorization: string | null | undefined): Promise<string | null> {
  const token = bearerToken(authorization);
  if (!token) return null;
  const { data, error } = await auth.getUser(token);
  if (!error) return data.user?.id ?? null;
  if ([400, 401, 403, 404, 422].includes(error.status ?? 0)) return null;
  throw error;
}

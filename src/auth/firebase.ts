import { bearerToken } from './bearer.js';

interface FirebaseAuth {
  verifyIdToken(token: string, checkRevoked: boolean): Promise<{ uid: string }>;
}

const rejected = new Set([
  'auth/argument-error',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
]);

/** Verify a Firebase client ID token and reject revoked sessions. */
export async function getUserId(auth: FirebaseAuth, authorization: string | null | undefined): Promise<string | null> {
  const token = bearerToken(authorization);
  if (!token) return null;
  try {
    return (await auth.verifyIdToken(token, true)).uid;
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string' &&
      rejected.has(error.code)
    )
      return null;
    throw error;
  }
}

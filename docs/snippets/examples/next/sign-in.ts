import { cookies } from 'next/headers';
import { connection } from 'next/server';

// These sample sessions let you try both users without a login screen.
// In your app, get the user ID from a session your server has verified.
const sessions = new Map([
  ['admin-demo', 'admin-1'],
  ['view-demo', 'user-1'],
]);

export async function getUserId() {
  // Access depends on the visitor, so do not answer in advance.
  await connection();
  const session = (await cookies()).get('session')?.value;
  return sessions.get(session ?? '');
}

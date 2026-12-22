import { cookies } from 'next/headers';
import { connection } from 'next/server';

// Demo sign-in. Replace it with your own.
const sessions = new Map([
  ['ada-session', 'ada'],
  ['ben-session', 'ben'],
]);

export async function getUserId() {
  // Access depends on the visitor, so do not answer in advance.
  await connection();
  const session = (await cookies()).get('session')?.value;
  return sessions.get(session ?? '');
}

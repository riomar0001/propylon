/** Stands for your own sign-in. Propylon never creates or reads sessions. */
export async function userIdFromCookie(cookie: string | null | undefined): Promise<string | null> {
  return cookie === 'session=demo' ? 'ada' : null;
}

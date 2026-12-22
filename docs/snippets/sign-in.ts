// #region sign-in
export async function userIdFromCookie(cookie: string | null | undefined): Promise<string | null> {
  return cookie === 'session=demo' ? 'ada' : null;
}
// #endregion sign-in

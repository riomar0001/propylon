// #region sign-in
export async function userIdFromCookie(
  cookie: string | null | undefined,
): Promise<string | null> {
  return cookie === 'session=demo' ? 'admin-1' : null;
}
// #endregion sign-in

interface BetterAuth {
  readonly api: {
    getSession(input: { headers: Headers }): Promise<{ user: { id: string } } | null>;
  };
}

/** Resolve the session on the server using the current request's headers. */
export async function getUserId(auth: BetterAuth, headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers });
  return session?.user.id ?? null;
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getUserId as firebase } from 'propylon/auth/firebase';
import { getUserId as supabase } from 'propylon/auth/supabase';
import { guard } from 'propylon/http/web';
import { createWorld } from './helpers.ts';

test('missing or malformed bearer headers skip both providers', async () => {
  const unexpected = async (): Promise<never> => {
    throw new Error('unexpected verification');
  };
  for (const header of [null, undefined, '', 'Basic demo', 'Bearer ', 'Bearer one two', 'Bearer one, Bearer two']) {
    assert.equal(await firebase({ verifyIdToken: unexpected }, header), null);
    assert.equal(await supabase({ getUser: unexpected }, header), null);
  }
});

test('Supabase passes the verified user ID to the Web guard', async () => {
  const { rbac } = await createWorld();
  const auth = {
    getUser: async (token: string) => {
      assert.equal(token, 'example');
      return { data: { user: { id: 'root' } }, error: null };
    },
  };
  const route = guard(rbac, 'readDoc', (_, access) => new Response(access.userId), {
    getUserId: (request) => supabase(auth, request.headers.get('authorization')),
  });
  assert.equal((await route(new Request('https://example.com'))).status, 401);
  const response = await route(new Request('https://example.com', { headers: { authorization: 'bearer example' } }));
  assert.equal(await response.text(), 'root');
});

test('Firebase checks revocation before returning the UID', async () => {
  const uid = await firebase(
    {
      verifyIdToken: async (token, checkRevoked) => {
        assert.equal(token, 'example');
        assert.equal(checkRevoked, true);
        return { uid: 'user-1' };
      },
    },
    'Bearer example',
  );
  assert.equal(uid, 'user-1');
});

test('rejected credentials return null while provider outages propagate', async () => {
  const header = 'Bearer example';
  const fromSupabase = (status: number) =>
    supabase({ getUser: async () => ({ data: { user: null }, error: { status } }) }, header);
  const fromFirebase = (code: string) =>
    firebase(
      {
        verifyIdToken: async () => {
          throw Object.assign(new Error('verification failed'), { code });
        },
      },
      header,
    );
  assert.equal(await fromSupabase(401), null);
  await assert.rejects(fromSupabase(503), { status: 503 });
  for (const code of ['auth/id-token-revoked', 'auth/user-disabled', 'auth/id-token-expired']) {
    assert.equal(await fromFirebase(code), null);
  }
  await assert.rejects(fromFirebase('auth/internal-error'), { code: 'auth/internal-error' });
});

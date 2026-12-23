## 3. Connect the identity to a role

Use the verified provider ID as `userId` when [creating the Propylon account](/guide/administration#add-a-user). If you already have internal user IDs, look up the matching account on your server and return its internal ID from `identify`. Keep IDs from different providers separate.

Signing in alone grants no invoice permissions. For the [quick start](/guide/getting-started), replace the sample account IDs with your provider IDs during setup.

## 4. Guard a route

Use the configured `rbac` instance from your server. This example requires the `listInvoices` operation and returns the verified ID so you can check the integration.

```ts [route.ts]
import { guard } from 'propylon/http/web';
import { identify } from './identity.js';
import { rbac } from './access.js';

export const GET = guard(
  rbac,
  'listInvoices',
  (_request, access) => Response.json({ userId: access.userId }),
  {
    getUserId: (request) =>
      identify(request.headers.get('authorization')),
  },
);
```

For [Next.js Route Handlers](/frameworks/nextjs), change the guard import to `propylon/http/next`. For Express or Fastify, pass `request.headers.authorization` to `identify` in the [framework guard](/guide/http#choose-your-guard).

## 5. Check the result

| Test | Expected result |
|---|---|
| Omit the header or send an expired token | 401, sign in again |
| Use a verified account without invoice access | 403, check its role and the feature status |
| Use an active account with invoice view access | 200 and the verified user ID |
| The provider throws an unexpected verification error | 500, the handler does not run |

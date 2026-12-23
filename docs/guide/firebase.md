---
title: 'Firebase Authentication roles and permissions'
description: 'Add role-based access control to an app that uses Firebase Authentication. Verify the ID token on your server and guard each route.'
---

# Firebase Authentication

Use Firebase Authentication for sign-in and Propylon for permissions. The client sends an ID token. Your server verifies it with Firebase Admin and checks access using the resulting `uid`.

## 1. Set up the server

Start with [Propylon installed](/guide/installation) and a Firebase project with Authentication enabled. Install the Admin SDK in your Node.js server.

```sh [Terminal]
npm install firebase-admin
```

Configure [Application Default Credentials](https://firebase.google.com/docs/admin/setup) for your Firebase project. Keep Admin SDK credentials on the server.

## 2. Verify the ID token

Create `identity.ts` on the server. This example uses the default Firebase app. If your server already initializes Firebase, reuse that app.

```ts [identity.ts]
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getUserId } from 'propylon/auth/firebase';

const app = getApps().find((app) => app.name === '[DEFAULT]');
const auth = getAuth(app ?? initializeApp());

export function identify(header: string | null | undefined) {
  return getUserId(auth, header);
}
```

The helper calls [verifyIdToken](https://firebase.google.com/docs/auth/admin/verify-id-tokens) with revocation checking enabled. This adds a lookup to Firebase Auth. Send an ID token from a signed-in client. Custom tokens and session cookies use different flows.

```ts [invoices-client.ts]
import { getAuth } from 'firebase/auth';

// Run in the browser after initializing your Firebase client app.
const user = getAuth().currentUser;
if (!user) throw new Error('Sign in first');

const token = await user.getIdToken();
await fetch('/invoices', {
  headers: { Authorization: `Bearer ${token}` },
});
```

<!--@include: ../parts/auth-guard.md-->

## Choose storage

Use [PostgreSQL](/guide/postgres) or [MongoDB](/guide/mongodb) for Propylon roles and audit logs. Propylon has no built-in Firestore adapter. You can keep application records in Firestore. Direct client access to those records still needs [Firebase Security Rules](https://firebase.google.com/docs/firestore/security/get-started).

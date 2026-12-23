import express from '../../servers/express.ts?raw';
import fastify from '../../servers/fastify.ts?raw';
import hono from '../../servers/hono.ts?raw';
import nestController from '../../servers/nest/app.controller.ts?raw';
import nestGuard from '../../servers/nest/access.guard.ts?raw';
import nextInvoice from '../../servers/next/app/invoices/[id]/route.ts?raw';
import nextInvoices from '../../servers/next/app/invoices/route.ts?raw';
import type { BackendKey } from '../../shared/backends.ts';

/** The real server files, so the page can never show code that differs from what runs. */
export const SOURCES: Record<BackendKey, readonly { readonly file: string; readonly code: string }[]> = {
  express: [{ file: 'servers/express.ts', code: express }],
  fastify: [{ file: 'servers/fastify.ts', code: fastify }],
  hono: [{ file: 'servers/hono.ts', code: hono }],
  next: [
    { file: 'servers/next/app/invoices/route.ts', code: nextInvoices },
    { file: 'servers/next/app/invoices/[id]/route.ts', code: nextInvoice },
  ],
  nest: [
    { file: 'servers/nest/access.guard.ts', code: nestGuard },
    { file: 'servers/nest/app.controller.ts', code: nestController },
  ],
};

import { guard } from 'propylon/http/next';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

export const GET = guard(
  rbac,
  'listInvoices',
  () => Response.json([{ id: '1', total: 120 }]),
  { getUserId },
);

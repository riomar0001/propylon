import { protect } from 'propylon/http';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

export const GET = protect(
  rbac,
  'listInvoices',
  () => Response.json([{ id: '1', total: 120 }]),
  { getUserId },
);

'use server';

import { guard } from 'propylon/http/next/action';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

export const deleteInvoice = guard(
  rbac,
  'deleteInvoice',
  async (_access, id: string) => ({ deleted: id }),
  { getUserId },
);

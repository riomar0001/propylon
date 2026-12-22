'use server';

import { protectAction } from 'propylon/http';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

export const deleteInvoice = protectAction(
  rbac,
  'deleteInvoice',
  async (_access, id: string) => ({ deleted: id }),
  { getUserId },
);

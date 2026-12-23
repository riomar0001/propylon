import { guard } from 'propylon/http/next';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

type Context = { params: Promise<{ id: string }> };

export const DELETE = guard(
  rbac,
  'deleteInvoice',
  async (_request, _access, { params }: Context) => {
    const { id } = await params;
    return Response.json({ deleted: id });
  },
  { getUserId },
);

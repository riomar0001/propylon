import { protect } from 'propylon/http';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

type Context = { params: Promise<{ id: string }> };

export const DELETE = protect(
  rbac,
  'deleteInvoice',
  async (_request, _access, { params }: Context) => {
    const { id } = await params;
    return Response.json({ deleted: id });
  },
  { getUserId },
);

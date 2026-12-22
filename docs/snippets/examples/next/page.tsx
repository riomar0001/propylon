import { Suspense } from 'react';
import { rbac } from '@/lib/access';
import { getUserId } from '@/lib/sign-in';

async function Invoices() {
  const userId = await getUserId();
  const list = await rbac.checkOperation(userId, 'listInvoices');
  if (!list.allowed) return <p>You may not see invoices.</p>;

  const remove = await rbac.checkOperation(userId, 'deleteInvoice');
  return (
    <p>Invoice 1: 120 {remove.allowed && <button>Delete</button>}</p>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Invoices />
    </Suspense>
  );
}

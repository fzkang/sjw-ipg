import { redirect } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { db, campuses } from '@/db';
import { getSessionUser } from '@/lib/auth';
import AdminShell from '@/components/AdminShell';

export default async function AdminGroupLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');

  const allCampuses =
    user.role === 'SUPER_ADMIN'
      ? await db
          .select({ id: campuses.id, code: campuses.code, name: campuses.name })
          .from(campuses)
          .orderBy(asc(campuses.id))
      : undefined;

  let publicToken: string | null = null;
  if (user.activeCampusId) {
    const [c] = await db
      .select({ publicToken: campuses.publicToken })
      .from(campuses)
      .where(eq(campuses.id, user.activeCampusId))
      .limit(1);
    publicToken = c?.publicToken ?? null;
  }

  return (
    <AdminShell user={user} publicToken={publicToken} campuses={allCampuses}>
      {children}
    </AdminShell>
  );
}

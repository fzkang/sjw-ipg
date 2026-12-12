import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (user.role === 'SUPER_ADMIN' && !user.activeCampusId) {
    redirect('/super-admin');
  }
  redirect('/dashboard');
}

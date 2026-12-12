'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Settings,
  BookOpen,
  Building2,
  Users2,
  Cpu,
  CalendarDays,
  FileSpreadsheet,
  Shield,
  LogOut,
  ExternalLink,
} from 'lucide-react';
import type { SessionUser } from '@/lib/auth';

interface AdminShellProps {
  user: SessionUser;
  publicToken?: string | null;
  campuses?: Array<{ id: number; code: string; name: string }>;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/settings', label: 'Tetapan & Grid Waktu', icon: Settings },
  { href: '/catalog', label: 'Katalog e-MK', icon: BookOpen },
  { href: '/resources', label: 'Pensyarah, Bilik & Kelas', icon: Building2 },
  { href: '/agihan', label: 'Agihan Mengajar', icon: Users2 },
  { href: '/solver', label: 'Penjanaan CP-SAT', icon: Cpu },
  { href: '/timetable', label: 'Jadual Interaktif', icon: CalendarDays },
  { href: '/reports', label: 'Laporan & Eksport', icon: FileSpreadsheet },
];

export default function AdminShell({ user, publicToken, campuses, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await fetch('/api/auth/session', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  async function handleSwitchCampus(campusId: number) {
    await fetch('/api/super-admin/campuses', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'switchCampus', campusId }),
    });
    router.refresh();
    window.location.reload();
  }

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 text-slate-200 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white text-sm">
              IPG
            </div>
            <div>
              <div className="font-bold text-white leading-tight">SJW-IPG</div>
              <div className="text-[11px] text-slate-400">Penjadualan Pintar CP-SAT</div>
            </div>
          </div>

          {user.role === 'SUPER_ADMIN' && campuses && campuses.length > 0 ? (
            <div className="mt-4">
              <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block mb-1">
                Kampus Aktif (Super Admin)
              </label>
              <select
                value={user.activeCampusId ?? ''}
                onChange={(e) => handleSwitchCampus(Number(e.target.value))}
                className="w-full text-xs bg-slate-800 border border-slate-700 text-white rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name.replace('Institut Pendidikan Guru Kampus ', 'IPGK ')}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="mt-3 px-2.5 py-2 rounded-lg bg-slate-800/80 border border-slate-700/60">
              <div className="text-[10px] uppercase tracking-wider text-blue-400 font-semibold">
                {user.activeCampusCode || 'KAMPUS'}
              </div>
              <div className="text-xs text-slate-200 truncate">{user.activeCampusName || 'Tiada Kampus'}</div>
            </div>
          )}
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}

          {user.role === 'SUPER_ADMIN' && (
            <div className="pt-3 mt-3 border-t border-slate-800">
              <div className="px-3 text-[10px] uppercase tracking-wider text-amber-400 font-semibold mb-1.5">
                Pentadbiran Sistem
              </div>
              <Link
                href="/super-admin"
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition ${
                  pathname.startsWith('/super-admin')
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-200 hover:bg-slate-800'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>Super Admin & Kampus</span>
              </Link>
            </div>
          )}

          {publicToken && (
            <div className="pt-3 mt-3 border-t border-slate-800">
              <Link
                href={`/p/${publicToken}`}
                target="_blank"
                className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-emerald-300 hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Portal Jadual Awam</span>
              </Link>
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-400 truncate">{user.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Penyelaras Kampus'}</div>
          </div>
          <button
            onClick={handleLogout}
            title="Log Keluar"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto p-6">{children}</div>
      </main>
    </div>
  );
}

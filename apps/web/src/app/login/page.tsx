'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, Lock, Mail, ShieldCheck, ArrowRight } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('superadmin@sjw-ipg.edu.my');
  const [password, setPassword] = useState('SuperAdmin@2027!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Log masuk gagal.');
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Ralat rangkaian. Sila cuba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-blue-900 px-8 py-7 text-white">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2.5 bg-blue-700/80 rounded-xl">
              <CalendarClock className="w-6 h-6 text-blue-100" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">SJW-IPG</h1>
              <p className="text-xs text-blue-200">Sistem Jadual Waktu & Agihan Mengajar IPG</p>
            </div>
          </div>
          <p className="text-xs text-blue-100/80 mt-3">
            Log masuk menggunakan akaun Super Admin atau Penyelaras Jadual Waktu kampus yang didaftarkan.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          {error && (
            <div className="p-3 text-sm bg-red-50 border border-red-200 text-red-700 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
              Emel Akaun
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                placeholder="penyelaras@sjw-ipg.edu.my"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
              Kata Laluan
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                placeholder="••••••••••••"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition shadow-sm"
          >
            {loading ? 'Mengesahkan...' : 'Log Masuk'}
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="pt-4 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              Akses Pantas Akaun Semasa (Pembangunan):
            </div>
            <div className="grid grid-cols-1 gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setEmail('superadmin@sjw-ipg.edu.my');
                  setPassword('SuperAdmin@2027!');
                }}
                className="text-left px-2.5 py-1.5 rounded bg-slate-50 hover:bg-blue-50 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-blue-800">Super Admin:</span> superadmin@sjw-ipg.edu.my
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail('penyelaras.keningau@sjw-ipg.edu.my');
                  setPassword('Keningau@2027!');
                }}
                className="text-left px-2.5 py-1.5 rounded bg-slate-50 hover:bg-blue-50 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-emerald-800">IPG Kampus Keningau:</span> penyelaras.keningau@sjw-ipg.edu.my
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail('penyelaras.kedah@sjw-ipg.edu.my');
                  setPassword('Kedah@2027!');
                }}
                className="text-left px-2.5 py-1.5 rounded bg-slate-50 hover:bg-blue-50 border border-slate-200 text-slate-700"
              >
                <span className="font-semibold text-amber-800">IPG Kampus Sultan Abdul Halim (Ahad–Kha):</span> penyelaras.kedah@sjw-ipg.edu.my
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

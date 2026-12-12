'use client';

import { useEffect, useState } from 'react';
import { Shield, Plus, Building, UserPlus, CheckCircle2, XCircle, KeyRound, ArrowRightLeft } from 'lucide-react';
import { CAMPUS_PRESETS } from '@/lib/presets';

interface CampusRow {
  id: number;
  code: string;
  name: string;
  state: string;
  isActive: boolean;
  publicToken: string;
  workDays: number[];
}

interface UserRow {
  id: number;
  email: string;
  fullName: string;
  role: 'SUPER_ADMIN' | 'CAMPUS_ADMIN';
  campusId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

export default function SuperAdminPage() {
  const [campuses, setCampuses] = useState<CampusRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  // New campus form
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cState, setCState] = useState('Sarawak');
  const [cPreset, setCPreset] = useState('sabah-sarawak-mon-fri');
  const [cAdminEmail, setCAdminEmail] = useState('');
  const [cAdminName, setCAdminName] = useState('');
  const [cAdminPass, setCAdminPass] = useState('');

  // New user form
  const [uEmail, setUEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState<'CAMPUS_ADMIN' | 'SUPER_ADMIN'>('CAMPUS_ADMIN');
  const [uCampusId, setUCampusId] = useState<string>('');

  async function loadData() {
    setLoading(true);
    const res = await fetch('/api/super-admin/campuses');
    if (res.ok) {
      const data = await res.json();
      setCampuses(data.campuses || []);
      setUsers(data.users || []);
      if (!uCampusId && data.campuses?.length) setUCampusId(String(data.campuses[0].id));
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleRegisterCampus(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    const res = await fetch('/api/super-admin/campuses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: cCode,
        name: cName,
        state: cState,
        presetId: cPreset,
        adminEmail: cAdminEmail || undefined,
        adminName: cAdminName || undefined,
        adminPassword: cAdminPass || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(`Ralat: ${data.error}`);
      return;
    }
    setMsg(`✅ Kampus ${data.campus.code} berjaya didaftarkan!`);
    setCCode('');
    setCName('');
    setCAdminEmail('');
    setCAdminName('');
    setCAdminPass('');
    loadData();
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    const res = await fetch('/api/super-admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: uEmail,
        fullName: uName,
        password: uPass,
        role: uRole,
        campusId: uRole === 'SUPER_ADMIN' ? null : Number(uCampusId),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(`Ralat: ${data.error}`);
      return;
    }
    setMsg(`✅ Akaun ${data.user.email} berjaya dicipta!`);
    setUEmail('');
    setUName('');
    setUPass('');
    loadData();
  }

  async function toggleUserActive(u: UserRow) {
    await fetch('/api/super-admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: u.id, isActive: !u.isActive }),
    });
    loadData();
  }

  async function resetUserPassword(u: UserRow) {
    const newPassword = window.prompt(`Masukkan kata laluan baharu untuk ${u.email} (min 8 aksara):`);
    if (!newPassword || newPassword.length < 8) return;
    const res = await fetch('/api/super-admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: u.id, newPassword }),
    });
    if (res.ok) setMsg(`✅ Kata laluan untuk ${u.email} telah dikemas kini.`);
  }

  async function switchIntoCampus(campusId: number) {
    await fetch('/api/super-admin/campuses', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'switchCampus', campusId }),
    });
    window.location.href = '/dashboard';
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between bg-slate-900 text-white rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-amber-500/20 border border-amber-400/40 rounded-xl">
            <Shield className="w-6 h-6 text-amber-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Konsol Super Admin — Pengurusan Kampus & Akaun</h1>
            <p className="text-xs text-slate-300">
              Daftar kampus IPG baharu, urus akaun Penyelaras Jadual Waktu, aktif/nyahaktif akses dan tetapkan semula kata laluan secara kendiri.
            </p>
          </div>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900 font-medium">
          {msg}
        </div>
      )}

      {/* Forms Row */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Register New Campus */}
        <form onSubmit={handleRegisterCampus} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Building className="w-5 h-5 text-blue-700" /> Daftar Kampus IPG Baharu
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kod Kampus</label>
              <input required value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="cth: IPGKG" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-semibold text-slate-600 block mb-1">Nama Penuh Kampus</label>
              <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Institut Pendidikan Guru Kampus Gaya" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Negeri</label>
              <input required value={cState} onChange={(e) => setCState(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Praset Grid Waktu</label>
              <select value={cPreset} onChange={(e) => setCPreset(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                {CAMPUS_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-500 mb-2">Akaun Penyelaras Kampus Pertama (Pilihan):</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input value={cAdminName} onChange={(e) => setCAdminName(e.target.value)} placeholder="Nama Penyelaras" className="px-3 py-2 text-xs border rounded-lg" />
              <input type="email" value={cAdminEmail} onChange={(e) => setCAdminEmail(e.target.value)} placeholder="emel@ipgm.edu.my" className="px-3 py-2 text-xs border rounded-lg" />
              <input type="password" value={cAdminPass} onChange={(e) => setCAdminPass(e.target.value)} placeholder="Kata laluan (min 8)" className="px-3 py-2 text-xs border rounded-lg" />
            </div>
          </div>
          <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg">
            <Plus className="w-4 h-4" /> Daftar Kampus
          </button>
        </form>

        {/* Create User Account */}
        <form onSubmit={handleCreateUser} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <UserPlus className="w-5 h-5 text-emerald-700" /> Cipta Akaun Pengguna Baharu
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Nama Penuh</label>
              <input required value={uName} onChange={(e) => setUName(e.target.value)} placeholder="En. Ahmad (JKA)" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Emel Log Masuk</label>
              <input required type="email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="ahmad@sjw-ipg.edu.my" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kata Laluan</label>
              <input required type="password" minLength={8} value={uPass} onChange={(e) => setUPass(e.target.value)} placeholder="Min 8 aksara" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Peranan</label>
              <select value={uRole} onChange={(e) => setURole(e.target.value as 'CAMPUS_ADMIN' | 'SUPER_ADMIN')} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                <option value="CAMPUS_ADMIN">Penyelaras Kampus</option>
                <option value="SUPER_ADMIN">Super Admin</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kampus</label>
              <select disabled={uRole === 'SUPER_ADMIN'} value={uCampusId} onChange={(e) => setUCampusId(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg bg-white disabled:bg-slate-100">
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>{c.code}</option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg">
            <UserPlus className="w-4 h-4" /> Cipta Akaun
          </button>
        </form>
      </div>

      {/* Campuses Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 font-bold text-slate-900">
          Senarai Kampus IPG Berdaftar ({campuses.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3 text-left">Kod</th>
                <th className="px-5 py-3 text-left">Nama Kampus</th>
                <th className="px-5 py-3 text-left">Negeri</th>
                <th className="px-5 py-3 text-left">Hari Bekerja</th>
                <th className="px-5 py-3 text-left">Token Awam</th>
                <th className="px-5 py-3 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="p-6 text-center text-slate-400">Memuatkan...</td></tr>
              ) : (
                campuses.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-bold text-blue-800">{c.code}</td>
                    <td className="px-5 py-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-5 py-3 text-slate-600">{c.state}</td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {c.workDays.includes(0) ? 'Ahad – Khamis' : 'Isnin – Jumaat'}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">/p/{c.publicToken}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => switchIntoCampus(c.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Urus Kampus
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 font-bold text-slate-900">
          Senarai Akaun Pengguna ({users.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3 text-left">Nama</th>
                <th className="px-5 py-3 text-left">Emel</th>
                <th className="px-5 py-3 text-left">Peranan</th>
                <th className="px-5 py-3 text-left">Kampus</th>
                <th className="px-5 py-3 text-left">Status</th>
                <th className="px-5 py-3 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const campus = campuses.find((c) => c.id === u.campusId);
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">{u.fullName}</td>
                    <td className="px-5 py-3 text-slate-600 font-mono text-xs">{u.email}</td>
                    <td className="px-5 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${u.role === 'SUPER_ADMIN' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-600 text-xs">{campus ? campus.code : 'Semua Kampus'}</td>
                    <td className="px-5 py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Aktif</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"><XCircle className="w-3.5 h-3.5" /> Nyahaktif</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right space-x-2">
                      <button onClick={() => resetUserPassword(u)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs text-slate-700">
                        <KeyRound className="w-3 h-3" /> Reset PW
                      </button>
                      <button onClick={() => toggleUserActive(u)} className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-xs text-slate-700">
                        {u.isActive ? 'Nyahaktif' : 'Aktifkan'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

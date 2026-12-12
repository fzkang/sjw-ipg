'use client';

import { useEffect, useState } from 'react';
import { Users, Building2, Layers, Plus, Trash2 } from 'lucide-react';
import { ROOM_TYPE_LABELS } from '@/lib/presets';

interface Dept { id: number; code: string; name: string; }
interface Lect {
  id: number; code: string; fullName: string; departmentId: number | null;
  roleTier: string; maxHoursOverride: number | null; certifications: string[]; domainTags: string[];
}
interface Room {
  id: number; code: string; name: string; building: string; roomType: string; capacity: number; isVirtual: boolean;
}
interface Cohort { id: number; code: string; name: string; programme: string; startWeek: number; endWeek: number; awayWeeks: number[]; }
interface StudentGroup { id: number; cohortId: number; code: string; name: string; studentCount: number; isOffCampus: boolean; }

export default function ResourcesPage() {
  const [tab, setTab] = useState<'lecturers' | 'rooms' | 'cohorts'>('lecturers');
  const [depts, setDepts] = useState<Dept[]>([]);
  const [lecturers, setLecturers] = useState<Lect[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [msg, setMsg] = useState('');

  // Add lecturer state
  const [lCode, setLCode] = useState('');
  const [lName, setLName] = useState('');
  const [lDept, setLDept] = useState('');
  const [lRole, setLRole] = useState('PENSYARAH');
  const [lCerts, setLCerts] = useState('');
  const [lDomains, setLDomains] = useState('');

  // Add room state
  const [rCode, setRCode] = useState('');
  const [rName, setRName] = useState('');
  const [rBldg, setRBldg] = useState('Blok Akademik');
  const [rType, setRType] = useState('BILIK_KULIAH');
  const [rCap, setRCap] = useState(32);

  async function load() {
    const res = await fetch('/api/resources');
    if (res.ok) {
      const d = await res.json();
      setDepts(d.departments || []);
      setLecturers(d.lecturers || []);
      setRooms(d.rooms || []);
      setCohorts(d.cohorts || []);
      setGroups(d.studentGroups || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addLecturer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity: 'lecturer',
        code: lCode,
        fullName: lName,
        departmentId: lDept ? Number(lDept) : null,
        roleTier: lRole,
        certifications: lCerts ? lCerts.split(',').map((s) => s.trim()).filter(Boolean) : [],
        domainTags: lDomains ? lDomains.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [],
      }),
    });
    if (res.ok) {
      setMsg(`✅ Pensyarah ${lCode.toUpperCase()} ditambah.`);
      setLCode(''); setLName(''); setLCerts(''); setLDomains('');
      load();
    }
  }

  async function addRoom(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity: 'room',
        code: rCode,
        name: rName,
        building: rBldg,
        roomType: rType,
        capacity: rCap,
      }),
    });
    if (res.ok) {
      setMsg(`✅ Bilik ${rCode.toUpperCase()} ditambah.`);
      setRCode(''); setRName('');
      load();
    }
  }

  async function deleteEntity(entity: string, id: number) {
    if (!window.confirm('Padam rekod ini?')) return;
    await fetch(`/api/resources?entity=${entity}&id=${id}`, { method: 'DELETE' });
    load();
  }

  const deptById = new Map(depts.map((d) => [d.id, d.code]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Sumber Kampus: Pensyarah, Bilik & Kohort Kelas</h1>
        <p className="text-sm text-slate-600">
          Urus direktori pensyarah (kelayakan penataran & bidang), inventori bilik/bengkel/dewan, dan kumpulan pelajar mengikut minggu aktif.
        </p>
      </div>

      {msg && <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900">{msg}</div>}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'lecturers', label: `Pensyarah (${lecturers.length})`, icon: Users },
          { id: 'rooms', label: `Bilik & Ruang (${rooms.length})`, icon: Building2 },
          { id: 'cohorts', label: `Kohort & Kelas (${groups.length})`, icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                tab === t.id ? 'bg-blue-700 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'lecturers' && (
        <div className="space-y-4">
          <form onSubmit={addLecturer} className="bg-white p-4 rounded-xl border border-slate-200 grid md:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Kod</label>
              <input required value={lCode} onChange={(e) => setLCode(e.target.value)} placeholder="cth: ABC" className="w-full px-2.5 py-1.5 text-xs border rounded-lg font-mono" />
            </div>
            <div className="md:col-span-2">
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Nama Penuh Pensyarah</label>
              <input required value={lName} onChange={(e) => setLName(e.target.value)} placeholder="DR. AHMAD BIN ALI" className="w-full px-2.5 py-1.5 text-xs border rounded-lg" />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Jabatan / Unit</label>
              <select value={lDept} onChange={(e) => setLDept(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white">
                <option value="">-- Jabatan --</option>
                {depts.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Jawatan</label>
              <select value={lRole} onChange={(e) => setLRole(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white">
                {['PENSYARAH', 'KETUA_UNIT', 'KETUA_JABATAN', 'TIMBALAN_PENGARAH', 'PENGARAH'].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1 py-1.5 px-3 bg-blue-700 text-white text-xs font-semibold rounded-lg">
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
            <div className="md:col-span-3">
              <input value={lCerts} onChange={(e) => setLCerts(e.target.value)} placeholder="Tag Penataran (pisah koma, cth: PENATARAN_PKUK7043)" className="w-full px-2.5 py-1.5 text-xs border rounded-lg font-mono" />
            </div>
            <div className="md:col-span-3">
              <input value={lDomains} onChange={(e) => setLDomains(e.target.value)} placeholder="Tag Bidang (pisah koma, cth: PAKK, EDUP, RBT)" className="w-full px-2.5 py-1.5 text-xs border rounded-lg font-mono" />
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Kod</th>
                  <th className="px-4 py-3 text-left">Nama Pensyarah</th>
                  <th className="px-4 py-3 text-left">Jabatan</th>
                  <th className="px-4 py-3 text-left">Jawatan</th>
                  <th className="px-4 py-3 text-left">Kelayakan & Bidang</th>
                  <th className="px-4 py-3 text-right">Padam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lecturers.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-blue-800 text-xs">{l.code}</td>
                    <td className="px-4 py-2.5 font-medium text-xs text-slate-900">{l.fullName}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{l.departmentId ? deptById.get(l.departmentId) : '-'}</td>
                    <td className="px-4 py-2.5 text-xs">{l.roleTier.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-xs space-x-1">
                      {l.certifications.map((c) => (
                        <span key={c} className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">{c}</span>
                      ))}
                      {l.domainTags.map((d) => (
                        <span key={d} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">{d}</span>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button onClick={() => deleteEntity('lecturer', l.id)} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'rooms' && (
        <div className="space-y-4">
          <form onSubmit={addRoom} className="bg-white p-4 rounded-xl border border-slate-200 grid md:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Kod Bilik</label>
              <input required value={rCode} onChange={(e) => setRCode(e.target.value)} placeholder="BK-25" className="w-full px-2.5 py-1.5 text-xs border rounded-lg font-mono" />
            </div>
            <div className="md:col-span-2">
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Nama Bilik / Bengkel</label>
              <input required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Bilik Kuliah 25" className="w-full px-2.5 py-1.5 text-xs border rounded-lg" />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Jenis Ruang</label>
              <select value={rType} onChange={(e) => setRType(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white">
                {Object.entries(ROOM_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">Kapasiti</label>
              <input type="number" min={5} value={rCap} onChange={(e) => setRCap(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs border rounded-lg" />
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1 py-1.5 px-3 bg-blue-700 text-white text-xs font-semibold rounded-lg">
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Kod</th>
                  <th className="px-4 py-3 text-left">Nama Ruang</th>
                  <th className="px-4 py-3 text-left">Bangunan</th>
                  <th className="px-4 py-3 text-left">Jenis</th>
                  <th className="px-4 py-3 text-center">Kapasiti</th>
                  <th className="px-4 py-3 text-right">Padam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rooms.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-blue-800 text-xs">{r.code}</td>
                    <td className="px-4 py-2.5 font-medium text-xs text-slate-900">{r.name}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{r.building}</td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${r.isVirtual ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                        {ROOM_TYPE_LABELS[r.roomType] ?? r.roomType}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center font-bold text-xs">{r.capacity}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button onClick={() => deleteEntity('room', r.id)} className="text-slate-400 hover:text-red-600">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'cohorts' && (
        <div className="grid md:grid-cols-2 gap-4">
          {cohorts.map((c) => {
            const cGroups = groups.filter((g) => g.cohortId === c.id);
            return (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-xs mr-2">{c.code}</span>
                    <span className="font-bold text-sm text-slate-900">{c.name}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-500">
                    Minggu {c.startWeek}–{c.endWeek}
                    {c.awayWeeks?.length ? ` (Cuti/PBS: M${c.awayWeeks.join(',M')})` : ''}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {cGroups.map((g) => (
                    <div key={g.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 text-xs">
                      <div>
                        <span className="font-mono font-bold text-slate-700 mr-2">{g.code}</span>
                        <span className="text-slate-800">{g.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {g.isOffCampus && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">LUAR KAMPUS (PRKA)</span>}
                        <span className="font-semibold text-slate-600">{g.studentCount} pel.</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

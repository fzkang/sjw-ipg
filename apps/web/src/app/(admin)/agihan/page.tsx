'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Users, Layers, Plus, Trash2, ShieldAlert } from 'lucide-react';
import { ROOM_TYPE_LABELS } from '@/lib/presets';
import type { GuardrailAlert } from '@/lib/guardrails';
import type { LecturerWorkloadSummary } from '@/lib/workload';

interface TeachingUnitDTO {
  id: number;
  label: string;
  courseCode: string;
  courseTitle: string;
  component: string;
  weeklyHours: number;
  fzWeeklyHours: number;
  dtWeeklyHours: number;
  jamLuarJw: number;
  splitPattern: number[];
  requiredRoomType: string;
  isGabungan: boolean;
  effectiveHeadcount: number;
  syncPoolId: number | null;
  syncPoolName: string | null;
  studentGroups: Array<{ id: number; code: string; name: string; cohortId: number; studentCount: number }>;
  assignments: Array<{ lecturerId: number; lecturerCode: string; lecturerName: string; shareMode: 'FULL' | 'SPLIT'; shareRatio: number }>;
}

interface AgihanResponse {
  session: { id: number; name: string };
  cohorts: Array<{ id: number; code: string; name: string }>;
  studentGroups: Array<{ id: number; cohortId: number; code: string; name: string; studentCount: number }>;
  courses: Array<{ id: number; code: string; title: string; weeklyHoursOverride: number | null; requiredRoomType: string }>;
  lecturers: Array<{ id: number; code: string; fullName: string }>;
  syncPools: Array<{ id: number; cohortId: number | null; name: string; poolType: string }>;
  teachingUnits: TeachingUnitDTO[];
  prkaSupervisions: Array<{ id: number; lecturerId: number; courseCode: string; prkaType: string; studentCount: number }>;
  workloads: LecturerWorkloadSummary[];
  guardrails: GuardrailAlert[];
}

export default function AgihanPage() {
  const [data, setData] = useState<AgihanResponse | null>(null);
  const [selectedCohortId, setSelectedCohortId] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [editingUnit, setEditingUnit] = useState<TeachingUnitDTO | null>(null);
  const [editLectIds, setEditLectIds] = useState<number[]>([]);
  const [editShareMode, setEditShareMode] = useState<'FULL' | 'SPLIT'>('FULL');
  const [editRoomType, setEditRoomType] = useState('BILIK_KULIAH');
  const [editSplitText, setEditSplitText] = useState('2,1');
  const [showPrka, setShowPrka] = useState(false);

  // Add PRKA form
  const [prkaLectId, setPrkaLectId] = useState('');
  const [prkaCode, setPrkaCode] = useState('PRKA3245');
  const [prkaType, setPrkaType] = useState('PRAKTIKUM');
  const [prkaStudents, setPrkaStudents] = useState(4);

  async function load() {
    const res = await fetch('/api/agihan');
    if (res.ok) {
      const json = await res.json();
      setData(json);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openEdit(u: TeachingUnitDTO) {
    setEditingUnit(u);
    setEditLectIds(u.assignments.map((a) => a.lecturerId));
    setEditShareMode(u.assignments[0]?.shareMode ?? 'FULL');
    setEditRoomType(u.requiredRoomType);
    setEditSplitText((u.splitPattern || [u.weeklyHours]).join(','));
  }

  async function saveEdit() {
    if (!editingUnit) return;
    const splitArr = editSplitText
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((n) => n > 0);
    await fetch('/api/agihan', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teachingUnitId: editingUnit.id,
        lecturerIds: editLectIds,
        shareMode: editShareMode,
        requiredRoomType: editRoomType,
        splitPattern: splitArr.length ? splitArr : editingUnit.splitPattern,
      }),
    });
    setEditingUnit(null);
    load();
  }

  async function addPrka(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !prkaLectId) return;
    await fetch('/api/agihan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'createPrka',
        sessionId: data.session.id,
        lecturerId: Number(prkaLectId),
        courseCode: prkaCode,
        prkaType,
        studentCount: prkaStudents,
      }),
    });
    load();
  }

  async function deleteUnit(id: number) {
    if (!window.confirm('Padam unit agihan ini?')) return;
    await fetch(`/api/agihan?entity=unit&id=${id}`, { method: 'DELETE' });
    load();
  }

  if (!data) return <div className="p-8 text-sm text-slate-500">Memuatkan papan kerja Agihan Mengajar...</div>;

  const filteredUnits = data.teachingUnits.filter((u) => {
    if (selectedCohortId !== 'ALL') {
      const cid = Number(selectedCohortId);
      if (!u.studentGroups.some((g) => g.cohortId === cid)) return false;
    }
    if (search) {
      const q = search.toLowerCase();
      return (
        u.courseCode.toLowerCase().includes(q) ||
        u.label.toLowerCase().includes(q) ||
        u.assignments.some((a) => a.lecturerCode.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const errorAlerts = data.guardrails.filter((g) => g.severity === 'ERROR');
  const warnAlerts = data.guardrails.filter((g) => g.severity === 'WARNING');
  const infoAlerts = data.guardrails.filter((g) => g.severity === 'INFO');
  const sortedWorkloads = [...data.workloads].sort((a, b) => b.totalEffectiveHours - a.totalEffectiveHours);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tahap 1: Agihan Mengajar & Guardrails Pintar</h1>
          <p className="text-sm text-slate-600">
            Pengurusan kelas tunggal, <b>Gabungan</b> (tanpa ralat koma/apostrof), <b>Sync Pool</b> (Unit Beruniform / PAI-PM / Elektif), PRKA & semakan had beban masa nyata.
          </p>
        </div>
        <button
          onClick={() => setShowPrka(!showPrka)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
        >
          <Users className="w-3.5 h-3.5 text-blue-700" /> Rekod Penyeliaan PRKA ({data.prkaSupervisions.length})
        </button>
      </div>

      {/* Real-time Guardrails Banner */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className={`p-4 rounded-xl border ${errorAlerts.length ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
          <div className="flex items-center gap-2 font-bold text-sm">
            {errorAlerts.length ? <ShieldAlert className="w-4 h-4 text-red-700" /> : <CheckCircle2 className="w-4 h-4 text-emerald-700" />}
            <span>Ralat Kritikal Agihan: {errorAlerts.length}</span>
          </div>
          <div className="mt-2 space-y-1 max-h-24 overflow-y-auto text-xs text-red-800">
            {errorAlerts.length === 0 ? 'Semua unit memenuhi syarat kapasiti & Sync Pool.' : errorAlerts.slice(0, 4).map((a) => <div key={a.id}>• {a.title}</div>)}
          </div>
        </div>

        <div className="p-4 rounded-xl border bg-amber-50 border-amber-200">
          <div className="flex items-center gap-2 font-bold text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            <span>Amaran Beban / Penataran / Pairing: {warnAlerts.length}</span>
          </div>
          <div className="mt-2 space-y-1 max-h-24 overflow-y-auto text-xs text-amber-900">
            {warnAlerts.slice(0, 5).map((a) => <div key={a.id}>• {a.title}</div>)}
          </div>
        </div>

        <div className="p-4 rounded-xl border bg-blue-50 border-blue-200">
          <div className="flex items-center gap-2 font-bold text-sm text-blue-900">
            <Info className="w-4 h-4 text-blue-700" />
            <span>Baki Jam Luar Jadual Waktu: {infoAlerts.length} unit</span>
          </div>
          <div className="mt-2 space-y-1 max-h-24 overflow-y-auto text-xs text-blue-900">
            {infoAlerts.slice(0, 4).map((a) => <div key={a.id}>• {a.title}</div>)}
          </div>
        </div>
      </div>

      {/* PRKA Drawer */}
      {showPrka && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="font-bold text-sm text-slate-900">Rekod Penyeliaan Praktikum / Internship / PBS (PRKA)</div>
          <form onSubmit={addPrka} className="grid sm:grid-cols-5 gap-2">
            <select required value={prkaLectId} onChange={(e) => setPrkaLectId(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg bg-white">
              <option value="">-- Pilih Pensyarah --</option>
              {data.lecturers.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.fullName}</option>)}
            </select>
            <input value={prkaCode} onChange={(e) => setPrkaCode(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg font-mono" />
            <select value={prkaType} onChange={(e) => setPrkaType(e.target.value)} className="px-2.5 py-1.5 text-xs border rounded-lg bg-white">
              <option value="PRAKTIKUM">PRAKTIKUM</option>
              <option value="INTERNSHIP">INTERNSHIP</option>
              <option value="PBS">PBS</option>
            </select>
            <input type="number" min={1} value={prkaStudents} onChange={(e) => setPrkaStudents(Number(e.target.value))} className="px-2.5 py-1.5 text-xs border rounded-lg" placeholder="Bil. Pelajar" />
            <button type="submit" className="inline-flex items-center justify-center gap-1 bg-blue-700 text-white text-xs font-semibold rounded-lg px-3 py-1.5">
              <Plus className="w-3.5 h-3.5" /> Rekod PRKA
            </button>
          </form>
        </div>
      )}

      {/* Main 2-column Workbench: Allocation Table + Live Workload Gauge Sidebar */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-2 justify-between">
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setSelectedCohortId('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${selectedCohortId === 'ALL' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'}`}
              >
                Semua ({data.teachingUnits.length})
              </button>
              {data.cohorts.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCohortId(String(c.id))}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${selectedCohortId === String(c.id) ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'}`}
                >
                  {c.code}
                </button>
              ))}
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tapis kod kursus / pensyarah..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52"
            />
          </div>

          <div className="overflow-x-auto max-h-[620px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0">
                <tr>
                  <th className="px-3 py-2.5 text-left">Kursus & Unit</th>
                  <th className="px-3 py-2.5 text-left">Pensyarah</th>
                  <th className="px-3 py-2.5 text-center">Jam & Blok</th>
                  <th className="px-3 py-2.5 text-left">Ruang & Pelajar</th>
                  <th className="px-3 py-2.5 text-right">Ubah</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUnits.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-blue-800">{u.courseCode}</span>
                        {u.isGabungan && <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold">GABUNGAN</span>}
                        {u.syncPoolName && <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">SYNC POOL</span>}
                      </div>
                      <div className="text-slate-700 truncate max-w-[260px]" title={u.label}>{u.label}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {u.assignments.length === 0 ? (
                        <span className="text-red-600 font-bold">Tiada</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {u.assignments.map((a) => (
                            <span key={a.lecturerId} className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-800">
                              {a.lecturerCode}{a.shareMode === 'SPLIT' ? ` (${Math.round(a.shareRatio * 100)}%)` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="font-bold text-slate-900">{u.weeklyHours}j</div>
                      <div className="font-mono text-[10px] text-slate-500">[{(u.splitPattern || []).join('+')}]</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-800">{ROOM_TYPE_LABELS[u.requiredRoomType] ?? u.requiredRoomType}</div>
                      <div className="text-[10px] text-slate-500">{u.effectiveHeadcount} pel. • {u.studentGroups.length} kelas</div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button onClick={() => openEdit(u)} className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 font-semibold">
                        Edit
                      </button>
                      <button onClick={() => deleteUnit(u.id)} className="p-1 text-slate-400 hover:text-red-600">
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Lecturer Workload Sidebar */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-200 font-bold text-sm text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-700" /> Meter Beban Tugas Pensyarah (Masa Nyata)
          </div>
          <div className="p-3 space-y-2 overflow-y-auto max-h-[620px]">
            {sortedWorkloads.map((w) => {
              const pct = w.maxCap > 0 ? Math.min(100, Math.round((w.totalEffectiveHours / w.maxCap) * 100)) : 100;
              const barColor =
                w.status === 'OVERLOAD'
                  ? 'bg-red-600'
                  : w.status === 'WARNING'
                    ? 'bg-amber-500'
                    : w.status === 'UNDER'
                      ? 'bg-slate-400'
                      : 'bg-emerald-600';
              return (
                <div key={w.lecturerId} className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/70">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <div className="truncate pr-2">
                      <span className="font-mono font-bold text-blue-900 mr-1.5">{w.lecturerCode}</span>
                      <span className="text-slate-700">{w.fullName}</span>
                    </div>
                    <span className={`font-bold shrink-0 ${w.status === 'OVERLOAD' ? 'text-red-700' : 'text-slate-800'}`}>
                      {w.totalEffectiveHours}j / {w.maxCap}j
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                    <span>Syarahan: {w.lectureHours}j {w.prkaEquivalentHours > 0 ? `+ PRKA: ${w.prkaEquivalentHours}j` : ''}</span>
                    <span>{w.courseCount} kursus</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {editingUnit && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-bold text-lg text-slate-900">Ubah Agihan: {editingUnit.courseCode}</h3>
            <p className="text-xs text-slate-500">{editingUnit.label}</p>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Pilih Pensyarah (Ctrl/Cmd untuk lebih daripada satu)</label>
              <select
                multiple
                value={editLectIds.map(String)}
                onChange={(e) => setEditLectIds(Array.from(e.target.selectedOptions).map((o) => Number(o.value)))}
                className="w-full h-36 border rounded-lg p-2 text-xs"
              >
                {data.lecturers.map((l) => (
                  <option key={l.id} value={l.id}>{l.code} — {l.fullName}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Mod Kongsi Jam</label>
                <select value={editShareMode} onChange={(e) => setEditShareMode(e.target.value as 'FULL' | 'SPLIT')} className="w-full px-2 py-1.5 text-xs border rounded-lg bg-white">
                  <option value="FULL">Penuh (Unit Beruniform)</option>
                  <option value="SPLIT">Bahagi Sama Rata (/)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Jenis Bilik</label>
                <select value={editRoomType} onChange={(e) => setEditRoomType(e.target.value)} className="w-full px-2 py-1.5 text-xs border rounded-lg bg-white">
                  {Object.entries(ROOM_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Pecahan Blok</label>
                <input value={editSplitText} onChange={(e) => setEditSplitText(e.target.value)} className="w-full px-2 py-1.5 text-xs border rounded-lg font-mono" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditingUnit(null)} className="px-4 py-2 rounded-lg border text-xs font-semibold">Batal</button>
              <button onClick={saveEdit} className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">Simpan Perubahan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

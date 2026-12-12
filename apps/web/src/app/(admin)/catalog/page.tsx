'use client';

import { useEffect, useState } from 'react';
import { BookOpen, Upload, Download, Plus, ExternalLink, Search, ShieldAlert } from 'lucide-react';
import { ROOM_TYPE_LABELS } from '@/lib/presets';
import { computeCourseWeeklyHours } from '@/lib/workload';

interface CourseRow {
  id: number;
  code: string;
  title: string;
  component: string;
  departmentId: number | null;
  credits: number;
  fzHours: number;
  dtHours: number;
  epHours: number;
  weeklyHoursOverride: number | null;
  requiredRoomType: string;
  emkUrl: string | null;
  requiresCertificationTag: string | null;
  requiresDomainPairingTag: string | null;
  isPrka: boolean;
}

interface DeptRow {
  id: number;
  code: string;
  name: string;
}

export default function CatalogPage() {
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [depts, setDepts] = useState<DeptRow[]>([]);
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [component, setComponent] = useState('TERAS');
  const [departmentId, setDepartmentId] = useState('');
  const [credits, setCredits] = useState(3);
  const [fzHours, setFzHours] = useState(38);
  const [dtHours, setDtHours] = useState(0);
  const [epHours, setEpHours] = useState(4);
  const [requiredRoomType, setRequiredRoomType] = useState('BILIK_KULIAH');
  const [certTag, setCertTag] = useState('');
  const [pairTag, setPairTag] = useState('');

  async function load() {
    const res = await fetch('/api/catalog');
    if (res.ok) {
      const data = await res.json();
      setCourses(data.courses || []);
      setDepts(data.departments || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMsg('Mengimport fail e-MK...');
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/catalog', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok) {
      setMsg(`✅ Berjaya import ${data.imported} kursus e-MK.${data.warnings?.length ? ` (${data.warnings.length} amaran)` : ''}`);
      load();
    } else {
      setMsg(`❌ ${data.error}`);
    }
    e.target.value = '';
  }

  async function handleAddCourse(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        title,
        component,
        departmentId: departmentId ? Number(departmentId) : null,
        credits,
        fzHours,
        dtHours,
        epHours,
        requiredRoomType,
        requiresCertificationTag: certTag || null,
        requiresDomainPairingTag: pairTag || null,
      }),
    });
    if (res.ok) {
      setMsg(`✅ Kursus ${code.toUpperCase()} berjaya ditambah.`);
      setShowAdd(false);
      setCode('');
      setTitle('');
      load();
    } else {
      const d = await res.json();
      setMsg(`❌ ${d.error}`);
    }
  }

  const deptById = new Map(depts.map((d) => [d.id, d.code]));
  const filtered = courses.filter(
    (c) =>
      c.code.toLowerCase().includes(search.toLowerCase()) ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.component.toLowerCase().includes(search.toLowerCase()),
  );

  const previewCalc = computeCourseWeeklyHours({ fzHours, dtHours, epHours });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Katalog Kursus e-MK</h1>
          <p className="text-sm text-slate-600">
            Pengiraan automatik Jam/14M, pecahan Fizikal (FZ) / Dalam Talian (DT) / e-Pembelajaran (EP), Baki Luar JW, dan syarat khas kursus.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export/emk-template"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> Muat Turun Templat e-MK (.xlsx)
          </a>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Import Excel / CSV e-MK
            <input type="file" accept=".xlsx,.csv" onChange={handleUpload} className="hidden" />
          </label>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> Tambah Kursus
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900 font-medium">
          {msg}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAddCourse} className="bg-white rounded-2xl border border-blue-200 p-6 shadow-sm space-y-4">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-700" /> Daftar Kursus e-MK Baharu
          </div>
          <div className="grid md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kod Kursus</label>
              <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="EDUP3143" className="w-full px-3 py-2 text-sm border rounded-lg font-mono" />
            </div>
            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-600 block mb-1">Nama Kursus</label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="SOSIOLOGI DALAM PENDIDIKAN" className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Jabatan Pemilik</label>
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                <option value="">-- Pilih Jabatan --</option>
                {depts.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Komponen</label>
              <select value={component} onChange={(e) => setComponent(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                {['TERAS', 'ASAS PENDIDIKAN', 'MPU', 'GENERIK', 'ELEKTIF TERAS', 'ELEKTIF TERBUKA', 'AMALAN PROFESIONAL'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kredit (KRT)</label>
              <input type="number" min={1} max={10} value={credits} onChange={(e) => setCredits(Number(e.target.value))} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Jenis Bilik Diperlukan</label>
              <select value={requiredRoomType} onChange={(e) => setRequiredRoomType(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                {Object.entries(ROOM_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Jam FZ / DT / EP (14M)</label>
              <div className="grid grid-cols-3 gap-1">
                <input type="number" value={fzHours} onChange={(e) => setFzHours(Number(e.target.value))} title="Fizikal / KTAL" className="px-2 py-2 text-xs border rounded-lg" />
                <input type="number" value={dtHours} onChange={(e) => setDtHours(Number(e.target.value))} title="Dalam Talian" className="px-2 py-2 text-xs border rounded-lg" />
                <input type="number" value={epHours} onChange={(e) => setEpHours(Number(e.target.value))} title="e-Pembelajaran" className="px-2 py-2 text-xs border rounded-lg" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Tag Penataran (Pilihan)</label>
              <input value={certTag} onChange={(e) => setCertTag(e.target.value)} placeholder="cth: PENATARAN_PKUK7043" className="w-full px-3 py-2 text-xs border rounded-lg font-mono" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Tag Pairing Bidang (Pilihan)</label>
              <input value={pairTag} onChange={(e) => setPairTag(e.target.value)} placeholder="cth: PAKK" className="w-full px-3 py-2 text-xs border rounded-lg font-mono" />
            </div>
            <div className="md:col-span-2 flex items-end justify-between bg-slate-50 px-3 py-2 rounded-lg border text-xs">
              <span>
                Pratonton: <b>{previewCalc.weeklyHours}j/minggu</b> (FZ: {previewCalc.fzWeeklyHours}j, DT: {previewCalc.dtWeeklyHours}j) • Baki Luar JW: <b>{previewCalc.jamLuarJw}j</b>
              </span>
              <button type="submit" className="px-4 py-1.5 bg-blue-700 text-white font-semibold rounded-lg">Simpan</button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kod atau nama kursus (cth: EDUP, RBTS, PKUK7043)..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="text-xs font-semibold text-slate-500">
            Menunjukkan {filtered.length} daripada {courses.length} kursus
          </div>
        </div>
        <div className="overflow-x-auto max-h-[640px]">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0">
              <tr>
                <th className="px-4 py-3 text-left">Kod</th>
                <th className="px-4 py-3 text-left">Nama Kursus</th>
                <th className="px-4 py-3 text-left">Pemilik</th>
                <th className="px-4 py-3 text-center">KRT</th>
                <th className="px-4 py-3 text-center">FZ / DT / EP</th>
                <th className="px-4 py-3 text-center">Jam/14M</th>
                <th className="px-4 py-3 text-center">Luar JW</th>
                <th className="px-4 py-3 text-left">Jenis Bilik</th>
                <th className="px-4 py-3 text-left">Syarat & e-MK</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => {
                const calc = computeCourseWeeklyHours({
                  fzHours: c.fzHours,
                  dtHours: c.dtHours,
                  epHours: c.epHours,
                  weeklyHoursOverride: c.weeklyHoursOverride,
                });
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-blue-800 text-xs">{c.code}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900 text-xs">{c.title}</div>
                      <div className="text-[11px] text-slate-500">{c.component}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold text-slate-700">
                      {c.departmentId ? deptById.get(c.departmentId) ?? '-' : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-center text-xs font-semibold">{c.credits}</td>
                    <td className="px-4 py-2.5 text-center font-mono text-xs text-slate-600">
                      {c.fzHours}/{c.dtHours}/{c.epHours}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-bold text-xs">
                        {calc.weeklyHours}j
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono text-xs">
                      <span className={calc.jamLuarJw !== 0 ? 'text-amber-700 font-bold' : 'text-slate-400'}>
                        {calc.jamLuarJw > 0 ? `+${calc.jamLuarJw}` : calc.jamLuarJw}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">
                      {ROOM_TYPE_LABELS[c.requiredRoomType] ?? c.requiredRoomType}
                    </td>
                    <td className="px-4 py-2.5 text-xs space-x-1.5">
                      {c.requiresCertificationTag && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                          <ShieldAlert className="w-3 h-3" /> Penataran
                        </span>
                      )}
                      {c.requiresDomainPairingTag && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 text-[10px] font-bold">
                          Pairing {c.requiresDomainPairingTag}
                        </span>
                      )}
                      {c.emkUrl && (
                        <a href={c.emkUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-600 hover:underline text-[11px]">
                          e-MK <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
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

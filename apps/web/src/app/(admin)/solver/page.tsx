'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Cpu, CheckCircle2, AlertTriangle, Play, ShieldCheck, Clock, ArrowRight } from 'lucide-react';

interface RunRow {
  id: number;
  name: string;
  status: string;
  isPublished: boolean;
  solverStatus: string | null;
  solveTimeMs: number | null;
  hardViolations: number;
  softPenalty: number;
  createdAt: string;
}

export default function SolverPage() {
  const [healthy, setHealthy] = useState(false);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [preflight, setPreflight] = useState<{ ok: boolean; errors: string[]; warnings: string[]; summary: Record<string, unknown> } | null>(null);
  const [running, setRunning] = useState(false);
  const [runName, setRunName] = useState('Janaan Jadual Waktu CP-SAT');
  const [timeLimit, setTimeLimit] = useState(30);
  const [weights, setWeights] = useState({
    studentGaps: 10,
    lecturerConsecutive: 15,
    afternoonOutdoor: 20,
    roomStability: 5,
    dailyBalance: 8,
    syncPoolPreferred: 30,
  });
  const [msg, setMsg] = useState('');

  async function load() {
    const res = await fetch('/api/solver');
    if (res.ok) {
      const d = await res.json();
      setHealthy(Boolean(d.solverHealthy));
      setRuns(d.runs || []);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function runPreflightCheck() {
    setMsg('');
    const res = await fetch('/api/solver', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'preflight' }),
    });
    const d = await res.json();
    if (res.ok) setPreflight(d.preflight);
    else setMsg(`❌ ${d.error}`);
  }

  async function runSolve() {
    setRunning(true);
    setMsg('Menjalankan Google OR-Tools CP-SAT Solver... Sila tunggu beberapa saat.');
    const res = await fetch('/api/solver', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'solve',
        name: runName,
        timeLimitSeconds: timeLimit,
        softWeights: weights,
      }),
    });
    const d = await res.json();
    setRunning(false);
    if (!res.ok) {
      setMsg(`❌ ${d.error}`);
      return;
    }
    if (d.solved?.status === 'OPTIMAL' || d.solved?.status === 'FEASIBLE') {
      setMsg(`✅ Penjanaan berjaya (${d.solved.status}) dalam ${d.solved.solveTimeMs}ms • ${d.solved.entries?.length} blok ditempatkan • ${d.solved.hardViolations} percanggahan keras.`);
    } else {
      setMsg(`⚠️ Solver memulangkan status ${d.solved?.status}. Semak laporan Pre-Flight untuk punca kesesakan.`);
      setPreflight({
        ok: false,
        errors: d.solved?.preflightErrors || [],
        warnings: d.solved?.preflightWarnings || [],
        summary: d.solved?.summary || {},
      });
    }
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tahap 2: Enjin Penjanaan Google OR-Tools CP-SAT</h1>
          <p className="text-sm text-slate-600">
            Menjana jadual waktu bebas percanggahan merentas pensyarah, kelas, kapasiti bilik, Sync Pool & minggu aktif (ITC-2019 bitmask).
          </p>
        </div>
        <div className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border ${healthy ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          <span className={`w-2.5 h-2.5 rounded-full ${healthy ? 'bg-emerald-500' : 'bg-red-500'}`} />
          {healthy ? 'Enjin Python CP-SAT Aktif (Port 8001)' : 'Enjin Solver Tidak Dapat Dihubungi'}
        </div>
      </div>

      {msg && <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-sm font-medium text-blue-900">{msg}</div>}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Controls & Weights */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <Cpu className="w-5 h-5 text-blue-700" /> Parameter & Pemberat Kekangan Lembut
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-semibold text-slate-600 block mb-1">Nama Janaan / Draf</label>
              <input value={runName} onChange={(e) => setRunName(e.target.value)} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Had Masa (Saat)</label>
              <input type="number" min={5} max={120} value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value))} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 pt-2">
            {[
              { k: 'afternoonOutdoor', label: 'Elak Padang/PJ Petang' },
              { k: 'syncPoolPreferred', label: 'Keutamaan Slot Kokurikulum/Pool' },
              { k: 'lecturerConsecutive', label: 'Elak Keletihan Pensyarah (>6j/hari)' },
              { k: 'dailyBalance', label: 'Imbangan Jam Harian Pelajar' },
              { k: 'roomStability', label: 'Kestabilan Bilik Kursus' },
            ].map((item) => (
              <div key={item.k} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>{item.label}</span>
                  <span className="font-mono text-blue-800">{weights[item.k as keyof typeof weights]}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={50}
                  value={weights[item.k as keyof typeof weights]}
                  onChange={(e) => setWeights({ ...weights, [item.k]: Number(e.target.value) })}
                  className="w-full accent-blue-700"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3 pt-3">
            <button
              type="button"
              onClick={runPreflightCheck}
              disabled={!healthy || running}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-700" /> 1. Semakan Pre-Flight
            </button>
            <button
              type="button"
              onClick={runSolve}
              disabled={!healthy || running}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold shadow-sm"
            >
              <Play className="w-4 h-4" /> {running ? 'Sedang Menjana...' : '2. Jana Jadual Waktu CP-SAT'}
            </button>
          </div>
        </div>

        {/* Pre-flight Report */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div className="font-bold text-slate-900 mb-3">Laporan Diagnostik Pre-Flight</div>
          {!preflight ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
              Klik <b>Semakan Pre-Flight</b> untuk mengesan kesesakan bilik, beban pensyarah atau percanggahan Sync Pool dalam &lt;100ms sebelum menjana.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className={`p-3 rounded-xl flex items-center gap-2 font-bold ${preflight.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
                {preflight.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                {preflight.ok ? 'LULUS PRE-FLIGHT — Sedia Untuk Dijana' : `GAGAL PRE-FLIGHT (${preflight.errors.length} ralat)`}
              </div>

              {preflight.errors.length > 0 && (
                <div className="space-y-1 text-red-700 bg-red-50/70 p-3 rounded-lg">
                  {preflight.errors.map((e, i) => <div key={i}>• {e}</div>)}
                </div>
              )}

              {preflight.warnings.length > 0 && (
                <div className="space-y-1 text-amber-800 bg-amber-50/70 p-3 rounded-lg">
                  <div className="font-bold mb-1">Amaran Kapasiti / Beban:</div>
                  {preflight.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}

              {preflight.summary && (
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div className="p-2.5 bg-slate-50 rounded-lg border text-center">
                    <div className="text-[10px] text-slate-500">Jumlah Blok</div>
                    <div className="text-lg font-bold text-slate-900">{String(preflight.summary.totalBlocks ?? 0)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-lg border text-center">
                    <div className="text-[10px] text-slate-500">Bilik Fizikal</div>
                    <div className="text-lg font-bold text-slate-900">{String(preflight.summary.totalPhysicalRooms ?? 0)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded-lg border text-center">
                    <div className="text-[10px] text-slate-500">Slot Terbuka/Mgg</div>
                    <div className="text-lg font-bold text-slate-900">{String(preflight.summary.openHoursPerWeek ?? 0)}j</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Run History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 font-bold text-slate-900 flex items-center gap-2">
          <Clock className="w-4 h-4 text-slate-500" /> Sejarah Janaan Jadual Waktu ({runs.length})
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-600">
            <tr>
              <th className="px-5 py-3 text-left">Nama Janaan</th>
              <th className="px-5 py-3 text-left">Status CP-SAT</th>
              <th className="px-5 py-3 text-center">Masa</th>
              <th className="px-5 py-3 text-center">Percanggahan Keras</th>
              <th className="px-5 py-3 text-center">Penalti Lembut</th>
              <th className="px-5 py-3 text-right">Buka</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.length === 0 ? (
              <tr><td colSpan={6} className="p-6 text-center text-slate-400 text-xs">Belum ada sejarah janaan.</td></tr>
            ) : (
              runs.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-900">
                    {r.name}
                    {r.isPublished && <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">RASMI</span>}
                  </td>
                  <td className="px-5 py-3 text-xs font-bold">{r.solverStatus || r.status}</td>
                  <td className="px-5 py-3 text-center font-mono text-xs">{r.solveTimeMs ? `${(r.solveTimeMs / 1000).toFixed(2)}s` : '-'}</td>
                  <td className="px-5 py-3 text-center">
                    <span className={`px-2 py-0.5 rounded font-bold text-xs ${r.hardViolations === 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
                      {r.hardViolations}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-center font-mono text-xs">{r.softPenalty}</td>
                  <td className="px-5 py-3 text-right">
                    <Link href={`/timetable?runId=${r.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline">
                      Lihat Grid <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Save, Sparkles, Plus, Trash2, Clock, Sliders } from 'lucide-react';
import { CAMPUS_PRESETS, DAY_LABELS, formatMinutes } from '@/lib/presets';
import type { BlockedSlotConfig, PrkaWeightConfig, RoleWorkloadCaps, TimeWindow } from '@/db/schema';

interface CampusConfigState {
  name: string;
  state: string;
  isoDocCode: string;
  workDays: number[];
  dayStartMin: number;
  dayEndMin: number;
  slotMinutes: number;
  lunchWindows: TimeWindow[];
  prayerWindows: TimeWindow[];
  blockedSlots: BlockedSlotConfig[];
  roleWorkloadCaps: RoleWorkloadCaps;
  prkaWeightConfig: PrkaWeightConfig;
  defaultSplitRules: Record<string, number[]>;
}

export default function CampusSettingsPage() {
  const [cfg, setCfg] = useState<CampusConfigState | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Quick add blocked slot
  const [newBlkDay, setNewBlkDay] = useState(3);
  const [newBlkStart, setNewBlkStart] = useState(840);
  const [newBlkEnd, setNewBlkEnd] = useState(960);
  const [newBlkLabel, setNewBlkLabel] = useState('Kokurikulum / Mesyuarat');

  useEffect(() => {
    fetch('/api/campus/settings')
      .then((r) => r.json())
      .then((d) => setCfg(d.campus));
  }, []);

  if (!cfg) return <div className="p-8 text-sm text-slate-500">Memuatkan tetapan kampus...</div>;

  function applyPreset(presetId: string) {
    const p = CAMPUS_PRESETS.find((x) => x.id === presetId);
    if (!p || !cfg) return;
    setCfg({
      ...cfg,
      workDays: p.workDays,
      dayStartMin: p.dayStartMin,
      dayEndMin: p.dayEndMin,
      slotMinutes: p.slotMinutes,
      lunchWindows: p.lunchWindows,
      prayerWindows: p.prayerWindows,
      blockedSlots: p.blockedSlots,
    });
    setStatusMsg(`Praset "${p.name}" telah dimuatkan. Klik Simpan Tetapan untuk mengesahkan.`);
  }

  function toggleWorkDay(day: number) {
    if (!cfg) return;
    const exists = cfg.workDays.includes(day);
    const next = exists ? cfg.workDays.filter((d) => d !== day) : [...cfg.workDays, day].sort((a, b) => a - b);
    setCfg({ ...cfg, workDays: next });
  }

  function addBlockedSlot() {
    if (!cfg || !newBlkLabel.trim()) return;
    setCfg({
      ...cfg,
      blockedSlots: [
        ...cfg.blockedSlots,
        {
          id: `blk-${Date.now()}`,
          day: newBlkDay,
          startMin: newBlkStart,
          endMin: newBlkEnd,
          label: newBlkLabel.trim(),
          scope: 'CAMPUS',
        },
      ],
    });
  }

  async function handleSave() {
    setSaving(true);
    setStatusMsg('');
    const res = await fetch('/api/campus/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
    setSaving(false);
    if (res.ok) setStatusMsg('✅ Tetapan grid waktu, had beban & formula PRKA kampus berjaya disimpan.');
    else setStatusMsg('❌ Gagal menyimpan tetapan.');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tetapan Kampus & Konfigurasi Grid Waktu</h1>
          <p className="text-sm text-slate-600">
            Sesuaikan hari bekerja, waktu rehat/solat, slot sekatan kampus dan polisi beban tugas mengikut konteks kampus IPG anda.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl shadow-sm"
        >
          <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Tetapan'}
        </button>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900 font-medium">
          {statusMsg}
        </div>
      )}

      {/* Instant Regional Presets */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex items-center gap-2 font-bold text-slate-900 mb-3">
          <Sparkles className="w-4 h-4 text-amber-600" /> Praset Pantas Wilayah IPG Malaysia
        </div>
        <div className="grid md:grid-cols-3 gap-3">
          {CAMPUS_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className="text-left p-4 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/50 transition"
            >
              <div className="font-bold text-sm text-slate-900">{p.name}</div>
              <div className="text-[11px] text-blue-700 font-semibold mt-0.5">{p.region}</div>
              <p className="text-xs text-slate-600 mt-1.5">{p.description}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Identity & Working Grid */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Clock className="w-4 h-4 text-blue-700" /> Identiti & Grid Waktu Kuliah
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-semibold text-slate-600 block mb-1">Nama Kampus (Untuk Kepala PDF Rasmi)</label>
              <input value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Negeri</label>
              <input value={cfg.state} onChange={(e) => setCfg({ ...cfg, state: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg" />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Kod Dokumen ISO / LAM-PT</label>
              <input value={cfg.isoDocCode} onChange={(e) => setCfg({ ...cfg, isoDocCode: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono" />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-600 block mb-1.5">Hari Kuliah Bekerja</label>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                const active = cfg.workDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleWorkDay(d)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      active ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {DAY_LABELS[d].ms}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Waktu Mula</label>
              <select value={cfg.dayStartMin} onChange={(e) => setCfg({ ...cfg, dayStartMin: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                {[420, 450, 480, 510].map((m) => (
                  <option key={m} value={m}>{formatMinutes(m)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Waktu Tamat</label>
              <select value={cfg.dayEndMin} onChange={(e) => setCfg({ ...cfg, dayEndMin: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                {[960, 990, 1020, 1050, 1080].map((m) => (
                  <option key={m} value={m}>{formatMinutes(m)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 block mb-1">Granulariti Grid</label>
              <select value={cfg.slotMinutes} onChange={(e) => setCfg({ ...cfg, slotMinutes: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border rounded-lg bg-white">
                <option value={30}>30 Minit</option>
                <option value={60}>60 Minit</option>
              </select>
            </div>
          </div>

          {/* Prayer Windows */}
          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-700 mb-2">Tetingkap Solat Jumaat & Rehat</div>
            <div className="space-y-1.5 text-xs">
              {cfg.prayerWindows.map((w, idx) => (
                <div key={`pw-${idx}`} className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span><b>{DAY_LABELS[w.day]?.ms}</b> {formatMinutes(w.startMin)}–{formatMinutes(w.endMin)} • {w.label}</span>
                  <button type="button" onClick={() => setCfg({ ...cfg, prayerWindows: cfg.prayerWindows.filter((_, i) => i !== idx) })} className="text-red-600 hover:underline">
                    Buang
                  </button>
                </div>
              ))}
              {cfg.lunchWindows.length > 0 && (
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">
                  Rehat Tengah Hari: {cfg.lunchWindows.map((w) => DAY_LABELS[w.day]?.short).join(', ')} ({formatMinutes(cfg.lunchWindows[0].startMin)}–{formatMinutes(cfg.lunchWindows[0].endMin)})
                </div>
              )}
            </div>
          </div>

          {/* Campus Blocked Slots */}
          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-700 mb-2">Slot Sekatan Peringkat Kampus (Perhimpunan / Mesyuarat / Koko)</div>
            <div className="space-y-1.5 mb-3">
              {cfg.blockedSlots.map((b) => (
                <div key={b.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs">
                  <span><b>{DAY_LABELS[b.day]?.ms}</b> {formatMinutes(b.startMin)}–{formatMinutes(b.endMin)} — {b.label}</span>
                  <button type="button" onClick={() => setCfg({ ...cfg, blockedSlots: cfg.blockedSlots.filter((x) => x.id !== b.id) })} className="text-red-600">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-2">
              <select value={newBlkDay} onChange={(e) => setNewBlkDay(Number(e.target.value))} className="px-2 py-1.5 text-xs border rounded-lg bg-white">
                {cfg.workDays.map((d) => <option key={d} value={d}>{DAY_LABELS[d].ms}</option>)}
              </select>
              <select value={newBlkStart} onChange={(e) => setNewBlkStart(Number(e.target.value))} className="px-2 py-1.5 text-xs border rounded-lg bg-white">
                {[480, 540, 600, 660, 720, 840, 900, 960].map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
              </select>
              <select value={newBlkEnd} onChange={(e) => setNewBlkEnd(Number(e.target.value))} className="px-2 py-1.5 text-xs border rounded-lg bg-white">
                {[540, 600, 660, 720, 780, 900, 960, 1020].map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
              </select>
              <button type="button" onClick={addBlockedSlot} className="inline-flex items-center justify-center gap-1 px-2 py-1.5 bg-slate-800 text-white text-xs font-semibold rounded-lg">
                <Plus className="w-3.5 h-3.5" /> Tambah
              </button>
              <input value={newBlkLabel} onChange={(e) => setNewBlkLabel(e.target.value)} placeholder="Label sekatan..." className="col-span-4 px-3 py-1.5 text-xs border rounded-lg" />
            </div>
          </div>
        </div>

        {/* Workload Caps & PRKA Weights */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Sliders className="w-4 h-4 text-emerald-700" /> Polisi Had Beban Tugas & Pemberat PRKA
          </div>
          <div>
            <div className="text-xs font-bold text-slate-700 mb-2">Had Maksimum Jam Seminggu Mengikut Jawatan</div>
            <div className="grid grid-cols-2 gap-3">
              {(Object.keys(cfg.roleWorkloadCaps) as Array<keyof RoleWorkloadCaps>).map((role) => (
                <div key={role} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-700">{role.replace('_', ' ')}</span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={cfg.roleWorkloadCaps[role]}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        roleWorkloadCaps: { ...cfg.roleWorkloadCaps, [role]: Number(e.target.value) },
                      })
                    }
                    className="w-16 px-2 py-1 text-right text-sm font-bold border rounded bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-700 mb-2">Formula Setara Jam Penyeliaan PRKA (Praktikum / Internship / PBS)</div>
            <div className="grid grid-cols-2 gap-3">
              {[
                { key: 'praktikumHoursPerStudent', label: 'Jam / Pelajar Praktikum' },
                { key: 'internshipHoursPerStudent', label: 'Jam / Pelajar Internship' },
                { key: 'pbsHoursPerStudent', label: 'Jam / Pelajar PBS' },
                { key: 'maxPrkaHoursCap', label: 'Had Maksimum Jam PRKA' },
              ].map((f) => (
                <div key={f.key}>
                  <label className="text-xs text-slate-600 block mb-1">{f.label}</label>
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    value={cfg.prkaWeightConfig[f.key as keyof PrkaWeightConfig]}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        prkaWeightConfig: { ...cfg.prkaWeightConfig, [f.key]: Number(e.target.value) },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-700 mb-2">Pola Pecahan Blok Sesi Lalai (Auto-Split)</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {Object.entries(cfg.defaultSplitRules).map(([hrs, pattern]) => (
                <div key={hrs} className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="font-semibold text-slate-600">{hrs} jam:</span>
                  <span className="font-mono font-bold text-blue-800">{pattern.join(' + ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

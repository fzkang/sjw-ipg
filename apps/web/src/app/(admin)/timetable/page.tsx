'use client';

import { useEffect, useMemo, useState } from 'react';
import { DndContext, useDraggable, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Unlock,
  Globe,
  Calendar,
  GripVertical,
} from 'lucide-react';
import { DAY_LABELS, formatMinutes } from '@/lib/presets';
import type { TimeWindow, BlockedSlotConfig } from '@/db/schema';

interface EntryDTO {
  id: number;
  teachingUnitId: number;
  courseCode: string;
  courseTitle: string;
  label: string;
  blockIndex: number;
  durationHours: number;
  deliveryMode: 'FIZIKAL' | 'DALAM_TALIAN';
  day: number;
  startMin: number;
  endMin: number;
  roomId: number | null;
  roomCode: string;
  roomName: string;
  roomType: string;
  roomCapacity: number;
  isLocked: boolean;
  isGabungan: boolean;
  syncPoolName: string | null;
  effectiveHeadcount: number;
  jamLuarJw: number;
  lecturerIds: number[];
  lecturerCodes: string[];
  studentGroupIds: number[];
  studentGroupCodes: string[];
}

interface TimetableData {
  campus: {
    code: string;
    name: string;
    publicToken: string;
    workDays: number[];
    dayStartMin: number;
    dayEndMin: number;
    lunchWindows: TimeWindow[];
    prayerWindows: TimeWindow[];
    blockedSlots: BlockedSlotConfig[];
  };
  session: { id: number; name: string };
  runs: Array<{ id: number; name: string; isPublished: boolean; status: string }>;
  activeRun: { id: number; name: string; isPublished: boolean; solverStatus: string | null; hardViolations: number; softPenalty: number } | null;
  entries: EntryDTO[];
  validationIssues: Array<{ severity: 'HARD' | 'SOFT'; code: string; entryIds: number[]; message: string }>;
  rooms: Array<{ id: number; code: string; name: string; roomType: string; capacity: number; isVirtual: boolean }>;
  lecturers: Array<{ id: number; code: string; fullName: string }>;
  cohorts: Array<{ id: number; code: string; name: string }>;
  studentGroups: Array<{ id: number; cohortId: number; code: string; name: string; studentCount: number }>;
}

function DraggableBlock({
  entry,
  hasHardClash,
  selected,
  onSelect,
}: {
  entry: EntryDTO;
  hasHardClash: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `entry-${entry.id}`,
    data: { entry },
  });

  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 40 } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      className={`p-2 rounded-lg border text-[11px] cursor-pointer transition select-none ${
        isDragging ? 'opacity-80 shadow-xl ring-2 ring-blue-500' : ''
      } ${
        hasHardClash
          ? 'bg-red-50 border-red-400 text-red-950'
          : entry.deliveryMode === 'DALAM_TALIAN'
            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
            : entry.syncPoolName
              ? 'bg-purple-50 border-purple-300 text-purple-950'
              : entry.isGabungan
                ? 'bg-indigo-50 border-indigo-300 text-indigo-950'
                : 'bg-blue-50 border-blue-200 text-blue-950'
      } ${selected ? 'ring-2 ring-slate-900' : ''}`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <span {...listeners} {...attributes} className="cursor-grab text-slate-400 hover:text-slate-700" title="Seret untuk pindah slot">
            <GripVertical className="w-3 h-3" />
          </span>
          <span className="font-mono font-bold truncate">{entry.courseCode}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {entry.isLocked && <Lock className="w-3 h-3 text-amber-700" />}
          <span className="text-[10px] font-semibold px-1 rounded bg-white/80">{entry.durationHours}j</span>
        </div>
      </div>
      <div className="text-[10px] text-slate-700 truncate mt-0.5">{entry.roomCode} • {entry.lecturerCodes.join('/')}</div>
      <div className="text-[9px] text-slate-500">
        {formatMinutes(entry.startMin)}–{formatMinutes(entry.endMin)}
        {entry.isGabungan ? ' • Gabung' : ''}
      </div>
    </div>
  );
}

function DroppableCell({
  id,
  blockedLabel,
  children,
}: {
  id: string;
  blockedLabel: string | null;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: Boolean(blockedLabel) });
  return (
    <td
      ref={setNodeRef}
      className={`border border-slate-200 p-1.5 align-top min-w-[118px] h-20 transition ${
        blockedLabel
          ? 'bg-slate-100/90 text-center align-middle'
          : isOver
            ? 'bg-emerald-100/80 ring-2 ring-inset ring-emerald-500'
            : 'bg-white'
      }`}
    >
      {blockedLabel ? (
        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{blockedLabel}</span>
      ) : (
        <div className="space-y-1">{children}</div>
      )}
    </td>
  );
}

export default function TimetablePage() {
  const [data, setData] = useState<TimetableData | null>(null);
  const [viewMode, setViewMode] = useState<'group' | 'lecturer' | 'room' | 'master'>('group');
  const [selectedId, setSelectedId] = useState<number>(0);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [selectedEntry, setSelectedEntry] = useState<EntryDTO | null>(null);
  const [msg, setMsg] = useState('');

  async function load(runId?: string) {
    const qs = runId ? `?runId=${runId}` : '';
    const res = await fetch(`/api/timetable${qs}`);
    if (res.ok) {
      const json: TimetableData = await res.json();
      setData(json);
      if (json.activeRun && !selectedRunId) setSelectedRunId(String(json.activeRun.id));
      if (!selectedId && json.studentGroups.length > 0) {
        const activeGrp = json.studentGroups.find((g) => json.entries.some((e) => e.studentGroupIds.includes(g.id))) ?? json.studentGroups[0];
        setSelectedId(activeGrp.id);
      }
    }
  }

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const r = sp.get('runId') || undefined;
    load(r);
  }, []);

  function switchView(mode: 'group' | 'lecturer' | 'room' | 'master') {
    setViewMode(mode);
    if (!data) return;
    if (mode === 'group' && data.studentGroups.length) setSelectedId(data.studentGroups[0].id);
    if (mode === 'lecturer' && data.lecturers.length) setSelectedId(data.lecturers[0].id);
    if (mode === 'room' && data.rooms.length) setSelectedId(data.rooms[0].id);
  }

  async function handleDragEnd(ev: DragEndEvent) {
    if (!ev.over || !data) return;
    const entry = ev.active.data.current?.entry as EntryDTO | undefined;
    if (!entry) return;
    const overId = String(ev.over.id); // format: cell-day-startMin
    const parts = overId.split('-');
    if (parts[0] !== 'cell') return;
    const newDay = Number(parts[1]);
    const newStartMin = Number(parts[2]);
    if (newDay === entry.day && newStartMin === entry.startMin) return;

    const res = await fetch('/api/timetable', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId: entry.id, day: newDay, startMin: newStartMin }),
    });
    if (res.ok) {
      setMsg(`Dipindahkan: ${entry.courseCode} → ${DAY_LABELS[newDay]?.ms} ${formatMinutes(newStartMin)}`);
      await load(selectedRunId);
    }
  }

  async function updateEntry(patch: Partial<{ roomId: number; isLocked: boolean; day: number; startMin: number }>) {
    if (!selectedEntry) return;
    const res = await fetch('/api/timetable', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId: selectedEntry.id, ...patch }),
    });
    if (res.ok) {
      setMsg(`✅ Entri ${selectedEntry.courseCode} dikemas kini.`);
      setSelectedEntry(null);
      await load(selectedRunId);
    }
  }

  async function publishActiveRun() {
    if (!data?.activeRun) return;
    const res = await fetch('/api/timetable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'publish', runId: data.activeRun.id }),
    });
    if (res.ok) {
      setMsg(`✅ Jadual "${data.activeRun.name}" kini DITERBITKAN secara rasmi ke Portal Awam & suapan .ics!`);
      await load(String(data.activeRun.id));
    }
  }

  const hours = useMemo(() => {
    if (!data) return [];
    const list: number[] = [];
    for (let m = data.campus.dayStartMin; m < data.campus.dayEndMin; m += 60) list.push(m);
    return list;
  }, [data]);

  if (!data) return <div className="p-8 text-sm text-slate-500">Memuatkan grid jadual waktu...</div>;

  const hardIssues = data.validationIssues.filter((i) => i.severity === 'HARD');
  const softIssues = data.validationIssues.filter((i) => i.severity === 'SOFT');
  const hardEntryIds = new Set(hardIssues.flatMap((i) => i.entryIds));

  const visibleEntries = data.entries.filter((e) => {
    if (viewMode === 'master') return true;
    if (viewMode === 'group') return e.studentGroupIds.includes(selectedId);
    if (viewMode === 'lecturer') return e.lecturerIds.includes(selectedId);
    if (viewMode === 'room') return e.roomId === selectedId;
    return false;
  });

  function getBlockedLabel(day: number, hStart: number): string | null {
    const hEnd = hStart + 60;
    const pw = data!.campus.prayerWindows.find((w) => w.day === day && w.startMin < hEnd && hStart < w.endMin);
    if (pw) return pw.label;
    const lw = data!.campus.lunchWindows.find((w) => w.day === day && w.startMin < hEnd && hStart < w.endMin);
    if (lw) return lw.label;
    const blk = data!.campus.blockedSlots.find((w) => w.scope === 'CAMPUS' && w.day === day && w.startMin < hEnd && hStart < w.endMin);
    if (blk) return blk.label;
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Jadual Waktu Interaktif (Seret & Lepas)</h1>
          <p className="text-sm text-slate-600">
            Seret blok kursus untuk mengubah waktu, klik blok untuk tukar bilik/kunci slot, dan semak percanggahan secara langsung.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.runs.length > 0 && (
            <select
              value={selectedRunId}
              onChange={(e) => {
                setSelectedRunId(e.target.value);
                load(e.target.value);
              }}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
            >
              {data.runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.isPublished ? '(RASMI)' : ''}
                </option>
              ))}
            </select>
          )}
          {data.activeRun && viewMode !== 'master' && (
            <a
              href={`/api/export/pdf?type=${viewMode}&id=${selectedId}&runId=${data.activeRun.id}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
            >
              <Download className="w-3.5 h-3.5" /> PDF LAM-PT
            </a>
          )}
          {data.activeRun && (
            <button
              onClick={publishActiveRun}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-sm"
            >
              <Globe className="w-3.5 h-3.5" /> {data.activeRun.isPublished ? 'Diterbitkan (Rasmi)' : 'Terbitkan Jadual'}
            </button>
          )}
        </div>
      </div>

      {msg && <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900">{msg}</div>}

      {/* Live Clash Validator Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-4 py-3">
        <div className="flex items-center gap-4 text-xs font-semibold">
          <span className={`inline-flex items-center gap-1.5 ${hardIssues.length === 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {hardIssues.length === 0 ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            Percanggahan Keras: {hardIssues.length}
          </span>
          <span className="text-amber-700">Amaran Lembut: {softIssues.length}</span>
          <span className="text-slate-500">Jumlah Entri Ditempatkan: {data.entries.length}</span>
        </div>

        {/* View Mode Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'group', label: 'Jadual Kelas' },
            { id: 'lecturer', label: 'Jadual Pensyarah' },
            { id: 'room', label: 'Jadual Bilik' },
            { id: 'master', label: 'Peta Haba Kampus' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => switchView(m.id as typeof viewMode)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${viewMode === m.id ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {hardIssues.length > 0 && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
          <div className="font-bold">Percanggahan Dikesan (Sila seret ke slot lain atau tukar bilik):</div>
          {hardIssues.slice(0, 6).map((iss, idx) => (
            <div key={idx}>• [{iss.code}] {iss.message}</div>
          ))}
        </div>
      )}

      {/* Entity Picker */}
      {viewMode !== 'master' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(Number(e.target.value))}
            className="px-3.5 py-2 text-sm font-semibold border border-slate-300 rounded-xl bg-white min-w-[340px]"
          >
            {viewMode === 'group' &&
              data.studentGroups.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name} ({g.studentCount} pel.)</option>)}
            {viewMode === 'lecturer' &&
              data.lecturers.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.fullName}</option>)}
            {viewMode === 'room' &&
              data.rooms.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name} (Kap: {r.capacity})</option>)}
          </select>

          <a
            href={`/api/ical/${data.campus.publicToken}/${viewMode}/${selectedId}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
          >
            <Calendar className="w-3.5 h-3.5" /> Muat Turun / Langgan Kalendar (.ics)
          </a>
        </div>
      )}

      {/* Timetable Grid */}
      {!data.activeRun ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Tiada jadual waktu dijana lagi. Sila buka halaman <b>Tahap 2: Penjanaan CP-SAT</b> untuk menjana jadual.
        </div>
      ) : viewMode === 'master' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto p-4">
          <div className="text-xs font-bold text-slate-700 mb-3">Peta Haba Kepadatan Slot Kampus (Bilangan Kelas Serentak)</div>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th className="p-2.5 border border-slate-700 text-left w-24">Hari</th>
                {hours.map((h) => (
                  <th key={h} className="p-2 border border-slate-700 text-center">
                    {formatMinutes(h)}–{formatMinutes(h + 60)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.campus.workDays.map((day) => (
                <tr key={day}>
                  <td className="p-2.5 border border-slate-200 font-bold bg-slate-50">{DAY_LABELS[day]?.ms}</td>
                  {hours.map((h) => {
                    const blk = getBlockedLabel(day, h);
                    const count = data.entries.filter((e) => e.day === day && e.startMin < h + 60 && h < e.endMin).length;
                    const bg = blk
                      ? 'bg-slate-100 text-slate-400'
                      : count > 22
                        ? 'bg-red-100 text-red-900 font-bold'
                        : count > 15
                          ? 'bg-amber-100 text-amber-900 font-bold'
                          : count > 0
                            ? 'bg-emerald-50 text-emerald-900 font-semibold'
                            : 'bg-white text-slate-400';
                    return (
                      <td key={h} className={`p-3 border border-slate-200 text-center ${bg}`}>
                        {blk ? blk.slice(0, 12) : `${count} sesi`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <DndContext onDragEnd={handleDragEnd}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto timetable-grid-scroll">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-blue-950 text-white text-xs">
                  <th className="p-3 border border-blue-900 text-left w-24">HARI</th>
                  {hours.map((h) => (
                    <th key={h} className="p-2.5 border border-blue-900 text-center font-semibold">
                      {formatMinutes(h)} – {formatMinutes(h + 60)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.campus.workDays.map((day) => (
                  <tr key={day}>
                    <td className="p-3 border border-slate-200 bg-slate-50 font-bold text-xs text-slate-800">
                      {DAY_LABELS[day]?.ms}
                    </td>
                    {hours.map((h) => {
                      const blk = getBlockedLabel(day, h);
                      const cellEntries = visibleEntries.filter((e) => e.day === day && e.startMin >= h && e.startMin < h + 60);
                      return (
                        <DroppableCell key={`${day}-${h}`} id={`cell-${day}-${h}`} blockedLabel={blk}>
                          {cellEntries.map((entry) => (
                            <DraggableBlock
                              key={entry.id}
                              entry={entry}
                              hasHardClash={hardEntryIds.has(entry.id)}
                              selected={selectedEntry?.id === entry.id}
                              onSelect={() => setSelectedEntry(entry)}
                            />
                          ))}
                        </DroppableCell>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DndContext>
      )}

      {/* Selected Entry Inspector Drawer */}
      {selectedEntry && (
        <div className="bg-white rounded-2xl border-2 border-blue-500 p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-blue-900">{selectedEntry.courseCode}</span>
              <span className="text-sm font-semibold text-slate-900">{selectedEntry.courseTitle}</span>
            </div>
            <div className="text-xs text-slate-600 mt-1">
              {DAY_LABELS[selectedEntry.day]?.ms} {formatMinutes(selectedEntry.startMin)}–{formatMinutes(selectedEntry.endMin)} • Pensyarah: <b>{selectedEntry.lecturerCodes.join(', ')}</b> • Pelajar: <b>{selectedEntry.effectiveHeadcount}</b> • Baki Luar JW: <b>{selectedEntry.jamLuarJw}j</b>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedEntry.roomId ?? ''}
              onChange={(e) => updateEntry({ roomId: Number(e.target.value) })}
              className="px-3 py-1.5 text-xs border rounded-lg bg-white"
            >
              {data.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name} (Kap: {r.capacity})
                </option>
              ))}
            </select>
            <button
              onClick={() => updateEntry({ isLocked: !selectedEntry.isLocked })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
            >
              {selectedEntry.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {selectedEntry.isLocked ? 'Nyahkunci Slot' : 'Kunci Slot'}
            </button>
            <button onClick={() => setSelectedEntry(null)} className="px-3 py-1.5 rounded-lg border text-xs">Tutup</button>
          </div>
        </div>
      )}
    </div>
  );
}

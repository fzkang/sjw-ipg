'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { Calendar, CalendarClock, Building2, Users, GraduationCap } from 'lucide-react';
import { DAY_LABELS, formatMinutes } from '@/lib/presets';
import type { TimeWindow, BlockedSlotConfig } from '@/db/schema';

interface PublicPayload {
  campus: {
    name: string;
    code: string;
    state: string;
    publicToken: string;
    workDays: number[];
    dayStartMin: number;
    dayEndMin: number;
    lunchWindows: TimeWindow[];
    prayerWindows: TimeWindow[];
    blockedSlots: BlockedSlotConfig[];
    isoDocCode: string;
  };
  session: { name: string };
  publishedRun: { id: number; name: string; isPublished: boolean } | null;
  entries: Array<{
    id: number;
    day: number;
    startMin: number;
    endMin: number;
    durationHours: number;
    deliveryMode: string;
    courseCode: string;
    courseTitle: string;
    label: string;
    jamLuarJw: number;
    roomId: number | null;
    roomCode: string;
    roomName: string;
    lecturerIds: number[];
    lecturerCodes: string[];
    studentGroupIds: number[];
  }>;
  studentGroups: Array<{ id: number; code: string; name: string }>;
  lecturers: Array<{ id: number; code: string; fullName: string }>;
  rooms: Array<{ id: number; code: string; name: string }>;
}

export default function PublicPortalPage() {
  const params = useParams<{ token: string }>();
  const [data, setData] = useState<PublicPayload | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'group' | 'lecturer' | 'room'>('group');
  const [targetId, setTargetId] = useState<number>(0);

  useEffect(() => {
    if (!params?.token) return;
    fetch(`/api/public/${params.token}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Tidak dijumpai');
        setData(d);
        if (d.studentGroups?.length) {
          const activeGrp =
            d.studentGroups.find((g: { id: number }) =>
              (d.entries || []).some((e: { studentGroupIds: number[] }) => e.studentGroupIds.includes(g.id)),
            ) ?? d.studentGroups[0];
          setTargetId(activeGrp.id);
        }
      })
      .catch((err) => setError(err.message));
  }, [params?.token]);

  const hours = useMemo(() => {
    if (!data) return [];
    const list: number[] = [];
    for (let m = data.campus.dayStartMin; m < data.campus.dayEndMin; m += 60) list.push(m);
    return list;
  }, [data]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center max-w-md">
          <h1 className="text-lg font-bold text-red-700 mb-2">Pautan Tidak Sah</h1>
          <p className="text-sm text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return <div className="p-10 text-center text-sm text-slate-500">Memuatkan Jadual Waktu Rasmi...</div>;

  const filtered = data.entries.filter((e) => {
    if (mode === 'group') return e.studentGroupIds.includes(targetId);
    if (mode === 'lecturer') return e.lecturerIds.includes(targetId);
    return e.roomId === targetId;
  });

  function getBlocked(day: number, hStart: number): string | null {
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
    <div className="min-h-screen bg-slate-50 pb-12">
      <header className="bg-blue-950 text-white py-6 px-6 shadow-md">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-800 rounded-xl">
              <CalendarClock className="w-6 h-6 text-blue-100" />
            </div>
            <div>
              <div className="text-xs font-semibold text-blue-300 uppercase tracking-wider">
                Portal Jadual Waktu Rasmi • {data.campus.isoDocCode}
              </div>
              <h1 className="text-xl font-bold">{data.campus.name}</h1>
              <div className="text-xs text-blue-200">{data.session.name}</div>
            </div>
          </div>

          {data.publishedRun && (
            <a
              href={`/api/ical/${data.campus.publicToken}/${mode}/${targetId}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold shadow-sm"
            >
              <Calendar className="w-4 h-4" /> Langgan Kalendar (.ics)
            </a>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 mt-6 space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex gap-2">
            {[
              { id: 'group', label: 'Jadual Kelas', icon: GraduationCap },
              { id: 'lecturer', label: 'Jadual Pensyarah', icon: Users },
              { id: 'room', label: 'Jadual Bilik', icon: Building2 },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    setMode(t.id as typeof mode);
                    if (t.id === 'group' && data.studentGroups[0]) setTargetId(data.studentGroups[0].id);
                    if (t.id === 'lecturer' && data.lecturers[0]) setTargetId(data.lecturers[0].id);
                    if (t.id === 'room' && data.rooms[0]) setTargetId(data.rooms[0].id);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold ${
                    mode === t.id ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <select
            value={targetId}
            onChange={(e) => setTargetId(Number(e.target.value))}
            className="px-3.5 py-2 text-sm font-semibold border border-slate-300 rounded-xl bg-white min-w-[300px]"
          >
            {mode === 'group' && data.studentGroups.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
            {mode === 'lecturer' && data.lecturers.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.fullName}</option>)}
            {mode === 'room' && data.rooms.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name}</option>)}
          </select>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-xs">
                <th className="p-3 border border-slate-700 text-left w-24">HARI</th>
                {hours.map((h) => (
                  <th key={h} className="p-2.5 border border-slate-700 text-center">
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
                    const blk = getBlocked(day, h);
                    const cellItems = filtered.filter((e) => e.day === day && e.startMin < h + 60 && h < e.endMin);
                    return (
                      <td key={h} className={`p-2 border border-slate-200 align-top min-w-[115px] h-20 ${blk ? 'bg-slate-100 text-center align-middle' : ''}`}>
                        {blk ? (
                          <span className="text-[10px] font-bold uppercase text-slate-400">{blk}</span>
                        ) : (
                          <div className="space-y-1">
                            {cellItems.map((item) => (
                              <div key={item.id} className="p-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px]">
                                <div className="font-mono font-bold text-blue-900">{item.courseCode}</div>
                                <div className="text-[10px] text-slate-700">{item.roomCode} • {item.lecturerCodes.join('/')}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

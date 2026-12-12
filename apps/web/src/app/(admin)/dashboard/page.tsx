import Link from 'next/link';
import { eq, desc, inArray } from 'drizzle-orm';
import {
  Users,
  Building2,
  BookOpen,
  Layers,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  CalendarDays,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import {
  db,
  campuses,
  academicSessions,
  departments,
  lecturers,
  rooms,
  courses,
  cohorts,
  studentGroups,
  teachingUnits,
  syncPools,
  timetableRuns,
} from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { DAY_LABELS, formatMinutes } from '@/lib/presets';

export default async function DashboardPage() {
  const user = await requireSessionUser();
  if (!user.activeCampusId) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
        <h1 className="text-xl font-bold mb-2">Tiada Kampus Dipilih</h1>
        <p className="text-slate-600 text-sm mb-4">Sila daftar atau pilih kampus di Konsol Super Admin.</p>
        <Link href="/super-admin" className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg">
          Buka Super Admin
        </Link>
      </div>
    );
  }

  const cid = user.activeCampusId;
  const [campus] = await db.select().from(campuses).where(eq(campuses.id, cid)).limit(1);
  const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, cid));
  const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];

  const [deptList, lectList, roomList, courseList] = await Promise.all([
    db.select().from(departments).where(eq(departments.campusId, cid)),
    db.select().from(lecturers).where(eq(lecturers.campusId, cid)),
    db.select().from(rooms).where(eq(rooms.campusId, cid)),
    db.select().from(courses).where(eq(courses.campusId, cid)),
  ]);

  const cohortList = currentSession
    ? await db.select().from(cohorts).where(eq(cohorts.sessionId, currentSession.id))
    : [];
  const cohortIds = cohortList.map((c) => c.id);
  const groupList = cohortIds.length
    ? await db.select().from(studentGroups).where(inArray(studentGroups.cohortId, cohortIds))
    : [];
  const unitList = currentSession
    ? await db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id))
    : [];
  const poolList = currentSession
    ? await db.select().from(syncPools).where(eq(syncPools.sessionId, currentSession.id))
    : [];
  const runs = currentSession
    ? await db
        .select()
        .from(timetableRuns)
        .where(eq(timetableRuns.sessionId, currentSession.id))
        .orderBy(desc(timetableRuns.id))
    : [];

  const publishedRun = runs.find((r) => r.isPublished) ?? runs.find((r) => r.status === 'COMPLETED') ?? null;
  const gabunganCount = unitList.filter((u) => u.isGabungan).length;
  const totalWeeklyHours = unitList.reduce((acc, u) => acc + u.weeklyHours, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-blue-100 text-blue-800">
              {campus.code}
            </span>
            <span className="text-xs text-slate-500">
              {campus.state} • {campus.workDays.map((d) => DAY_LABELS[d]?.short).join('–')} ({formatMinutes(campus.dayStartMin)}–{formatMinutes(campus.dayEndMin)})
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{campus.name}</h1>
          <p className="text-sm text-slate-600 mt-1">
            Sesi Aktif: <span className="font-semibold text-slate-800">{currentSession?.name ?? 'Belum Ditetapkan'}</span> • Kod Dokumen ISO: <span className="font-mono text-xs">{campus.isoDocCode}</span>
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href={`/p/${campus.publicToken}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Portal Awam
          </Link>
          <Link
            href="/solver"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shadow-sm"
          >
            <Cpu className="w-4 h-4" /> Jana Jadual CP-SAT
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Pensyarah & Pegawai', val: lectList.length, sub: `${deptList.length} Jabatan / Unit`, icon: Users, color: 'text-blue-700 bg-blue-50' },
          { label: 'Kelas / Kumpulan', val: groupList.length, sub: `${cohortList.length} Kohort Aktif`, icon: Layers, color: 'text-indigo-700 bg-indigo-50' },
          { label: 'Katalog Kursus e-MK', val: courseList.length, sub: `${totalWeeklyHours} Jam/Minggu`, icon: BookOpen, color: 'text-emerald-700 bg-emerald-50' },
          { label: 'Bilik & Ruang Fizikal', val: roomList.filter((r) => !r.isVirtual).length, sub: `+ ${roomList.filter((r) => r.isVirtual).length} Dalam Talian`, icon: Building2, color: 'text-amber-700 bg-amber-50' },
          { label: 'Unit Agihan & Pool', val: unitList.length, sub: `${gabunganCount} Gabungan • ${poolList.length} Sync Pool`, icon: CalendarDays, color: 'text-purple-700 bg-purple-50' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <div className={`p-2 rounded-lg ${card.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900">{card.val}</div>
              <div className="text-xs text-slate-500 mt-0.5">{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Timetable Publish Status & Workflow */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-4">Aliran Kerja Penjadualan SJW-IPG</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { step: '1', title: 'Tetapan Kampus & Grid Waktu', desc: 'Konfigurasi hari bekerja (Isnin–Jumaat / Ahad–Khamis), Solat Jumaat, Perhimpunan & had beban.', href: '/settings' },
              { step: '2', title: 'Katalog e-MK & Sumber Kampus', desc: 'Import kursus e-MK (FZ/DT/EP), daftar pensyarah (penataran/bidang) & inventori bilik/bengkel.', href: '/catalog' },
              { step: '3', title: 'Tahap 1: Agihan Mengajar & Guardrails', desc: 'Tetapkan pensyarah, Gabungan kelas, Sync Pool (UB/PAI-PM/Elektif), PRKA & semak amaran beban.', href: '/agihan' },
              { step: '4', title: 'Tahap 2: Penjanaan OR-Tools CP-SAT', desc: 'Jalankan semakan Pre-Flight, jana jadual tanpa percanggahan, ubah suai DnD & terbit PDF/iCal.', href: '/solver' },
            ].map((w) => (
              <Link
                key={w.step}
                href={w.href}
                className="group p-4 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="w-6 h-6 rounded-full bg-blue-900 text-white text-xs font-bold flex items-center justify-center">
                      {w.step}
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 group-hover:translate-x-0.5 transition" />
                  </div>
                  <div className="font-semibold text-sm text-slate-900">{w.title}</div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{w.desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-3">Status Jadual Waktu Terkini</h2>
            {publishedRun ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold text-emerald-900">
                      {publishedRun.isPublished ? 'DITERBITKAN (RASMI)' : 'SELESAI DIJANA (DRAF)'}
                    </div>
                    <div className="text-sm font-semibold text-emerald-800 mt-0.5">{publishedRun.name}</div>
                    <div className="text-xs text-emerald-700 mt-1">
                      Status CP-SAT: <b>{publishedRun.solverStatus}</b> • {publishedRun.solveTimeMs}ms • {publishedRun.hardViolations} percanggahan keras
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <Link href="/timetable" className="w-full text-center py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
                    Buka Grid Jadual Interaktif (DnD)
                  </Link>
                  <Link href="/reports" className="w-full text-center py-2 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold">
                    Muat Turun PDF LAM-PT & Excel Analisis
                  </Link>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-amber-900">BELUM ADA JADUAL DIJANA</div>
                  <p className="text-xs text-amber-800 mt-1">
                    Sila semak Agihan Mengajar dan jalankan Enjin CP-SAT untuk menjana jadual waktu tanpa percanggahan.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500">
            <div className="font-semibold text-slate-700 mb-1">Tetingkap Sekatan Kampus Aktif:</div>
            <ul className="space-y-1">
              {campus.prayerWindows.map((w, i) => (
                <li key={`p-${i}`}>• {DAY_LABELS[w.day]?.ms}: {formatMinutes(w.startMin)}–{formatMinutes(w.endMin)} ({w.label})</li>
              ))}
              {campus.blockedSlots.map((b) => (
                <li key={b.id}>• {DAY_LABELS[b.day]?.ms}: {formatMinutes(b.startMin)}–{formatMinutes(b.endMin)} ({b.label})</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

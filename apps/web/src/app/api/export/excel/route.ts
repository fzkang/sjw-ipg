import { NextResponse } from 'next/server';
import { eq, desc, inArray } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import {
  db,
  campuses,
  academicSessions,
  departments,
  lecturers,
  courses,
  rooms,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  prkaSupervisions,
  timetableRuns,
  scheduledEntries,
} from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { calculateLecturerWorkload } from '@/lib/workload';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;

    const [campus] = await db.select().from(campuses).where(eq(campuses.id, cid)).limit(1);
    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, cid));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!campus || !currentSession) return NextResponse.json({ error: 'Tiada sesi akademik.' }, { status: 404 });

    const [depts, lects, courseList, roomList, unitList, prkaList, runs] = await Promise.all([
      db.select().from(departments).where(eq(departments.campusId, cid)),
      db.select().from(lecturers).where(eq(lecturers.campusId, cid)),
      db.select().from(courses).where(eq(courses.campusId, cid)),
      db.select().from(rooms).where(eq(rooms.campusId, cid)),
      db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id)),
      db.select().from(prkaSupervisions).where(eq(prkaSupervisions.sessionId, currentSession.id)),
      db.select().from(timetableRuns).where(eq(timetableRuns.sessionId, currentSession.id)).orderBy(desc(timetableRuns.id)),
    ]);

    const unitIds = unitList.map((u) => u.id);
    const [tuGroups, tuAssigns] = unitIds.length
      ? await Promise.all([
          db.select().from(teachingUnitGroups).where(inArray(teachingUnitGroups.teachingUnitId, unitIds)),
          db.select().from(teachingAssignments).where(inArray(teachingAssignments.teachingUnitId, unitIds)),
        ])
      : [[], []];

    const deptById = new Map(depts.map((d) => [d.id, d]));
    const courseById = new Map(courseList.map((c) => [c.id, c]));
    const unitById = new Map(unitList.map((u) => [u.id, u]));

    const groupCountByUnit = new Map<number, number>();
    for (const tug of tuGroups) {
      groupCountByUnit.set(tug.teachingUnitId, (groupCountByUnit.get(tug.teachingUnitId) ?? 0) + 1);
    }

    const assignsByLect = new Map<number, Array<{ teachingUnitId: number; courseCode: string; weeklyHours: number; shareMode: 'FULL' | 'SPLIT'; shareRatio: number; isGabungan: boolean; groupCount: number }>>();
    for (const ta of tuAssigns) {
      const u = unitById.get(ta.teachingUnitId);
      const c = u ? courseById.get(u.courseId) : undefined;
      if (!u || !c) continue;
      if (!assignsByLect.has(ta.lecturerId)) assignsByLect.set(ta.lecturerId, []);
      assignsByLect.get(ta.lecturerId)!.push({
        teachingUnitId: u.id,
        courseCode: c.code,
        weeklyHours: u.weeklyHours,
        shareMode: ta.shareMode,
        shareRatio: ta.shareRatio,
        isGabungan: u.isGabungan,
        groupCount: groupCountByUnit.get(u.id) ?? 1,
      });
    }

    const prkaByLect = new Map<number, Array<{ prkaType: 'PRAKTIKUM' | 'INTERNSHIP' | 'PBS'; studentCount: number }>>();
    for (const p of prkaList) {
      if (!prkaByLect.has(p.lecturerId)) prkaByLect.set(p.lecturerId, []);
      prkaByLect.get(p.lecturerId)!.push({ prkaType: p.prkaType, studentCount: p.studentCount });
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SJW-IPG';

    // Sheet 1: Analisis Beban Tugas Pensyarah
    const ws1 = wb.addWorksheet('Analisis Beban Tugas');
    ws1.addRow([`ANALISIS BEBAN TUGAS MENGAJAR PENSYARAH — ${campus.name.toUpperCase()}`]);
    ws1.addRow([`${currentSession.name} | Dokumen: ${campus.isoDocCode}`]);
    ws1.addRow([]);
    const h1 = ws1.addRow([
      'Bil', 'Kod', 'Nama Pensyarah', 'Jabatan/Unit', 'Jawatan', 'Bil. Kursus',
      'Jam Syarahan', 'Pelajar PRKA', 'Setara PRKA (j)', 'Jumlah Jam Efektif', 'Had Maksimum', 'Status', 'Senarai Kursus',
    ]);
    h1.font = { bold: true };

    lects.forEach((l, idx) => {
      const w = calculateLecturerWorkload({
        lecturerId: l.id,
        lecturerCode: l.code,
        fullName: l.fullName,
        roleTier: l.roleTier,
        maxHoursOverride: l.maxHoursOverride,
        assignments: assignsByLect.get(l.id) ?? [],
        prkaSupervisions: prkaByLect.get(l.id) ?? [],
        roleCaps: campus.roleWorkloadCaps,
        prkaConfig: campus.prkaWeightConfig,
      });
      const courseCodes = Array.from(new Set((assignsByLect.get(l.id) ?? []).map((a) => a.courseCode))).join(', ');
      ws1.addRow([
        idx + 1,
        l.code,
        l.fullName,
        l.departmentId ? deptById.get(l.departmentId)?.code ?? '-' : '-',
        l.roleTier,
        w.courseCount,
        w.lectureHours,
        w.prkaStudentCount,
        w.prkaEquivalentHours,
        w.totalEffectiveHours,
        w.maxCap,
        w.status,
        courseCodes,
      ]);
    });
    ws1.columns.forEach((col) => { col.width = 18; });
    ws1.getColumn(3).width = 34;
    ws1.getColumn(13).width = 40;

    // Sheet 2: Analisis Kredit Jabatan
    const ws2 = wb.addWorksheet('Analisis Kredit Jabatan');
    ws2.addRow([`ANALISIS KREDIT & JAM PENAWARAN MENGIKUT JABATAN — ${campus.name.toUpperCase()}`]);
    ws2.addRow([]);
    const h2 = ws2.addRow(['Kod Jabatan', 'Nama Jabatan', 'Bil. Unit Pengajaran', 'Jumlah Kredit', 'Jumlah Jam/Minggu', 'Jumlah Baki Luar JW']);
    h2.font = { bold: true };

    const deptAgg = new Map<number, { units: number; credits: number; hours: number; luarJw: number }>();
    for (const u of unitList) {
      const c = courseById.get(u.courseId);
      const did = c?.departmentId ?? 0;
      const prev = deptAgg.get(did) ?? { units: 0, credits: 0, hours: 0, luarJw: 0 };
      prev.units += 1;
      prev.credits += c?.credits ?? 0;
      prev.hours += u.weeklyHours;
      prev.luarJw += u.jamLuarJw;
      deptAgg.set(did, prev);
    }
    for (const d of depts) {
      const agg = deptAgg.get(d.id);
      if (!agg) continue;
      ws2.addRow([d.code, d.name, agg.units, agg.credits, agg.hours, Math.round(agg.luarJw * 10) / 10]);
    }
    ws2.columns.forEach((col) => { col.width = 22; });
    ws2.getColumn(2).width = 42;

    // Sheet 3: Penggunaan Bilik (from published or latest completed run)
    const ws3 = wb.addWorksheet('Penggunaan Bilik');
    ws3.addRow([`LAPORAN PENGGUNAAN BILIK & RUANG — ${campus.name.toUpperCase()}`]);
    ws3.addRow([]);
    const h3 = ws3.addRow(['Kod Bilik', 'Nama Bilik', 'Jenis Ruang', 'Bangunan', 'Kapasiti', 'Jam Digunakan/Minggu', 'Peratus Penggunaan (%)']);
    h3.font = { bold: true };

    const activeRun = runs.find((r) => r.isPublished) ?? runs.find((r) => r.status === 'COMPLETED');
    const roomHours = new Map<number, number>();
    if (activeRun) {
      const entries = await db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, activeRun.id));
      for (const e of entries) {
        if (e.roomId) roomHours.set(e.roomId, (roomHours.get(e.roomId) ?? 0) + e.durationHours);
      }
    }
    for (const r of roomList) {
      const used = roomHours.get(r.id) ?? 0;
      const pct = r.isVirtual ? 0 : Math.round((used / 36) * 100);
      ws3.addRow([r.code, r.name, r.roomType, r.building, r.capacity, used, r.isVirtual ? 'Maya' : `${pct}%`]);
    }
    ws3.columns.forEach((col) => { col.width = 22; });

    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="SJW-IPG-Analisis-${campus.code}.xlsx"`,
      },
    });
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

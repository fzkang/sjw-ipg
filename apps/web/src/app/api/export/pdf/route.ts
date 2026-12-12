import { NextResponse } from 'next/server';
import { eq, desc, inArray } from 'drizzle-orm';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  db,
  campuses,
  academicSessions,
  timetableRuns,
  scheduledEntries,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  courses,
  rooms,
  lecturers,
  cohorts,
  studentGroups,
} from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { DAY_LABELS, formatMinutes } from '@/lib/presets';

export async function GET(req: Request) {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;

    const { searchParams } = new URL(req.url);
    const type = (searchParams.get('type') || 'group') as 'group' | 'lecturer' | 'room';
    const targetId = Number(searchParams.get('id'));
    const runIdParam = searchParams.get('runId') ? Number(searchParams.get('runId')) : null;

    const [campus] = await db.select().from(campuses).where(eq(campuses.id, cid)).limit(1);
    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, cid));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!campus || !currentSession) return NextResponse.json({ error: 'Tiada sesi akademik.' }, { status: 404 });

    const runs = await db
      .select()
      .from(timetableRuns)
      .where(eq(timetableRuns.sessionId, currentSession.id))
      .orderBy(desc(timetableRuns.id));
    const activeRun =
      (runIdParam ? runs.find((r) => r.id === runIdParam) : null) ??
      runs.find((r) => r.isPublished) ??
      runs.find((r) => r.status === 'COMPLETED');

    if (!activeRun) return NextResponse.json({ error: 'Tiada jadual waktu yang dijana.' }, { status: 404 });

    const [rawEntries, roomList, courseList, lectList, cohortList, unitList] = await Promise.all([
      db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, activeRun.id)),
      db.select().from(rooms).where(eq(rooms.campusId, cid)),
      db.select().from(courses).where(eq(courses.campusId, cid)),
      db.select().from(lecturers).where(eq(lecturers.campusId, cid)),
      db.select().from(cohorts).where(eq(cohorts.sessionId, currentSession.id)),
      db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id)),
    ]);

    const cohortIds = cohortList.map((c) => c.id);
    const groupList = cohortIds.length
      ? await db.select().from(studentGroups).where(inArray(studentGroups.cohortId, cohortIds))
      : [];

    const unitIds = unitList.map((u) => u.id);
    const [tuGroups, tuAssigns] = unitIds.length
      ? await Promise.all([
          db.select().from(teachingUnitGroups).where(inArray(teachingUnitGroups.teachingUnitId, unitIds)),
          db.select().from(teachingAssignments).where(inArray(teachingAssignments.teachingUnitId, unitIds)),
        ])
      : [[], []];

    const unitById = new Map(unitList.map((u) => [u.id, u]));
    const courseById = new Map(courseList.map((c) => [c.id, c]));
    const roomById = new Map(roomList.map((r) => [r.id, r]));
    const lectById = new Map(lectList.map((l) => [l.id, l]));
    const groupById = new Map(groupList.map((g) => [g.id, g]));

    const gidsByUnit = new Map<number, number[]>();
    for (const tug of tuGroups) {
      if (!gidsByUnit.has(tug.teachingUnitId)) gidsByUnit.set(tug.teachingUnitId, []);
      gidsByUnit.get(tug.teachingUnitId)!.push(tug.studentGroupId);
    }
    const lidsByUnit = new Map<number, number[]>();
    for (const ta of tuAssigns) {
      if (!lidsByUnit.has(ta.teachingUnitId)) lidsByUnit.set(ta.teachingUnitId, []);
      lidsByUnit.get(ta.teachingUnitId)!.push(ta.lecturerId);
    }

    let subtitle = '';
    if (type === 'group') {
      const g = groupById.get(targetId) ?? groupList[0];
      subtitle = `JADUAL WAKTU KELAS: ${g?.name ?? '-'} (${g?.code ?? '-'})`;
    } else if (type === 'lecturer') {
      const l = lectById.get(targetId) ?? lectList[0];
      subtitle = `JADUAL WAKTU PENSYARAH: ${l?.fullName ?? '-'} (${l?.code ?? '-'})`;
    } else {
      const r = roomById.get(targetId) ?? roomList[0];
      subtitle = `JADUAL WAKTU BILIK / RUANG: ${r?.name ?? '-'} (${r?.code ?? '-'})`;
    }

    const filtered = rawEntries.filter((e) => {
      if (type === 'room') return e.roomId === targetId;
      if (type === 'lecturer') return (lidsByUnit.get(e.teachingUnitId) ?? []).includes(targetId);
      return (gidsByUnit.get(e.teachingUnitId) ?? []).includes(targetId);
    });

    // Build A4 Landscape PDF
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(campus.name.toUpperCase(), 14, 14);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`${currentSession.name}  |  ${subtitle}`, 14, 20);
    doc.text(`No. Dokumen: ${campus.isoDocCode}`, 283, 14, { align: 'right' });

    // Hourly columns from dayStartMin to dayEndMin
    const hours: number[] = [];
    for (let m = campus.dayStartMin; m < campus.dayEndMin; m += 60) {
      hours.push(m);
    }

    const head = [['HARI', ...hours.map((m) => `${formatMinutes(m)}\n${formatMinutes(m + 60)}`)]];
    const body = campus.workDays.map((day) => {
      const row: string[] = [DAY_LABELS[day]?.ms ?? String(day)];
      for (const hStart of hours) {
        const hEnd = hStart + 60;
        const matches = filtered.filter((e) => e.day === day && e.startMin < hEnd && hStart < e.endMin);
        if (matches.length > 0) {
          const text = matches
            .map((e) => {
              const u = unitById.get(e.teachingUnitId);
              const c = u ? courseById.get(u.courseId) : undefined;
              const r = e.roomId ? roomById.get(e.roomId) : undefined;
              const lcodes = (lidsByUnit.get(e.teachingUnitId) ?? []).map((id) => lectById.get(id)?.code).join('/');
              return `${c?.code ?? '?'}\n${r?.code ?? ''}${lcodes ? ` [${lcodes}]` : ''}`;
            })
            .join('\n---\n');
          row.push(text);
        } else {
          const isPrayer = campus.prayerWindows.some((w) => w.day === day && w.startMin < hEnd && hStart < w.endMin);
          const isLunch = campus.lunchWindows.some((w) => w.day === day && w.startMin < hEnd && hStart < w.endMin);
          const blocked = campus.blockedSlots.find((w) => w.day === day && w.startMin < hEnd && hStart < w.endMin);
          row.push(isPrayer ? 'SOLAT\nJUMAAT' : isLunch ? 'REHAT' : blocked ? blocked.label.slice(0, 14) : '');
        }
      }
      return row;
    });

    autoTable(doc, {
      startY: 25,
      head,
      body,
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, halign: 'center', valign: 'middle' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 22 } },
    });

    // Course Legend Table with Jam Luar JW
    const uniqueUnits = Array.from(new Set(filtered.map((e) => e.teachingUnitId)))
      .map((uid) => unitById.get(uid))
      .filter(Boolean);

    const legendY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120) + 6;
    if (uniqueUnits.length > 0 && legendY < 165) {
      autoTable(doc, {
        startY: legendY,
        head: [['Kod', 'Nama Kursus', 'Pensyarah', 'Jam/Minggu', 'Baki Luar JW']],
        body: uniqueUnits.slice(0, 10).map((u) => {
          const c = courseById.get(u!.courseId);
          const lcodes = (lidsByUnit.get(u!.id) ?? []).map((id) => lectById.get(id)?.code).join(', ');
          return [c?.code ?? '?', c?.title ?? u!.label, lcodes || '-', `${u!.weeklyHours}j`, `${u!.jamLuarJw}j`];
        }),
        theme: 'striped',
        styles: { fontSize: 7, cellPadding: 1.5 },
        headStyles: { fillColor: [51, 65, 85] },
      });
    }

    // Official LAM-PT Signature Footer
    doc.setFontSize(8);
    doc.text('Disediakan oleh: _______________________   Disemak oleh (KJ): _______________________   Disahkan oleh (Pengarah): _______________________', 14, 198);

    const pdfBytes = doc.output('arraybuffer');
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Jadual-${campus.code}-${type}-${targetId}.pdf"`,
      },
    });
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

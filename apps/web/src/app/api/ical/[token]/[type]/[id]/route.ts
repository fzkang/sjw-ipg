import { NextResponse } from 'next/server';
import { eq, desc, inArray } from 'drizzle-orm';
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
} from '@/db';

const ICAL_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function fmtIcsDate(d: Date, mins: number): string {
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const mi = String(mins % 60).padStart(2, '0');
  return `${y}${mo}${da}T${h}${mi}00`;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string; type: string; id: string }> },
) {
  try {
    const { token, type, id } = await context.params;
    const targetId = Number(id);
    const [campus] = await db.select().from(campuses).where(eq(campuses.publicToken, token)).limit(1);
    if (!campus) return new NextResponse('Not found', { status: 404 });

    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, campus.id));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!currentSession) return new NextResponse('No session', { status: 404 });

    const runs = await db
      .select()
      .from(timetableRuns)
      .where(eq(timetableRuns.sessionId, currentSession.id))
      .orderBy(desc(timetableRuns.id));
    const run = runs.find((r) => r.isPublished) ?? runs.find((r) => r.status === 'COMPLETED');
    if (!run) return new NextResponse('No published timetable', { status: 404 });

    const [rawEntries, roomList, courseList, lectList, unitList] = await Promise.all([
      db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, run.id)),
      db.select().from(rooms).where(eq(rooms.campusId, campus.id)),
      db.select().from(courses).where(eq(courses.campusId, campus.id)),
      db.select().from(lecturers).where(eq(lecturers.campusId, campus.id)),
      db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id)),
    ]);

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

    const filtered = rawEntries.filter((e) => {
      if (type === 'room') return e.roomId === targetId;
      if (type === 'lecturer') return (lidsByUnit.get(e.teachingUnitId) ?? []).includes(targetId);
      return (gidsByUnit.get(e.teachingUnitId) ?? []).includes(targetId);
    });

    const baseDate = new Date(`${currentSession.startDate}T00:00:00Z`);
    const baseDow = baseDate.getUTCDay();

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//SJW-IPG//${campus.code}//MS`,
      'CALSCALE:GREGORIAN',
      `X-WR-CALNAME:Jadual Waktu ${campus.code} (${currentSession.name})`,
      'X-WR-TIMEZONE:Asia/Kuala_Lumpur',
    ];

    for (const e of filtered) {
      const u = unitById.get(e.teachingUnitId);
      const c = u ? courseById.get(u.courseId) : undefined;
      const r = e.roomId ? roomById.get(e.roomId) : undefined;
      const lcodes = (lidsByUnit.get(e.teachingUnitId) ?? []).map((lid) => lectById.get(lid)?.code).join(', ');

      // Find first occurrence date matching e.day
      const offsetDays = (e.day - baseDow + 7) % 7;
      const firstDate = new Date(baseDate.getTime() + offsetDays * 86400 * 1000);

      // Compute week count from activeWeekMask
      const mask = u?.activeWeekMask ?? 16383;
      let activeWeeksCount = 0;
      for (let w = 0; w < 26; w++) {
        if ((mask & (1 << w)) !== 0) activeWeeksCount++;
      }

      lines.push(
        'BEGIN:VEVENT',
        `UID:sjw-${campus.code}-run${run.id}-e${e.id}@sjw-ipg.edu.my`,
        `DTSTART;TZID=Asia/Kuala_Lumpur:${fmtIcsDate(firstDate, e.startMin)}`,
        `DTEND;TZID=Asia/Kuala_Lumpur:${fmtIcsDate(firstDate, e.endMin)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${ICAL_DAYS[e.day]};COUNT=${Math.max(1, activeWeeksCount)}`,
        `SUMMARY:${c?.code ?? 'KURSUS'} - ${c?.title ?? u?.label ?? ''}`,
        `LOCATION:${r ? `${r.code} (${r.name})` : 'TBD'}`,
        `DESCRIPTION:Pensyarah: ${lcodes || '-'} | Mod: ${e.deliveryMode} | Baki Luar JW: ${u?.jamLuarJw ?? 0}j`,
        'END:VEVENT',
      );
    }

    lines.push('END:VCALENDAR');

    return new NextResponse(lines.join('\r\n'), {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="sjw-ipg-${campus.code}-${type}-${targetId}.ics"`,
      },
    });
  } catch (err) {
    console.error(err);
    return new NextResponse('Error generating iCal feed', { status: 500 });
  }
}

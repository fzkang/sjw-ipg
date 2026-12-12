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
  cohorts,
  studentGroups,
} from '@/db';

export async function GET(_req: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const [campus] = await db.select().from(campuses).where(eq(campuses.publicToken, token)).limit(1);
    if (!campus || !campus.isActive) {
      return NextResponse.json({ error: 'Pautan jadual waktu tidak sah atau kampus tidak aktif.' }, { status: 404 });
    }

    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, campus.id));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!currentSession) return NextResponse.json({ error: 'Tiada sesi akademik aktif.' }, { status: 404 });

    const runs = await db
      .select()
      .from(timetableRuns)
      .where(eq(timetableRuns.sessionId, currentSession.id))
      .orderBy(desc(timetableRuns.id));

    const publishedRun = runs.find((r) => r.isPublished) ?? runs.find((r) => r.status === 'COMPLETED') ?? null;
    if (!publishedRun) {
      return NextResponse.json({
        campus: { name: campus.name, code: campus.code, state: campus.state, workDays: campus.workDays, dayStartMin: campus.dayStartMin, dayEndMin: campus.dayEndMin, lunchWindows: campus.lunchWindows, prayerWindows: campus.prayerWindows, blockedSlots: campus.blockedSlots, isoDocCode: campus.isoDocCode },
        session: currentSession,
        publishedRun: null,
        entries: [],
        cohorts: [],
        studentGroups: [],
        lecturers: [],
        rooms: [],
      });
    }

    const [rawEntries, roomList, courseList, lectList, cohortList, unitList] = await Promise.all([
      db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, publishedRun.id)),
      db.select().from(rooms).where(eq(rooms.campusId, campus.id)),
      db.select().from(courses).where(eq(courses.campusId, campus.id)),
      db.select().from(lecturers).where(eq(lecturers.campusId, campus.id)),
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

    const entries = rawEntries.map((e) => {
      const u = unitById.get(e.teachingUnitId);
      const c = u ? courseById.get(u.courseId) : undefined;
      const r = e.roomId ? roomById.get(e.roomId) : undefined;
      const lids = u ? lidsByUnit.get(u.id) ?? [] : [];
      return {
        id: e.id,
        day: e.day,
        startMin: e.startMin,
        endMin: e.endMin,
        durationHours: e.durationHours,
        deliveryMode: e.deliveryMode,
        courseCode: c?.code ?? '?',
        courseTitle: c?.title ?? '',
        label: u?.label ?? '',
        jamLuarJw: u?.jamLuarJw ?? 0,
        roomId: e.roomId,
        roomCode: r?.code ?? 'TBD',
        roomName: r?.name ?? '',
        lecturerIds: lids,
        lecturerCodes: lids.map((id) => lectById.get(id)?.code ?? '?'),
        studentGroupIds: u ? gidsByUnit.get(u.id) ?? [] : [],
      };
    });

    return NextResponse.json({
      campus: {
        name: campus.name,
        code: campus.code,
        state: campus.state,
        publicToken: campus.publicToken,
        workDays: campus.workDays,
        dayStartMin: campus.dayStartMin,
        dayEndMin: campus.dayEndMin,
        lunchWindows: campus.lunchWindows,
        prayerWindows: campus.prayerWindows,
        blockedSlots: campus.blockedSlots,
        isoDocCode: campus.isoDocCode,
      },
      session: currentSession,
      publishedRun: {
        id: publishedRun.id,
        name: publishedRun.name,
        isPublished: publishedRun.isPublished,
        publishedAt: publishedRun.publishedAt,
      },
      entries,
      cohorts: cohortList,
      studentGroups: groupList,
      lecturers: lectList.map((l) => ({ id: l.id, code: l.code, fullName: l.fullName })),
      rooms: roomList.map((r) => ({ id: r.id, code: r.code, name: r.name, roomType: r.roomType })),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Ralat memuatkan jadual waktu awam.' }, { status: 500 });
  }
}

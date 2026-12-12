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
  syncPools,
} from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { validateTimetableEntries } from '@/lib/validator';

export async function GET(req: Request) {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;

    const { searchParams } = new URL(req.url);
    const requestedRunId = searchParams.get('runId') ? Number(searchParams.get('runId')) : null;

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
      (requestedRunId ? runs.find((r) => r.id === requestedRunId) : null) ??
      runs.find((r) => r.isPublished) ??
      runs.find((r) => r.status === 'COMPLETED') ??
      runs[0] ??
      null;

    const [roomList, courseList, lectList, cohortList, poolList, unitList] = await Promise.all([
      db.select().from(rooms).where(eq(rooms.campusId, cid)),
      db.select().from(courses).where(eq(courses.campusId, cid)),
      db.select().from(lecturers).where(eq(lecturers.campusId, cid)),
      db.select().from(cohorts).where(eq(cohorts.sessionId, currentSession.id)),
      db.select().from(syncPools).where(eq(syncPools.sessionId, currentSession.id)),
      db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id)),
    ]);

    const cohortIds = cohortList.map((c) => c.id);
    const groupList = cohortIds.length
      ? await db.select().from(studentGroups).where(inArray(studentGroups.cohortId, cohortIds))
      : [];

    if (!activeRun) {
      return NextResponse.json({
        campus,
        session: currentSession,
        runs,
        activeRun: null,
        entries: [],
        validationIssues: [],
        rooms: roomList,
        lecturers: lectList,
        cohorts: cohortList,
        studentGroups: groupList,
      });
    }

    const rawEntries = await db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, activeRun.id));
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
    const poolById = new Map(poolList.map((p) => [p.id, p]));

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

    const enrichedEntries = rawEntries.map((e) => {
      const u = unitById.get(e.teachingUnitId);
      const c = u ? courseById.get(u.courseId) : undefined;
      const r = e.roomId ? roomById.get(e.roomId) : undefined;
      const gids = u ? gidsByUnit.get(u.id) ?? [] : [];
      const lids = u ? lidsByUnit.get(u.id) ?? [] : [];
      const effectiveHeadcount =
        u?.headcountOverride ?? (gids.reduce((acc, gid) => acc + (groupById.get(gid)?.studentCount ?? 24), 0) || 24);

      return {
        ...e,
        courseCode: c?.code ?? '?',
        courseTitle: c?.title ?? '',
        component: c?.component ?? 'TERAS',
        label: u?.label ?? '',
        isGabungan: u?.isGabungan ?? false,
        jamLuarJw: u?.jamLuarJw ?? 0,
        requiredRoomType: u?.requiredRoomType ?? 'BILIK_KULIAH',
        effectiveHeadcount,
        activeWeekMask: u?.activeWeekMask ?? 16383,
        syncPoolId: u?.syncPoolId ?? null,
        syncPoolName: u?.syncPoolId ? poolById.get(u.syncPoolId)?.name ?? null : null,
        roomCode: r?.code ?? 'TBD',
        roomName: r?.name ?? '',
        roomCapacity: r?.capacity ?? 30,
        roomType: r?.roomType ?? 'BILIK_KULIAH',
        isVirtualRoom: r?.isVirtual ?? false,
        lecturerIds: lids,
        lecturerCodes: lids.map((id) => lectById.get(id)?.code ?? '?'),
        studentGroupIds: gids,
        studentGroupCodes: gids.map((id) => groupById.get(id)?.code ?? '?'),
      };
    });

    const validationIssues = validateTimetableEntries({
      entries: enrichedEntries,
      workDays: campus.workDays,
      dayStartMin: campus.dayStartMin,
      dayEndMin: campus.dayEndMin,
      lunchWindows: campus.lunchWindows,
      prayerWindows: campus.prayerWindows,
      blockedSlots: campus.blockedSlots,
    });

    return NextResponse.json({
      campus,
      session: currentSession,
      runs,
      activeRun,
      entries: enrichedEntries,
      validationIssues,
      rooms: roomList,
      lecturers: lectList,
      cohorts: cohortList,
      studentGroups: groupList,
    });
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    await requireSessionUser();
    const body = await req.json();
    const entryId = Number(body.entryId);
    if (!entryId) return NextResponse.json({ error: 'entryId diperlukan.' }, { status: 400 });

    const [existing] = await db.select().from(scheduledEntries).where(eq(scheduledEntries.id, entryId)).limit(1);
    if (!existing) return NextResponse.json({ error: 'Entri jadual tidak dijumpai.' }, { status: 404 });

    const nextDay = body.day !== undefined ? Number(body.day) : existing.day;
    const nextStartMin = body.startMin !== undefined ? Number(body.startMin) : existing.startMin;
    const nextEndMin = nextStartMin + existing.durationHours * 60;
    const nextRoomId = body.roomId !== undefined ? Number(body.roomId) : existing.roomId;
    const nextLocked = body.isLocked !== undefined ? Boolean(body.isLocked) : existing.isLocked;

    const [updated] = await db
      .update(scheduledEntries)
      .set({
        day: nextDay,
        startMin: nextStartMin,
        endMin: nextEndMin,
        roomId: nextRoomId,
        isLocked: nextLocked,
      })
      .where(eq(scheduledEntries.id, entryId))
      .returning();

    return NextResponse.json({ entry: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 400 });
  }
}

export async function POST(req: Request) {
  try {
    await requireSessionUser();
    const body = await req.json();
    if (body.action === 'publish' && body.runId) {
      const runId = Number(body.runId);
      const [run] = await db.select().from(timetableRuns).where(eq(timetableRuns.id, runId)).limit(1);
      if (!run) return NextResponse.json({ error: 'Run tidak dijumpai.' }, { status: 404 });

      // Unpublish other runs in same session, then publish this run
      await db
        .update(timetableRuns)
        .set({ isPublished: false })
        .where(eq(timetableRuns.sessionId, run.sessionId));

      const [published] = await db
        .update(timetableRuns)
        .set({ isPublished: true, publishedAt: new Date() })
        .where(eq(timetableRuns.id, runId))
        .returning();

      return NextResponse.json({ run: published });
    }
    return NextResponse.json({ error: 'Tindakan tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 400 });
  }
}

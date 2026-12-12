import { eq, inArray } from 'drizzle-orm';
import {
  db,
  campuses,
  academicSessions,
  courses,
  rooms,
  lecturers,
  studentGroups,
  cohorts,
  syncPools,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  scheduledEntries,
} from '@/db';

export async function buildSolverPayload(campusId: number, sessionId: number, baseRunId?: number | null) {
  const [campus] = await db.select().from(campuses).where(eq(campuses.id, campusId)).limit(1);
  const [session] = await db.select().from(academicSessions).where(eq(academicSessions.id, sessionId)).limit(1);
  if (!campus || !session) throw new Error('Kampus atau sesi akademik tidak dijumpai.');

  const [roomList, courseList, lectList, cohortList, poolList, unitList] = await Promise.all([
    db.select().from(rooms).where(eq(rooms.campusId, campusId)),
    db.select().from(courses).where(eq(courses.campusId, campusId)),
    db.select().from(lecturers).where(eq(lecturers.campusId, campusId)),
    db.select().from(cohorts).where(eq(cohorts.sessionId, sessionId)),
    db.select().from(syncPools).where(eq(syncPools.sessionId, sessionId)),
    db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, sessionId)),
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

  // Optional locked placements from a previous run
  const lockedMap = new Map<string, { day: number; startMin: number; roomId: number | null }>();
  if (baseRunId) {
    const prevEntries = await db.select().from(scheduledEntries).where(eq(scheduledEntries.runId, baseRunId));
    for (const pe of prevEntries) {
      if (pe.isLocked) {
        lockedMap.set(`tu-${pe.teachingUnitId}-b${pe.blockIndex}`, {
          day: pe.day,
          startMin: pe.startMin,
          roomId: pe.roomId,
        });
      }
    }
  }

  const courseById = new Map(courseList.map((c) => [c.id, c]));
  const lectById = new Map(lectList.map((l) => [l.id, l]));
  const groupById = new Map(groupList.map((g) => [g.id, g]));

  const gidsByUnit = new Map<number, number[]>();
  for (const tug of tuGroups) {
    if (!gidsByUnit.has(tug.teachingUnitId)) gidsByUnit.set(tug.teachingUnitId, []);
    gidsByUnit.get(tug.teachingUnitId)!.push(tug.studentGroupId);
  }

  const assignsByUnit = new Map<number, number[]>();
  for (const ta of tuAssigns) {
    if (!assignsByUnit.has(ta.teachingUnitId)) assignsByUnit.set(ta.teachingUnitId, []);
    assignsByUnit.get(ta.teachingUnitId)!.push(ta.lecturerId);
  }

  const blocks: Array<Record<string, unknown>> = [];

  for (const u of unitList) {
    if (u.weeklyHours <= 0) continue;
    const course = courseById.get(u.courseId);
    const gids = gidsByUnit.get(u.id) ?? [];
    const lids = assignsByUnit.get(u.id) ?? [];
    const headcount =
      u.headcountOverride ??
      (gids.reduce((acc, gid) => acc + (groupById.get(gid)?.studentCount ?? 24), 0) || 24);

    const pattern = Array.isArray(u.splitPattern) && u.splitPattern.length > 0 ? u.splitPattern : [u.weeklyHours];
    let remainingDt = u.dtWeeklyHours || 0;

    for (let idx = 0; idx < pattern.length; idx++) {
      const dur = pattern[idx];
      if (!dur || dur <= 0) continue;
      // Assign trailing blocks to DALAM_TALIAN if unit has DT weekly hours
      let deliveryMode: 'FIZIKAL' | 'DALAM_TALIAN' = 'FIZIKAL';
      if (remainingDt >= dur && idx === pattern.length - 1) {
        deliveryMode = 'DALAM_TALIAN';
        remainingDt -= dur;
      }

      const blockKey = `tu-${u.id}-b${idx}`;
      const locked = lockedMap.get(blockKey);

      blocks.push({
        blockKey,
        teachingUnitId: u.id,
        courseCode: course?.code ?? 'COURSE',
        label: u.label,
        blockIndex: idx,
        durationHours: dur,
        deliveryMode,
        requiredRoomType: deliveryMode === 'DALAM_TALIAN' ? 'DALAM_TALIAN' : u.requiredRoomType,
        effectiveHeadcount: headcount,
        activeWeekMask: u.activeWeekMask,
        syncPoolId: u.syncPoolId,
        lecturerIds: lids,
        lecturerCodes: lids.map((id) => lectById.get(id)?.code ?? String(id)),
        studentGroupIds: gids,
        isLocked: Boolean(locked),
        lockedDay: locked?.day ?? null,
        lockedStartMin: locked?.startMin ?? null,
        lockedRoomId: locked?.roomId ?? null,
      });
    }
  }

  return {
    campus,
    session,
    payload: {
      grid: {
        workDays: campus.workDays,
        dayStartMin: campus.dayStartMin,
        dayEndMin: campus.dayEndMin,
        slotMinutes: campus.slotMinutes,
        lunchWindows: campus.lunchWindows,
        prayerWindows: campus.prayerWindows,
        blockedSlots: campus.blockedSlots
          .filter((b) => b.scope === 'CAMPUS')
          .map((b) => ({ day: b.day, startMin: b.startMin, endMin: b.endMin, label: b.label })),
      },
      rooms: roomList
        .filter((r) => r.isActive)
        .map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          roomType: r.roomType,
          capacity: r.capacity,
          isVirtual: r.isVirtual,
        })),
      syncPools: poolList.map((p) => ({
        id: p.id,
        name: p.name,
        poolType: p.poolType,
        preferredDay: p.preferredDay,
        preferredStartMin: p.preferredStartMin,
      })),
      blocks,
    },
  };
}

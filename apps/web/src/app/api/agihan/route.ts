import { NextResponse } from 'next/server';
import { eq, asc, inArray } from 'drizzle-orm';
import {
  db,
  campuses,
  academicSessions,
  cohorts,
  studentGroups,
  courses,
  lecturers,
  rooms,
  syncPools,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  prkaSupervisions,
} from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { calculateLecturerWorkload, computeSplitPattern, buildWeekBitmask } from '@/lib/workload';
import { evaluateAllocationGuardrails } from '@/lib/guardrails';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;

    const [campus] = await db.select().from(campuses).where(eq(campuses.id, cid)).limit(1);
    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, cid));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!currentSession || !campus) {
      return NextResponse.json({ error: 'Tiada sesi akademik aktif.' }, { status: 404 });
    }

    const [cohortList, courseList, lectList, roomList, poolList, unitList, prkaList] = await Promise.all([
      db.select().from(cohorts).where(eq(cohorts.sessionId, currentSession.id)).orderBy(asc(cohorts.id)),
      db.select().from(courses).where(eq(courses.campusId, cid)).orderBy(asc(courses.code)),
      db.select().from(lecturers).where(eq(lecturers.campusId, cid)).orderBy(asc(lecturers.code)),
      db.select().from(rooms).where(eq(rooms.campusId, cid)),
      db.select().from(syncPools).where(eq(syncPools.sessionId, currentSession.id)).orderBy(asc(syncPools.id)),
      db.select().from(teachingUnits).where(eq(teachingUnits.sessionId, currentSession.id)).orderBy(asc(teachingUnits.id)),
      db.select().from(prkaSupervisions).where(eq(prkaSupervisions.sessionId, currentSession.id)),
    ]);

    const cohortIds = cohortList.map((c) => c.id);
    const groupList = cohortIds.length
      ? await db.select().from(studentGroups).where(inArray(studentGroups.cohortId, cohortIds)).orderBy(asc(studentGroups.id))
      : [];

    const unitIds = unitList.map((u) => u.id);
    const [tuGroups, tuAssigns] = unitIds.length
      ? await Promise.all([
          db.select().from(teachingUnitGroups).where(inArray(teachingUnitGroups.teachingUnitId, unitIds)),
          db.select().from(teachingAssignments).where(inArray(teachingAssignments.teachingUnitId, unitIds)),
        ])
      : [[], []];

    const courseById = new Map(courseList.map((c) => [c.id, c]));
    const lectById = new Map(lectList.map((l) => [l.id, l]));
    const groupById = new Map(groupList.map((g) => [g.id, g]));
    const poolById = new Map(poolList.map((p) => [p.id, p]));

    const groupsByUnit = new Map<number, number[]>();
    for (const tug of tuGroups) {
      if (!groupsByUnit.has(tug.teachingUnitId)) groupsByUnit.set(tug.teachingUnitId, []);
      groupsByUnit.get(tug.teachingUnitId)!.push(tug.studentGroupId);
    }

    const assignsByUnit = new Map<number, typeof tuAssigns>();
    for (const ta of tuAssigns) {
      if (!assignsByUnit.has(ta.teachingUnitId)) assignsByUnit.set(ta.teachingUnitId, []);
      assignsByUnit.get(ta.teachingUnitId)!.push(ta);
    }

    const enrichedUnits = unitList.map((u) => {
      const course = courseById.get(u.courseId);
      const gids = groupsByUnit.get(u.id) ?? [];
      const grps = gids.map((gid) => groupById.get(gid)).filter(Boolean);
      const summedHeadcount = grps.reduce((sum, g) => sum + (g?.studentCount ?? 24), 0);
      const effectiveHeadcount = u.headcountOverride ?? (summedHeadcount || 24);
      const assigns = (assignsByUnit.get(u.id) ?? []).map((a) => {
        const l = lectById.get(a.lecturerId);
        return {
          ...a,
          lecturerCode: l?.code ?? '?',
          lecturerName: l?.fullName ?? 'Unknown',
        };
      });

      return {
        ...u,
        courseCode: course?.code ?? '?',
        courseTitle: course?.title ?? '',
        credits: course?.credits ?? 3,
        component: course?.component ?? 'TERAS',
        requiresCertificationTag: course?.requiresCertificationTag ?? null,
        requiresDomainPairingTag: course?.requiresDomainPairingTag ?? null,
        syncPoolName: u.syncPoolId ? poolById.get(u.syncPoolId)?.name ?? null : null,
        studentGroupIds: gids,
        studentGroups: grps.map((g) => ({ id: g!.id, code: g!.code, name: g!.name, cohortId: g!.cohortId, studentCount: g!.studentCount })),
        effectiveHeadcount,
        assignments: assigns,
      };
    });

    // Compute real-time workloads for all lecturers
    const assignsByLect = new Map<number, Array<{ teachingUnitId: number; courseCode: string; weeklyHours: number; shareMode: 'FULL' | 'SPLIT'; shareRatio: number; isGabungan: boolean; groupCount: number }>>();
    for (const u of enrichedUnits) {
      for (const a of u.assignments) {
        if (!assignsByLect.has(a.lecturerId)) assignsByLect.set(a.lecturerId, []);
        assignsByLect.get(a.lecturerId)!.push({
          teachingUnitId: u.id,
          courseCode: u.courseCode,
          weeklyHours: u.weeklyHours,
          shareMode: a.shareMode,
          shareRatio: a.shareRatio,
          isGabungan: u.isGabungan,
          groupCount: u.studentGroupIds.length,
        });
      }
    }

    const prkaByLect = new Map<number, Array<{ prkaType: 'PRAKTIKUM' | 'INTERNSHIP' | 'PBS'; studentCount: number }>>();
    for (const p of prkaList) {
      if (!prkaByLect.has(p.lecturerId)) prkaByLect.set(p.lecturerId, []);
      prkaByLect.get(p.lecturerId)!.push({ prkaType: p.prkaType, studentCount: p.studentCount });
    }

    const workloads = lectList.map((l) =>
      calculateLecturerWorkload({
        lecturerId: l.id,
        lecturerCode: l.code,
        fullName: l.fullName,
        roleTier: l.roleTier,
        maxHoursOverride: l.maxHoursOverride,
        assignments: assignsByLect.get(l.id) ?? [],
        prkaSupervisions: prkaByLect.get(l.id) ?? [],
        roleCaps: campus.roleWorkloadCaps,
        prkaConfig: campus.prkaWeightConfig,
      }),
    );

    const maxCapacityByType: Record<string, number> = {};
    for (const r of roomList) {
      if (!r.isActive) continue;
      maxCapacityByType[r.roomType] = Math.max(maxCapacityByType[r.roomType] ?? 0, r.capacity);
    }
    // Allow BILIK_KULIAH & SURAU fallback to DEWAN
    if (maxCapacityByType['DEWAN']) {
      maxCapacityByType['BILIK_KULIAH'] = Math.max(maxCapacityByType['BILIK_KULIAH'] ?? 0, maxCapacityByType['DEWAN']);
      maxCapacityByType['SURAU'] = Math.max(maxCapacityByType['SURAU'] ?? 0, maxCapacityByType['DEWAN']);
    }

    const guardrails = evaluateAllocationGuardrails({
      units: enrichedUnits.map((u) => ({
        id: u.id,
        label: u.label,
        courseCode: u.courseCode,
        weeklyHours: u.weeklyHours,
        jamLuarJw: u.jamLuarJw,
        syncPoolId: u.syncPoolId,
        syncPoolName: u.syncPoolName,
        requiredRoomType: u.requiredRoomType,
        effectiveHeadcount: u.effectiveHeadcount,
        requiresCertificationTag: u.requiresCertificationTag,
        requiresDomainPairingTag: u.requiresDomainPairingTag,
        assignedLecturers: u.assignments
          .map((a) => lectById.get(a.lecturerId))
          .filter(Boolean)
          .map((l) => ({
            id: l!.id,
            code: l!.code,
            fullName: l!.fullName,
            certifications: l!.certifications,
            domainTags: l!.domainTags,
          })),
      })),
      workloads,
      roomCaps: { maxCapacityByType },
    });

    return NextResponse.json({
      session: currentSession,
      cohorts: cohortList,
      studentGroups: groupList,
      courses: courseList,
      lecturers: lectList,
      syncPools: poolList,
      teachingUnits: enrichedUnits,
      prkaSupervisions: prkaList,
      workloads,
      guardrails,
    });
  } catch (err) {
    console.error(err);
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;
    const [campus] = await db.select().from(campuses).where(eq(campuses.id, cid)).limit(1);
    const body = await req.json();

    if (body.action === 'createSyncPool') {
      const [pool] = await db
        .insert(syncPools)
        .values({
          sessionId: Number(body.sessionId),
          cohortId: body.cohortId ? Number(body.cohortId) : null,
          name: String(body.name).trim(),
          poolType: body.poolType || 'ELEKTIF_TERAS',
          preferredDay: body.preferredDay != null && body.preferredDay !== '' ? Number(body.preferredDay) : null,
          preferredStartMin: body.preferredStartMin != null && body.preferredStartMin !== '' ? Number(body.preferredStartMin) : null,
        })
        .returning();
      return NextResponse.json({ syncPool: pool }, { status: 201 });
    }

    if (body.action === 'createPrka') {
      const [created] = await db
        .insert(prkaSupervisions)
        .values({
          sessionId: Number(body.sessionId),
          lecturerId: Number(body.lecturerId),
          courseCode: String(body.courseCode || 'PRKA3245').trim().toUpperCase(),
          prkaType: body.prkaType || 'PRAKTIKUM',
          studentGroupId: body.studentGroupId ? Number(body.studentGroupId) : null,
          studentCount: Number(body.studentCount || 1),
        })
        .returning();
      return NextResponse.json({ prka: created }, { status: 201 });
    }

    if (body.action === 'createUnit') {
      const [course] = await db.select().from(courses).where(eq(courses.id, Number(body.courseId))).limit(1);
      if (!course) return NextResponse.json({ error: 'Kursus tidak dijumpai.' }, { status: 404 });

      const groupIds: number[] = Array.isArray(body.studentGroupIds) ? body.studentGroupIds.map(Number) : [];
      const lecturerIds: number[] = Array.isArray(body.lecturerIds) ? body.lecturerIds.map(Number) : [];
      const weeklyHours = Number(body.weeklyHours ?? course.weeklyHoursOverride ?? 3);
      const splitPattern = computeSplitPattern(weeklyHours, campus.defaultSplitRules, body.splitPattern);
      const weekMask = buildWeekBitmask(Number(body.startWeek || 1), Number(body.endWeek || 14), body.awayWeeks || []);

      const [unit] = await db
        .insert(teachingUnits)
        .values({
          sessionId: Number(body.sessionId),
          courseId: course.id,
          syncPoolId: body.syncPoolId ? Number(body.syncPoolId) : null,
          label: body.label?.trim() || `${course.code} — ${groupIds.length > 1 ? `Gabungan (${groupIds.length} kelas)` : 'Kelas'}`,
          isGabungan: groupIds.length > 1 || Boolean(body.isGabungan),
          headcountOverride: body.headcountOverride ? Number(body.headcountOverride) : null,
          weeklyHours,
          fzWeeklyHours: Number(body.fzWeeklyHours ?? weeklyHours),
          dtWeeklyHours: Number(body.dtWeeklyHours ?? 0),
          jamLuarJw: Number(body.jamLuarJw ?? 0),
          splitPattern,
          requiredRoomType: body.requiredRoomType || course.requiredRoomType,
          activeWeekMask: weekMask,
        })
        .returning();

      for (const gid of groupIds) {
        await db.insert(teachingUnitGroups).values({ teachingUnitId: unit.id, studentGroupId: gid }).onConflictDoNothing();
      }

      const shareMode: 'FULL' | 'SPLIT' = body.shareMode === 'SPLIT' && lecturerIds.length > 1 ? 'SPLIT' : 'FULL';
      const shareRatio = shareMode === 'SPLIT' ? 1 / lecturerIds.length : 1.0;
      for (const lid of lecturerIds) {
        await db
          .insert(teachingAssignments)
          .values({ teachingUnitId: unit.id, lecturerId: lid, shareMode, shareRatio })
          .onConflictDoNothing();
      }

      return NextResponse.json({ teachingUnit: unit }, { status: 201 });
    }

    return NextResponse.json({ error: 'Tindakan agihan tidak dikenali.' }, { status: 400 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Gagal menyimpan agihan.' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    await requireSessionUser();
    const body = await req.json();
    const unitId = Number(body.teachingUnitId);
    if (!unitId) return NextResponse.json({ error: 'teachingUnitId diperlukan.' }, { status: 400 });

    const updates: Record<string, unknown> = {};
    if (body.label !== undefined) updates.label = body.label;
    if (body.weeklyHours !== undefined) updates.weeklyHours = Number(body.weeklyHours);
    if (body.fzWeeklyHours !== undefined) updates.fzWeeklyHours = Number(body.fzWeeklyHours);
    if (body.dtWeeklyHours !== undefined) updates.dtWeeklyHours = Number(body.dtWeeklyHours);
    if (body.splitPattern !== undefined) updates.splitPattern = body.splitPattern;
    if (body.requiredRoomType !== undefined) updates.requiredRoomType = body.requiredRoomType;
    if (body.syncPoolId !== undefined) updates.syncPoolId = body.syncPoolId ? Number(body.syncPoolId) : null;
    if (body.headcountOverride !== undefined) updates.headcountOverride = body.headcountOverride ? Number(body.headcountOverride) : null;

    if (Object.keys(updates).length > 0) {
      await db.update(teachingUnits).set(updates).where(eq(teachingUnits.id, unitId));
    }

    if (Array.isArray(body.lecturerIds)) {
      await db.delete(teachingAssignments).where(eq(teachingAssignments.teachingUnitId, unitId));
      const lectIds: number[] = body.lecturerIds.map(Number);
      const shareMode: 'FULL' | 'SPLIT' = body.shareMode === 'SPLIT' && lectIds.length > 1 ? 'SPLIT' : 'FULL';
      const shareRatio = shareMode === 'SPLIT' ? 1 / lectIds.length : 1.0;
      for (const lid of lectIds) {
        await db
          .insert(teachingAssignments)
          .values({ teachingUnitId: unitId, lecturerId: lid, shareMode, shareRatio })
          .onConflictDoNothing();
      }
    }

    if (Array.isArray(body.studentGroupIds)) {
      await db.delete(teachingUnitGroups).where(eq(teachingUnitGroups.teachingUnitId, unitId));
      const gids: number[] = body.studentGroupIds.map(Number);
      for (const gid of gids) {
        await db.insert(teachingUnitGroups).values({ teachingUnitId: unitId, studentGroupId: gid }).onConflictDoNothing();
      }
      await db.update(teachingUnits).set({ isGabungan: gids.length > 1 }).where(eq(teachingUnits.id, unitId));
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Gagal mengemas kini unit pengajaran.' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    await requireSessionUser();
    const { searchParams } = new URL(req.url);
    const entity = searchParams.get('entity') || 'unit';
    const id = Number(searchParams.get('id'));
    if (!id) return NextResponse.json({ error: 'id diperlukan.' }, { status: 400 });

    if (entity === 'prka') await db.delete(prkaSupervisions).where(eq(prkaSupervisions.id, id));
    else if (entity === 'syncPool') await db.delete(syncPools).where(eq(syncPools.id, id));
    else await db.delete(teachingUnits).where(eq(teachingUnits.id, id));

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 400 });
  }
}

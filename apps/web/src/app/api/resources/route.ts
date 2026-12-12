import { NextResponse } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db, departments, lecturers, rooms, academicSessions, cohorts, studentGroups } from '@/db';
import { requireSessionUser } from '@/lib/auth';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) {
      return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    }
    const cid = user.activeCampusId;

    const [depts, lects, roomList, sessions] = await Promise.all([
      db.select().from(departments).where(eq(departments.campusId, cid)).orderBy(asc(departments.code)),
      db.select().from(lecturers).where(eq(lecturers.campusId, cid)).orderBy(asc(lecturers.code)),
      db.select().from(rooms).where(eq(rooms.campusId, cid)).orderBy(asc(rooms.roomType), asc(rooms.code)),
      db.select().from(academicSessions).where(eq(academicSessions.campusId, cid)).orderBy(asc(academicSessions.id)),
    ]);

    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0] ?? null;
    const cohortList = currentSession
      ? await db.select().from(cohorts).where(eq(cohorts.sessionId, currentSession.id)).orderBy(asc(cohorts.id))
      : [];

    const allGroups = cohortList.length
      ? await db.select().from(studentGroups).orderBy(asc(studentGroups.id))
      : [];
    const cohortIds = new Set(cohortList.map((c) => c.id));
    const filteredGroups = allGroups.filter((g) => cohortIds.has(g.cohortId));

    return NextResponse.json({
      departments: depts,
      lecturers: lects,
      rooms: roomList,
      sessions,
      currentSession,
      cohorts: cohortList,
      studentGroups: filteredGroups,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });
    const cid = user.activeCampusId;
    const body = await req.json();

    if (body.entity === 'department') {
      const [created] = await db
        .insert(departments)
        .values({
          campusId: cid,
          code: String(body.code).trim().toUpperCase(),
          name: String(body.name).trim(),
          isAcademic: body.isAcademic !== false,
        })
        .returning();
      return NextResponse.json({ department: created }, { status: 201 });
    }

    if (body.entity === 'lecturer') {
      const [created] = await db
        .insert(lecturers)
        .values({
          campusId: cid,
          code: String(body.code).trim().toUpperCase(),
          fullName: String(body.fullName).trim(),
          departmentId: body.departmentId ? Number(body.departmentId) : null,
          roleTier: body.roleTier || 'PENSYARAH',
          maxHoursOverride: body.maxHoursOverride ? Number(body.maxHoursOverride) : null,
          certifications: Array.isArray(body.certifications) ? body.certifications : [],
          domainTags: Array.isArray(body.domainTags) ? body.domainTags : [],
        })
        .returning();
      return NextResponse.json({ lecturer: created }, { status: 201 });
    }

    if (body.entity === 'room') {
      const [created] = await db
        .insert(rooms)
        .values({
          campusId: cid,
          code: String(body.code).trim().toUpperCase(),
          name: String(body.name).trim(),
          building: String(body.building || 'Blok Akademik').trim(),
          roomType: body.roomType || 'BILIK_KULIAH',
          capacity: Number(body.capacity || 30),
          isVirtual: body.roomType === 'DALAM_TALIAN' || Boolean(body.isVirtual),
        })
        .returning();
      return NextResponse.json({ room: created }, { status: 201 });
    }

    if (body.entity === 'cohort') {
      const [created] = await db
        .insert(cohorts)
        .values({
          sessionId: Number(body.sessionId),
          code: String(body.code).trim().toUpperCase(),
          name: String(body.name).trim(),
          programme: body.programme || 'PISMP',
          startWeek: Number(body.startWeek || 1),
          endWeek: Number(body.endWeek || 14),
          awayWeeks: Array.isArray(body.awayWeeks) ? body.awayWeeks : [],
        })
        .returning();
      return NextResponse.json({ cohort: created }, { status: 201 });
    }

    if (body.entity === 'studentGroup') {
      const [created] = await db
        .insert(studentGroups)
        .values({
          cohortId: Number(body.cohortId),
          code: String(body.code).trim().toUpperCase(),
          name: String(body.name).trim(),
          studentCount: Number(body.studentCount || 24),
          isOffCampus: Boolean(body.isOffCampus),
        })
        .returning();
      return NextResponse.json({ studentGroup: created }, { status: 201 });
    }

    return NextResponse.json({ error: 'Entiti tidak dikenali.' }, { status: 400 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Gagal menyimpan rekod (kod mungkin sudah wujud).' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    await requireSessionUser();
    const body = await req.json();

    if (body.entity === 'lecturer' && body.id) {
      const [updated] = await db
        .update(lecturers)
        .set({
          fullName: body.fullName,
          departmentId: body.departmentId ?? null,
          roleTier: body.roleTier,
          maxHoursOverride: body.maxHoursOverride ?? null,
          certifications: body.certifications ?? [],
          domainTags: body.domainTags ?? [],
          isActive: body.isActive ?? true,
        })
        .where(eq(lecturers.id, Number(body.id)))
        .returning();
      return NextResponse.json({ lecturer: updated });
    }

    if (body.entity === 'room' && body.id) {
      const [updated] = await db
        .update(rooms)
        .set({
          name: body.name,
          building: body.building,
          roomType: body.roomType,
          capacity: Number(body.capacity),
          isActive: body.isActive ?? true,
        })
        .where(eq(rooms.id, Number(body.id)))
        .returning();
      return NextResponse.json({ room: updated });
    }

    return NextResponse.json({ error: 'Permintaan kemas kini tidak sah.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    await requireSessionUser();
    const { searchParams } = new URL(req.url);
    const entity = searchParams.get('entity');
    const id = Number(searchParams.get('id'));
    if (!entity || !id) return NextResponse.json({ error: 'Parameter tidak lengkap.' }, { status: 400 });

    if (entity === 'room') await db.delete(rooms).where(eq(rooms.id, id));
    else if (entity === 'lecturer') await db.delete(lecturers).where(eq(lecturers.id, id));
    else if (entity === 'studentGroup') await db.delete(studentGroups).where(eq(studentGroups.id, id));
    else return NextResponse.json({ error: 'Entiti tidak disokong.' }, { status: 400 });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 400 });
  }
}

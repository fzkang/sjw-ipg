import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import {
  db,
  campuses,
  users,
  departments,
  coursePrefixMappings,
  lecturers,
  rooms,
  courses,
  academicSessions,
  cohorts,
  studentGroups,
  syncPools,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  prkaSupervisions,
  timetableRuns,
  scheduledEntries,
} from '@/db';
import snapshot from '@/db/keningau-snapshot.json';

function parseDates<T extends Record<string, unknown>>(rows: T[], dateFields: string[]): T[] {
  return rows.map((r) => {
    const copy: Record<string, unknown> = { ...r };
    for (const f of dateFields) {
      if (typeof copy[f] === 'string') {
        copy[f] = new Date(copy[f] as string);
      }
    }
    return copy as T;
  });
}

export async function POST(req: Request) {
  try {
    const key = req.headers.get('x-bootstrap-key');
    const expected = process.env.SOLVER_API_KEY || process.env.AUTH_SECRET;
    if (!expected || key !== expected) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const existing = await db.select({ id: campuses.id }).from(campuses).limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ status: 'already_seeded', message: 'Database already contains campus records.' });
    }

    const s = snapshot as unknown as Record<string, Record<string, unknown>[]>;

    if (s.campuses.length) await db.insert(campuses).values(parseDates(s.campuses, ['createdAt']) as never).onConflictDoNothing();
    if (s.users.length) await db.insert(users).values(parseDates(s.users, ['createdAt', 'lastLoginAt']) as never).onConflictDoNothing();
    if (s.departments.length) await db.insert(departments).values(s.departments as never).onConflictDoNothing();
    if (s.coursePrefixMappings.length) await db.insert(coursePrefixMappings).values(s.coursePrefixMappings as never).onConflictDoNothing();
    if (s.lecturers.length) await db.insert(lecturers).values(s.lecturers as never).onConflictDoNothing();
    if (s.rooms.length) await db.insert(rooms).values(s.rooms as never).onConflictDoNothing();
    if (s.courses.length) await db.insert(courses).values(s.courses as never).onConflictDoNothing();
    if (s.academicSessions.length) await db.insert(academicSessions).values(parseDates(s.academicSessions, ['createdAt']) as never).onConflictDoNothing();
    if (s.cohorts.length) await db.insert(cohorts).values(s.cohorts as never).onConflictDoNothing();
    if (s.studentGroups.length) await db.insert(studentGroups).values(s.studentGroups as never).onConflictDoNothing();
    if (s.syncPools.length) await db.insert(syncPools).values(s.syncPools as never).onConflictDoNothing();
    if (s.teachingUnits.length) await db.insert(teachingUnits).values(s.teachingUnits as never).onConflictDoNothing();
    if (s.teachingUnitGroups.length) await db.insert(teachingUnitGroups).values(s.teachingUnitGroups as never).onConflictDoNothing();
    if (s.teachingAssignments.length) await db.insert(teachingAssignments).values(s.teachingAssignments as never).onConflictDoNothing();
    if (s.prkaSupervisions.length) await db.insert(prkaSupervisions).values(s.prkaSupervisions as never).onConflictDoNothing();
    if (s.timetableRuns.length) await db.insert(timetableRuns).values(parseDates(s.timetableRuns, ['createdAt', 'publishedAt']) as never).onConflictDoNothing();
    if (s.scheduledEntries.length) await db.insert(scheduledEntries).values(s.scheduledEntries as never).onConflictDoNothing();

    // Sync serial sequences so future INSERTs start above max(id)
    const seqTables = [
      'campuses', 'users', 'departments', 'course_prefix_mappings', 'lecturers', 'rooms',
      'courses', 'academic_sessions', 'cohorts', 'student_groups', 'sync_pools',
      'teaching_units', 'teaching_unit_groups', 'teaching_assignments', 'prka_supervisions',
      'timetable_runs', 'scheduled_entries',
    ];
    for (const tbl of seqTables) {
      await db.execute(
        sql.raw(`SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), true)`),
      );
    }

    return NextResponse.json({
      status: 'seeded',
      counts: {
        campuses: s.campuses.length,
        users: s.users.length,
        lecturers: s.lecturers.length,
        rooms: s.rooms.length,
        courses: s.courses.length,
        teachingUnits: s.teachingUnits.length,
        scheduledEntries: s.scheduledEntries.length,
      },
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

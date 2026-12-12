import { NextResponse } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { db, courses, departments } from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { computeCourseWeeklyHours, computeSplitPattern } from '@/lib/workload';
import { DEFAULT_SPLIT_RULES } from '@/lib/presets';
import type { RoomType } from '@/db/schema';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });

    const [courseList, depts] = await Promise.all([
      db.select().from(courses).where(eq(courses.campusId, user.activeCampusId)).orderBy(asc(courses.code)),
      db.select().from(departments).where(eq(departments.campusId, user.activeCampusId)).orderBy(asc(departments.code)),
    ]);

    return NextResponse.json({ courses: courseList, departments: depts });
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

    const contentType = req.headers.get('content-type') || '';
    // Support Excel / CSV bulk e-MK template upload via multipart/form-data
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      if (!file) return NextResponse.json({ error: 'Fail e-MK tidak disertakan.' }, { status: 400 });

      const buf = Buffer.from(await file.arrayBuffer());
      const wb = new ExcelJS.Workbook();
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = buf.toString('utf8');
        const lines = text.split(/\r?\n/).filter(Boolean);
        const ws = wb.addWorksheet('CSV');
        for (const line of lines) ws.addRow(line.split(',').map((s) => s.trim()));
      } else {
        await wb.xlsx.load(buf as unknown as ArrayBuffer);
      }

      const ws = wb.worksheets[0];
      const depts = await db.select().from(departments).where(eq(departments.campusId, cid));
      const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d.id]));

      let imported = 0;
      const warnings: string[] = [];

      for (let r = 2; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const code = String(row.getCell(1).value ?? '').trim().toUpperCase();
        const title = String(row.getCell(2).value ?? '').trim();
        if (!code || !title) continue;

        const component = String(row.getCell(3).value ?? 'TERAS').trim().toUpperCase();
        const deptCode = String(row.getCell(4).value ?? '').trim().toUpperCase();
        const credits = Number(row.getCell(5).value ?? 3) || 3;
        const fz = Number(row.getCell(6).value ?? 36) || 0;
        const dt = Number(row.getCell(7).value ?? 0) || 0;
        const ep = Number(row.getCell(8).value ?? 6) || 0;
        const reqRoom = (String(row.getCell(9).value ?? 'BILIK_KULIAH').trim().toUpperCase() || 'BILIK_KULIAH') as RoomType;
        const certTag = String(row.getCell(10).value ?? '').trim() || null;
        const pairTag = String(row.getCell(11).value ?? '').trim() || null;

        const calc = computeCourseWeeklyHours({ fzHours: fz, dtHours: dt, epHours: ep });
        if (calc.weeklyHours === 0) {
          warnings.push(`Baris ${r} (${code}): Jam mingguan = 0 (semak nilai FZ/DT/EP).`);
        }

        await db
          .insert(courses)
          .values({
            campusId: cid,
            code,
            title,
            component,
            departmentId: deptByCode.get(deptCode) ?? null,
            credits,
            ktalHours: fz + dt,
            fzHours: fz,
            dtHours: dt,
            epHours: ep,
            semesterWeeks: 14,
            weeklyHoursOverride: calc.weeklyHours,
            requiredRoomType: reqRoom,
            defaultSplitPattern: computeSplitPattern(calc.weeklyHours, DEFAULT_SPLIT_RULES),
            emkUrl: `https://mypdpp.moe.gov.my/myIPG/MK/PAPAR_KURSUS.CFM?KODMP=${code}`,
            requiresCertificationTag: certTag,
            requiresDomainPairingTag: pairTag,
            isPrka: code.startsWith('PRKA'),
          })
          .onConflictDoUpdate({
            target: [courses.campusId, courses.code],
            set: {
              title,
              component,
              credits,
              ktalHours: fz + dt,
              fzHours: fz,
              dtHours: dt,
              epHours: ep,
              weeklyHoursOverride: calc.weeklyHours,
              requiredRoomType: reqRoom,
              requiresCertificationTag: certTag,
              requiresDomainPairingTag: pairTag,
            },
          });
        imported++;
      }

      return NextResponse.json({ imported, warnings });
    }

    // Standard single course JSON create/update
    const body = await req.json();
    const fz = Number(body.fzHours ?? 36);
    const dt = Number(body.dtHours ?? 0);
    const ep = Number(body.epHours ?? 6);
    const calc = computeCourseWeeklyHours({
      fzHours: fz,
      dtHours: dt,
      epHours: ep,
      semesterWeeks: Number(body.semesterWeeks || 14),
      weeklyHoursOverride: body.weeklyHoursOverride ? Number(body.weeklyHoursOverride) : null,
    });
    const code = String(body.code).trim().toUpperCase();

    const [created] = await db
      .insert(courses)
      .values({
        campusId: cid,
        code,
        title: String(body.title).trim(),
        component: body.component || 'TERAS',
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        credits: Number(body.credits || 3),
        ktalHours: fz + dt,
        fzHours: fz,
        dtHours: dt,
        epHours: ep,
        semesterWeeks: Number(body.semesterWeeks || 14),
        weeklyHoursOverride: calc.weeklyHours,
        requiredRoomType: body.requiredRoomType || 'BILIK_KULIAH',
        defaultSplitPattern: computeSplitPattern(calc.weeklyHours, DEFAULT_SPLIT_RULES, body.defaultSplitPattern),
        emkUrl: body.emkUrl || `https://mypdpp.moe.gov.my/myIPG/MK/PAPAR_KURSUS.CFM?KODMP=${code}`,
        requiresCertificationTag: body.requiresCertificationTag || null,
        requiresDomainPairingTag: body.requiresDomainPairingTag || null,
        isPrka: code.startsWith('PRKA') || Boolean(body.isPrka),
      })
      .returning();

    return NextResponse.json({ course: created }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Gagal menyimpan atau mengimport kursus e-MK.' }, { status: 400 });
  }
}

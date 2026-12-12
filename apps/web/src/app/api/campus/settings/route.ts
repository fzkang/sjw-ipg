import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, campuses } from '@/db';
import { requireSessionUser } from '@/lib/auth';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) {
      return NextResponse.json({ error: 'Tiada kampus aktif dipilih.' }, { status: 400 });
    }
    const [campus] = await db.select().from(campuses).where(eq(campuses.id, user.activeCampusId)).limit(1);
    return NextResponse.json({ campus });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) {
      return NextResponse.json({ error: 'Tiada kampus aktif dipilih.' }, { status: 400 });
    }
    const body = await req.json();
    const [updated] = await db
      .update(campuses)
      .set({
        name: body.name,
        state: body.state,
        workDays: body.workDays,
        dayStartMin: Number(body.dayStartMin),
        dayEndMin: Number(body.dayEndMin),
        slotMinutes: Number(body.slotMinutes),
        lunchWindows: body.lunchWindows ?? [],
        prayerWindows: body.prayerWindows ?? [],
        blockedSlots: body.blockedSlots ?? [],
        defaultSplitRules: body.defaultSplitRules,
        roleWorkloadCaps: body.roleWorkloadCaps,
        prkaWeightConfig: body.prkaWeightConfig,
        isoDocCode: body.isoDocCode,
      })
      .where(eq(campuses.id, user.activeCampusId))
      .returning();

    return NextResponse.json({ campus: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

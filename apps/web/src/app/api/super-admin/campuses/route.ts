import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { z } from 'zod';
import { db, campuses, users, academicSessions, rooms } from '@/db';
import { requireSuperAdmin, hashPassword, setActiveCampusForSession } from '@/lib/auth';
import { CAMPUS_PRESETS, DEFAULT_ROLE_CAPS, DEFAULT_PRKA_WEIGHTS, DEFAULT_SPLIT_RULES } from '@/lib/presets';

const createCampusSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(3).max(160),
  state: z.string().min(2).max(60),
  presetId: z.string().default('sabah-sarawak-mon-fri'),
  isoDocCode: z.string().default('LAM-PT-03-01'),
  adminEmail: z.string().email().optional(),
  adminName: z.string().min(2).optional(),
  adminPassword: z.string().min(8).optional(),
});

export async function GET() {
  try {
    await requireSuperAdmin();
    const allCampuses = await db.select().from(campuses).orderBy(asc(campuses.id));
    const allUsers = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        campusId: users.campusId,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.id));

    return NextResponse.json({ campuses: allCampuses, users: allUsers });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 403 });
  }
}

export async function POST(req: Request) {
  try {
    await requireSuperAdmin();
    const body = await req.json();
    const parsed = createCampusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Input kampus tidak sah.', details: parsed.error.flatten() }, { status: 400 });
    }

    const preset = CAMPUS_PRESETS.find((p) => p.id === parsed.data.presetId) ?? CAMPUS_PRESETS[0];
    const publicToken = `${parsed.data.code.toLowerCase()}-${crypto.randomBytes(6).toString('hex')}`;

    const [created] = await db
      .insert(campuses)
      .values({
        code: parsed.data.code.trim().toUpperCase(),
        name: parsed.data.name.trim(),
        state: parsed.data.state.trim(),
        publicToken,
        workDays: preset.workDays,
        dayStartMin: preset.dayStartMin,
        dayEndMin: preset.dayEndMin,
        slotMinutes: preset.slotMinutes,
        lunchWindows: preset.lunchWindows,
        prayerWindows: preset.prayerWindows,
        blockedSlots: preset.blockedSlots,
        defaultSplitRules: DEFAULT_SPLIT_RULES,
        roleWorkloadCaps: DEFAULT_ROLE_CAPS,
        prkaWeightConfig: DEFAULT_PRKA_WEIGHTS,
        isoDocCode: parsed.data.isoDocCode,
      })
      .returning();

    // Provision a default virtual room and starter academic session
    await db.insert(rooms).values({
      campusId: created.id,
      code: 'ONLINE-01',
      name: 'Bilik Dalam Talian (Google Meet / DELIMa)',
      building: 'Maya',
      roomType: 'DALAM_TALIAN',
      capacity: 500,
      isVirtual: true,
    });

    await db.insert(academicSessions).values({
      campusId: created.id,
      name: 'Sesi Akademik Semasa',
      startDate: '2027-01-11',
      totalWeeks: 18,
      isCurrent: true,
    });

    let createdAdmin = null;
    if (parsed.data.adminEmail && parsed.data.adminPassword) {
      const [u] = await db
        .insert(users)
        .values({
          email: parsed.data.adminEmail.trim().toLowerCase(),
          fullName: parsed.data.adminName?.trim() || `Penyelaras ${created.code}`,
          passwordHash: hashPassword(parsed.data.adminPassword),
          role: 'CAMPUS_ADMIN',
          campusId: created.id,
          isActive: true,
        })
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          campusId: users.campusId,
        });
      createdAdmin = u;
    }

    return NextResponse.json({ campus: created, admin: createdAdmin }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    if (msg === 'UNAUTHORIZED' || msg === 'FORBIDDEN') {
      return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 403 });
    }
    return NextResponse.json({ error: 'Gagal mendaftar kampus (kod atau emel mungkin sudah wujud).' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    const me = await requireSuperAdmin();
    const body = await req.json();

    if (body.action === 'switchCampus' && typeof body.campusId === 'number') {
      const [c] = await db.select().from(campuses).where(eq(campuses.id, body.campusId)).limit(1);
      if (!c) return NextResponse.json({ error: 'Kampus tidak dijumpai.' }, { status: 404 });
      await setActiveCampusForSession(me.sessionId, c.id);
      return NextResponse.json({ ok: true, activeCampusId: c.id, activeCampusName: c.name });
    }

    if (body.action === 'toggleCampus' && typeof body.campusId === 'number') {
      const [updated] = await db
        .update(campuses)
        .set({ isActive: Boolean(body.isActive) })
        .where(eq(campuses.id, body.campusId))
        .returning();
      return NextResponse.json({ campus: updated });
    }

    return NextResponse.json({ error: 'Tindakan tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 403 });
  }
}

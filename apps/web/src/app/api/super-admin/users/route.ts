import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, users } from '@/db';
import { requireSuperAdmin, hashPassword } from '@/lib/auth';

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  password: z.string().min(8),
  role: z.enum(['SUPER_ADMIN', 'CAMPUS_ADMIN']).default('CAMPUS_ADMIN'),
  campusId: z.number().nullable().optional(),
});

const patchUserSchema = z.object({
  userId: z.number(),
  isActive: z.boolean().optional(),
  campusId: z.number().nullable().optional(),
  newPassword: z.string().min(8).optional(),
  fullName: z.string().min(2).optional(),
});

export async function POST(req: Request) {
  try {
    await requireSuperAdmin();
    const body = await req.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Data pengguna tidak sah.', details: parsed.error.flatten() }, { status: 400 });
    }

    const [created] = await db
      .insert(users)
      .values({
        email: parsed.data.email.trim().toLowerCase(),
        fullName: parsed.data.fullName.trim(),
        passwordHash: hashPassword(parsed.data.password),
        role: parsed.data.role,
        campusId: parsed.data.role === 'SUPER_ADMIN' ? null : (parsed.data.campusId ?? null),
        isActive: true,
      })
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        campusId: users.campusId,
        isActive: users.isActive,
      });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    if (msg === 'UNAUTHORIZED' || msg === 'FORBIDDEN') {
      return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 403 });
    }
    return NextResponse.json({ error: 'Emel sudah didaftarkan.' }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  try {
    const me = await requireSuperAdmin();
    const body = await req.json();
    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Permintaan kemas kini tidak sah.' }, { status: 400 });
    }

    if (parsed.data.userId === me.id && parsed.data.isActive === false) {
      return NextResponse.json({ error: 'Tidak boleh menyahaktifkan akaun Super Admin sendiri.' }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.isActive !== undefined) updates.isActive = parsed.data.isActive;
    if (parsed.data.campusId !== undefined) updates.campusId = parsed.data.campusId;
    if (parsed.data.fullName !== undefined) updates.fullName = parsed.data.fullName.trim();
    if (parsed.data.newPassword) updates.passwordHash = hashPassword(parsed.data.newPassword);

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, parsed.data.userId))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        campusId: users.campusId,
        isActive: users.isActive,
      });

    return NextResponse.json({ user: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 403 });
  }
}

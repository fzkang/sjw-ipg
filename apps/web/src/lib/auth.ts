import crypto from 'crypto';
import { cookies } from 'next/headers';
import { eq, and, gt } from 'drizzle-orm';
import { db, users, authSessions, campuses } from '@/db';

const SESSION_COOKIE = 'sjw_ipg_session';
const SESSION_TTL_DAYS = 14;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface SessionUser {
  id: number;
  email: string;
  fullName: string;
  role: 'SUPER_ADMIN' | 'CAMPUS_ADMIN';
  campusId: number | null;
  activeCampusId: number | null;
  activeCampusName: string | null;
  activeCampusCode: string | null;
  sessionId: string;
}

export async function createSession(userId: number, defaultCampusId: number | null): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  let activeCampusId = defaultCampusId;
  if (!activeCampusId) {
    const [firstCampus] = await db.select().from(campuses).limit(1);
    activeCampusId = firstCampus?.id ?? null;
  }

  await db.insert(authSessions).values({
    id: token,
    userId,
    activeCampusId,
    expiresAt,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    expires: expiresAt,
  });

  return token;
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(authSessions).where(eq(authSessions.id, token));
  }
  cookieStore.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const rows = await db
    .select({
      sessionId: authSessions.id,
      activeCampusId: authSessions.activeCampusId,
      userId: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      campusId: users.campusId,
      isActive: users.isActive,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(and(eq(authSessions.id, token), gt(authSessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;

  const resolvedCampusId = row.role === 'SUPER_ADMIN' ? row.activeCampusId ?? row.campusId : row.campusId;
  let activeCampusName: string | null = null;
  let activeCampusCode: string | null = null;

  if (resolvedCampusId) {
    const [campus] = await db.select().from(campuses).where(eq(campuses.id, resolvedCampusId)).limit(1);
    if (campus) {
      activeCampusName = campus.name;
      activeCampusCode = campus.code;
    }
  }

  return {
    id: row.userId,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    campusId: row.campusId,
    activeCampusId: resolvedCampusId,
    activeCampusName,
    activeCampusCode,
    sessionId: row.sessionId,
  };
}

export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new Error('UNAUTHORIZED');
  }
  return user;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await requireSessionUser();
  if (user.role !== 'SUPER_ADMIN') {
    throw new Error('FORBIDDEN');
  }
  return user;
}

export async function setActiveCampusForSession(sessionId: string, campusId: number): Promise<void> {
  await db
    .update(authSessions)
    .set({ activeCampusId: campusId })
    .where(eq(authSessions.id, sessionId));
}

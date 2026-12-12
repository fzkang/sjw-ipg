import { NextResponse } from 'next/server';
import { eq, desc } from 'drizzle-orm';
import { db, academicSessions, timetableRuns, scheduledEntries } from '@/db';
import { requireSessionUser } from '@/lib/auth';
import { buildSolverPayload } from '@/lib/solver-payload';

const SOLVER_URL = process.env.SOLVER_URL || 'http://127.0.0.1:8001';
const SOLVER_API_KEY = process.env.SOLVER_API_KEY || 'sjw-solver-internal-key';

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (!user.activeCampusId) return NextResponse.json({ error: 'Tiada kampus aktif.' }, { status: 400 });

    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, user.activeCampusId));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    const runs = currentSession
      ? await db
          .select()
          .from(timetableRuns)
          .where(eq(timetableRuns.sessionId, currentSession.id))
          .orderBy(desc(timetableRuns.id))
      : [];

    let solverHealthy = false;
    try {
      const h = await fetch(`${SOLVER_URL}/health`, { signal: AbortSignal.timeout(2500) });
      solverHealthy = h.ok;
    } catch {
      solverHealthy = false;
    }

    return NextResponse.json({
      session: currentSession ?? null,
      runs,
      solverHealthy,
      solverUrl: SOLVER_URL,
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

    const body = await req.json();
    const action: 'preflight' | 'solve' = body.action === 'preflight' ? 'preflight' : 'solve';
    const sessions = await db.select().from(academicSessions).where(eq(academicSessions.campusId, user.activeCampusId));
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0];
    if (!currentSession) return NextResponse.json({ error: 'Tiada sesi akademik.' }, { status: 404 });

    const { payload } = await buildSolverPayload(
      user.activeCampusId,
      currentSession.id,
      body.baseRunId ? Number(body.baseRunId) : null,
    );

    const requestBody = {
      ...payload,
      softWeights: body.softWeights ?? {
        studentGaps: 10,
        lecturerConsecutive: 15,
        afternoonOutdoor: 20,
        roomStability: 5,
        dailyBalance: 8,
        syncPoolPreferred: 30,
      },
      timeLimitSeconds: Number(body.timeLimitSeconds || 30),
    };

    if (action === 'preflight') {
      const res = await fetch(`${SOLVER_URL}/preflight`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Solver-Key': SOLVER_API_KEY,
        },
        body: JSON.stringify(requestBody),
      });
      if (!res.ok) {
        return NextResponse.json({ error: `Enjin solver memulangkan status ${res.status}.` }, { status: 502 });
      }
      const pf = await res.json();
      return NextResponse.json({ preflight: pf });
    }

    // Create timetable_run row in RUNNING status
    const runName = body.name?.trim() || `Janaan CP-SAT ${new Date().toLocaleString('ms-MY')}`;
    const [run] = await db
      .insert(timetableRuns)
      .values({
        sessionId: currentSession.id,
        name: runName,
        status: 'RUNNING',
        softWeights: requestBody.softWeights,
      })
      .returning();

    try {
      const res = await fetch(`${SOLVER_URL}/solve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Solver-Key': SOLVER_API_KEY,
        },
        body: JSON.stringify(requestBody),
      });
      if (!res.ok) {
        await db.update(timetableRuns).set({ status: 'FAILED' }).where(eq(timetableRuns.id, run.id));
        return NextResponse.json({ error: `Enjin solver gagal (${res.status}).` }, { status: 502 });
      }
      const solved = await res.json();

      const okStatus = solved.status === 'OPTIMAL' || solved.status === 'FEASIBLE';
      await db
        .update(timetableRuns)
        .set({
          status: okStatus ? 'COMPLETED' : 'INFEASIBLE',
          solverStatus: solved.status,
          solveTimeMs: solved.solveTimeMs,
          hardViolations: solved.hardViolations,
          softPenalty: solved.softPenalty,
          diagnostics: {
            preflightErrors: solved.preflightErrors,
            preflightWarnings: solved.preflightWarnings,
            validationViolations: solved.validationViolations,
            summary: solved.summary,
          },
        })
        .where(eq(timetableRuns.id, run.id));

      if (okStatus && Array.isArray(solved.entries) && solved.entries.length > 0) {
        await db.insert(scheduledEntries).values(
          solved.entries.map((e: Record<string, unknown>) => ({
            runId: run.id,
            teachingUnitId: Number(e.teachingUnitId),
            blockIndex: Number(e.blockIndex),
            durationHours: Number(e.durationHours),
            deliveryMode: (e.deliveryMode as 'FIZIKAL' | 'DALAM_TALIAN') || 'FIZIKAL',
            day: Number(e.day),
            startMin: Number(e.startMin),
            endMin: Number(e.endMin),
            roomId: Number(e.roomId),
            isLocked: Boolean(e.isLocked),
          })),
        );
      }

      const [finalRun] = await db.select().from(timetableRuns).where(eq(timetableRuns.id, run.id)).limit(1);
      return NextResponse.json({ run: finalRun, solved });
    } catch (err) {
      await db.update(timetableRuns).set({ status: 'FAILED' }).where(eq(timetableRuns.id, run.id));
      console.error('Solver dispatch error:', err);
      return NextResponse.json(
        { error: 'Tidak dapat menghubungi perkhidmatan Python OR-Tools Solver. Pastikan solver sedang berjalan di port 8001.' },
        { status: 502 },
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'UNAUTHORIZED' ? 401 : 500 });
  }
}

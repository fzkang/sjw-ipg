import fs from 'fs';
if (fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}
import { eq } from 'drizzle-orm';
import { db, campuses, academicSessions, timetableRuns, scheduledEntries } from './index';
import { buildSolverPayload } from '../lib/solver-payload';

async function main() {
  const [campus] = await db.select().from(campuses).where(eq(campuses.code, 'IPGKK')).limit(1);
  if (!campus) throw new Error('IPGKK not seeded');
  const [session] = await db.select().from(academicSessions).where(eq(academicSessions.campusId, campus.id)).limit(1);
  if (!session) throw new Error('No session');

  const { payload } = await buildSolverPayload(campus.id, session.id);
  console.log(`📦 Built Keningau 2027 Solver Payload: ${payload.blocks.length} blocks, ${payload.rooms.length} rooms, ${payload.syncPools.length} sync pools`);

  const solverUrl = process.env.SOLVER_URL || 'http://127.0.0.1:8001';
  const solverKey = process.env.SOLVER_API_KEY || 'sjw-solver-internal-key';

  // 1. Preflight check
  const pfRes = await fetch(`${solverUrl}/preflight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Solver-Key': solverKey },
    body: JSON.stringify({ ...payload, timeLimitSeconds: 45 }),
  });
  const pf = await pfRes.json();
  console.log('🔍 Pre-flight result:', JSON.stringify(pf, null, 2));

  // 2. Full OR-Tools CP-SAT Solve
  const solveRes = await fetch(`${solverUrl}/solve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Solver-Key': solverKey },
    body: JSON.stringify({ ...payload, timeLimitSeconds: 45 }),
  });
  const solved = await solveRes.json();
  console.log(
    `🚀 CP-SAT Result: status=${solved.status} | solveTimeMs=${solved.solveTimeMs} | entries=${solved.entries?.length ?? 0} | hardViolations=${solved.hardViolations} | softPenalty=${solved.softPenalty}`,
  );
  if (solved.validationViolations?.length) {
    console.error('❌ Validation violations:', solved.validationViolations.slice(0, 10));
  }
  if (solved.preflightErrors?.length) {
    console.error('❌ Preflight errors:', solved.preflightErrors);
  }

  // Persist initial published run if feasible
  if ((solved.status === 'OPTIMAL' || solved.status === 'FEASIBLE') && solved.hardViolations === 0) {
    const [run] = await db
      .insert(timetableRuns)
      .values({
        sessionId: session.id,
        name: 'Janaan Rasmi CP-SAT Jan-Mei 2027 (IPGKK)',
        status: 'COMPLETED',
        isPublished: true,
        publishedAt: new Date(),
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
      .returning();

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
        isLocked: false,
      })),
    );
    console.log(`✅ Persisted & published Timetable Run #${run.id} (${solved.entries.length} scheduled blocks)`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

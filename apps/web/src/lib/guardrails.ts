import type { LecturerWorkloadSummary } from './workload';

export type GuardrailSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface GuardrailAlert {
  id: string;
  code:
    | 'WORKLOAD_OVERLOAD'
    | 'MISSING_CERTIFICATION'
    | 'MISSING_DOMAIN_PAIRING'
    | 'SYNC_POOL_LECTURER_CLASH'
    | 'UNASSIGNED_LECTURER'
    | 'ZERO_HOURS'
    | 'JAM_LUAR_JW'
    | 'ROOM_CAPACITY_EXCEEDED';
  severity: GuardrailSeverity;
  entityType: 'LECTURER' | 'TEACHING_UNIT' | 'SYNC_POOL';
  entityId: number;
  title: string;
  detail: string;
}

export interface GuardrailUnitInput {
  id: number;
  label: string;
  courseCode: string;
  weeklyHours: number;
  jamLuarJw: number;
  syncPoolId: number | null;
  syncPoolName?: string | null;
  requiredRoomType: string;
  effectiveHeadcount: number;
  requiresCertificationTag: string | null;
  requiresDomainPairingTag: string | null;
  assignedLecturers: Array<{
    id: number;
    code: string;
    fullName: string;
    certifications: string[];
    domainTags: string[];
  }>;
}

export interface GuardrailRoomCapacityMap {
  maxCapacityByType: Record<string, number>;
}

/**
 * Evaluates all Stage 1 IPG allocation guardrails:
 * - Role-based workload caps
 * - Course certification requirements (e.g. PKUK7043 Kursus Penataran)
 * - Cross-field pairing rules (e.g. PAKK1122 non-domain lecturer must pair with PAKK specialist)
 * - Sync-pool self-clash (same lecturer assigned to two parallel courses in same pool)
 * - Capacity vs largest matching campus room
 * - Residual Jam Luar JW tracking
 */
export function evaluateAllocationGuardrails(params: {
  units: GuardrailUnitInput[];
  workloads: LecturerWorkloadSummary[];
  roomCaps: GuardrailRoomCapacityMap;
}): GuardrailAlert[] {
  const alerts: GuardrailAlert[] = [];

  // 1. Workload overload checks
  for (const w of params.workloads) {
    if (w.status === 'OVERLOAD') {
      alerts.push({
        id: `overload-${w.lecturerId}`,
        code: 'WORKLOAD_OVERLOAD',
        severity: 'WARNING',
        entityType: 'LECTURER',
        entityId: w.lecturerId,
        title: `Beban Tugas Melebihi Had: ${w.lecturerCode} (${w.totalEffectiveHours}j / ${w.maxCap}j)`,
        detail: `${w.fullName} (${w.roleTier}) mempunyai ${w.lectureHours}j syarahan + ${w.prkaEquivalentHours}j PRKA = ${w.totalEffectiveHours}j seminggu (had: ${w.maxCap}j).`,
      });
    }
  }

  // 2. Per-unit guardrails
  const syncPoolLecturerMap = new Map<number, Map<number, string[]>>();

  for (const u of params.units) {
    if (u.weeklyHours <= 0) {
      alerts.push({
        id: `zero-${u.id}`,
        code: 'ZERO_HOURS',
        severity: 'ERROR',
        entityType: 'TEACHING_UNIT',
        entityId: u.id,
        title: `Jam Mingguan Sifar: ${u.courseCode}`,
        detail: `Unit "${u.label}" mempunyai 0 jam/minggu. Sila semak data e-MK (KTAL/FZ/DT/EP).`,
      });
    }

    if (u.assignedLecturers.length === 0) {
      alerts.push({
        id: `unassigned-${u.id}`,
        code: 'UNASSIGNED_LECTURER',
        severity: 'ERROR',
        entityType: 'TEACHING_UNIT',
        entityId: u.id,
        title: `Tiada Pensyarah Diagihkan: ${u.courseCode}`,
        detail: `Unit "${u.label}" belum mempunyai pensyarah yang ditetapkan.`,
      });
    }

    // Certification check (e.g. PKUK7043 Kursus Penataran)
    if (u.requiresCertificationTag && u.assignedLecturers.length > 0) {
      const uncertified = u.assignedLecturers.filter(
        (l) => !l.certifications.includes(u.requiresCertificationTag!),
      );
      if (uncertified.length > 0) {
        alerts.push({
          id: `cert-${u.id}`,
          code: 'MISSING_CERTIFICATION',
          severity: 'WARNING',
          entityType: 'TEACHING_UNIT',
          entityId: u.id,
          title: `Syarat Kursus Penataran (${u.courseCode})`,
          detail: `${uncertified.map((l) => l.code).join(', ')} belum ditandakan memiliki kelayakan "${u.requiresCertificationTag}" untuk mengajar "${u.label}".`,
        });
      }
    }

    // Domain pairing check (e.g. PAKK1122: non-domain lecturer MUST be paired with domain specialist)
    if (u.requiresDomainPairingTag && u.assignedLecturers.length > 0) {
      const hasSpecialist = u.assignedLecturers.some((l) =>
        l.domainTags.includes(u.requiresDomainPairingTag!),
      );
      if (!hasSpecialist) {
        alerts.push({
          id: `pair-${u.id}`,
          code: 'MISSING_DOMAIN_PAIRING',
          severity: 'WARNING',
          entityType: 'TEACHING_UNIT',
          entityId: u.id,
          title: `Perlu Pairing Pensyarah Bidang ${u.requiresDomainPairingTag} (${u.courseCode})`,
          detail: `Pensyarah bukan bidang (${u.assignedLecturers.map((l) => l.code).join(', ')}) perlu digandingkan (pairing) dengan pensyarah bidang ${u.requiresDomainPairingTag} bagi "${u.label}".`,
        });
      }
    }

    // Capacity vs largest room of required type
    const maxCap = params.roomCaps.maxCapacityByType[u.requiredRoomType] ?? 0;
    if (u.requiredRoomType !== 'DALAM_TALIAN' && u.effectiveHeadcount > maxCap) {
      alerts.push({
        id: `cap-${u.id}`,
        code: 'ROOM_CAPACITY_EXCEEDED',
        severity: 'ERROR',
        entityType: 'TEACHING_UNIT',
        entityId: u.id,
        title: `Kapasiti Bilik Tidak Mencukupi: ${u.courseCode}`,
        detail: `"${u.label}" mempunyai ${u.effectiveHeadcount} pelajar, melebihi kapasiti maksimum bilik jenis ${u.requiredRoomType} (${maxCap} pelajar). Pertimbangkan tukar ke DEWAN atau pecahkan gabungan.`,
      });
    }

    // Residual Jam Luar JW info
    if (Math.abs(u.jamLuarJw) >= 1) {
      alerts.push({
        id: `luarjw-${u.id}`,
        code: 'JAM_LUAR_JW',
        severity: 'INFO',
        entityType: 'TEACHING_UNIT',
        entityId: u.id,
        title: `Baki Jam Luar Jadual Waktu: ${u.courseCode} (${u.jamLuarJw > 0 ? '+' : ''}${u.jamLuarJw}j)`,
        detail: `"${u.label}" mempunyai baki ${u.jamLuarJw} jam di luar 14 minggu jadual waktu rasmi (perlu diselaras melalui e-Pembelajaran/gantian).`,
      });
    }

    // Track sync pool lecturer collisions
    if (u.syncPoolId) {
      if (!syncPoolLecturerMap.has(u.syncPoolId)) {
        syncPoolLecturerMap.set(u.syncPoolId, new Map());
      }
      const lmap = syncPoolLecturerMap.get(u.syncPoolId)!;
      for (const l of u.assignedLecturers) {
        if (!lmap.has(l.id)) lmap.set(l.id, []);
        lmap.get(l.id)!.push(`${u.courseCode} (${l.code})`);
      }
    }
  }

  for (const [poolId, lmap] of syncPoolLecturerMap.entries()) {
    for (const [lectId, labels] of lmap.entries()) {
      if (labels.length > 1) {
        alerts.push({
          id: `sync-clash-${poolId}-${lectId}`,
          code: 'SYNC_POOL_LECTURER_CLASH',
          severity: 'ERROR',
          entityType: 'SYNC_POOL',
          entityId: poolId,
          title: `Percanggahan Pensyarah Dalam Sync Pool`,
          detail: `Pensyarah yang sama diagihkan kepada ${labels.length} kursus serentak dalam Sync Pool #${poolId}: ${labels.join(' & ')}.`,
        });
      }
    }
  }

  return alerts;
}

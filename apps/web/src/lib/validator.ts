import type { TimeWindow, BlockedSlotConfig } from '@/db/schema';

export interface ValidatableEntry {
  id: number;
  teachingUnitId: number;
  courseCode: string;
  label: string;
  blockIndex: number;
  day: number;
  startMin: number;
  endMin: number;
  roomId: number | null;
  roomCode?: string;
  roomCapacity?: number;
  roomType?: string;
  isVirtualRoom?: boolean;
  requiredRoomType: string;
  effectiveHeadcount: number;
  activeWeekMask: number;
  syncPoolId: number | null;
  lecturerIds: number[];
  lecturerCodes: string[];
  studentGroupIds: number[];
  studentGroupCodes: string[];
}

export interface ValidationIssue {
  severity: 'HARD' | 'SOFT';
  code: string;
  entryIds: number[];
  message: string;
}

function intervalsOverlap(s1: number, e1: number, s2: number, e2: number): boolean {
  return s1 < e2 && s2 < e1;
}

function weeksOverlap(m1: number, m2: number): boolean {
  return (m1 & m2) !== 0;
}

/**
 * Shared real-time timetable validator used on manual drag-and-drop tweaks
 * and cross-checking solver outputs. Mirrors Python services/solver/app/validator.py 1:1.
 */
export function validateTimetableEntries(params: {
  entries: ValidatableEntry[];
  workDays: number[];
  dayStartMin: number;
  dayEndMin: number;
  lunchWindows: TimeWindow[];
  prayerWindows: TimeWindow[];
  blockedSlots: BlockedSlotConfig[];
}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const workDaySet = new Set(params.workDays);
  const forbiddenWindows: TimeWindow[] = [
    ...params.lunchWindows,
    ...params.prayerWindows,
    ...params.blockedSlots
      .filter((b) => b.scope === 'CAMPUS')
      .map((b) => ({ day: b.day, startMin: b.startMin, endMin: b.endMin, label: b.label })),
  ];

  // 1. Single-entry boundary, forbidden windows & room checks
  for (const e of params.entries) {
    if (!workDaySet.has(e.day)) {
      issues.push({
        severity: 'HARD',
        code: 'INVALID_WORK_DAY',
        entryIds: [e.id],
        message: `${e.courseCode} dijadualkan pada hari bukan bekerja.`,
      });
    }
    if (e.startMin < params.dayStartMin || e.endMin > params.dayEndMin) {
      issues.push({
        severity: 'HARD',
        code: 'OUTSIDE_HOURS',
        entryIds: [e.id],
        message: `${e.courseCode} berada di luar waktu kuliah kampus.`,
      });
    }
    for (const fw of forbiddenWindows) {
      if (fw.day === e.day && intervalsOverlap(e.startMin, e.endMin, fw.startMin, fw.endMin)) {
        issues.push({
          severity: 'HARD',
          code: 'FORBIDDEN_WINDOW',
          entryIds: [e.id],
          message: `${e.courseCode} bertindih dengan "${fw.label}".`,
        });
      }
    }
    if (!e.isVirtualRoom) {
      if (e.roomCapacity != null && e.effectiveHeadcount > e.roomCapacity) {
        issues.push({
          severity: 'HARD',
          code: 'ROOM_CAPACITY',
          entryIds: [e.id],
          message: `${e.courseCode} (${e.effectiveHeadcount} pelajar) melebihi kapasiti bilik ${e.roomCode} (${e.roomCapacity}).`,
        });
      }
      const allowedFallback =
        (e.requiredRoomType === 'BILIK_KULIAH' || e.requiredRoomType === 'SURAU') && e.roomType === 'DEWAN';
      if (e.roomType && e.roomType !== e.requiredRoomType && !allowedFallback) {
        issues.push({
          severity: 'HARD',
          code: 'ROOM_TYPE_MISMATCH',
          entryIds: [e.id],
          message: `${e.courseCode} memerlukan ${e.requiredRoomType} tetapi ditempatkan di ${e.roomCode} (${e.roomType}).`,
        });
      }
    }
  }

  // 2. Pairwise overlap checks (Lecturer, Student Group, Physical Room)
  for (let i = 0; i < params.entries.length; i++) {
    const a = params.entries[i];
    for (let j = i + 1; j < params.entries.length; j++) {
      const b = params.entries[j];
      if (a.day !== b.day) continue;
      if (!intervalsOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) continue;
      if (!weeksOverlap(a.activeWeekMask, b.activeWeekMask)) continue;

      // Room clash (physical rooms only)
      if (a.roomId && b.roomId && a.roomId === b.roomId && !a.isVirtualRoom && !b.isVirtualRoom) {
        issues.push({
          severity: 'HARD',
          code: 'ROOM_CLASH',
          entryIds: [a.id, b.id],
          message: `Bilik ${a.roomCode ?? a.roomId} bertindih antara ${a.courseCode} dan ${b.courseCode}.`,
        });
      }

      // Lecturer clash
      const sharedLect = a.lecturerIds.filter((id) => b.lecturerIds.includes(id));
      if (sharedLect.length > 0) {
        issues.push({
          severity: 'HARD',
          code: 'LECTURER_CLASH',
          entryIds: [a.id, b.id],
          message: `Pensyarah (${a.lecturerCodes.join(',')}) bertindih antara ${a.courseCode} dan ${b.courseCode}.`,
        });
      }

      // Student group clash (allowed ONLY if both belong to the exact same syncPool)
      const sameSyncPool = a.syncPoolId != null && a.syncPoolId === b.syncPoolId;
      if (!sameSyncPool) {
        const sharedGroups = a.studentGroupIds.filter((id) => b.studentGroupIds.includes(id));
        if (sharedGroups.length > 0) {
          issues.push({
            severity: 'HARD',
            code: 'GROUP_CLASH',
            entryIds: [a.id, b.id],
            message: `Kelas bertindih antara ${a.courseCode} dan ${b.courseCode}.`,
          });
        }
      }
    }
  }

  // 3. Sync pool alignment check
  const syncMap = new Map<string, ValidatableEntry[]>();
  for (const e of params.entries) {
    if (e.syncPoolId != null) {
      const key = `${e.syncPoolId}:${e.blockIndex}`;
      if (!syncMap.has(key)) syncMap.set(key, []);
      syncMap.get(key)!.push(e);
    }
  }
  for (const [, group] of syncMap.entries()) {
    const ref = group[0];
    for (const item of group.slice(1)) {
      if (item.day !== ref.day || item.startMin !== ref.startMin) {
        issues.push({
          severity: 'HARD',
          code: 'SYNC_POOL_MISALIGNED',
          entryIds: [ref.id, item.id],
          message: `Sync Pool tidak selari: ${item.courseCode} mesti berjalan serentak dengan ${ref.courseCode}.`,
        });
      }
    }
  }

  // 4. Soft check: Same teaching unit on same day
  const unitDays = new Map<number, ValidatableEntry[]>();
  for (const e of params.entries) {
    if (!unitDays.has(e.teachingUnitId)) unitDays.set(e.teachingUnitId, []);
    unitDays.get(e.teachingUnitId)!.push(e);
  }
  for (const [, list] of unitDays.entries()) {
    const seen = new Map<number, ValidatableEntry>();
    for (const item of list) {
      if (seen.has(item.day)) {
        issues.push({
          severity: 'SOFT',
          code: 'SAME_COURSE_SAME_DAY',
          entryIds: [seen.get(item.day)!.id, item.id],
          message: `${item.courseCode} dijadualkan dua kali pada hari yang sama.`,
        });
      } else {
        seen.set(item.day, item);
      }
    }
  }

  return issues;
}

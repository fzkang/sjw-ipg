import type { RoleWorkloadCaps, PrkaWeightConfig, SplitRulesMap } from '@/db/schema';

export interface CourseHoursInput {
  fzHours: number;
  dtHours: number;
  epHours: number;
  semesterWeeks?: number;
  weeklyHoursOverride?: number | null;
}

export interface ComputedCourseHours {
  totalSemesterHours: number;
  weeklyHours: number;
  fzWeeklyHours: number;
  dtWeeklyHours: number;
  jamLuarJw: number;
}

/**
 * Computes IPG weekly timetabled hours and residual Jam Luar Jadual Waktu
 * matching the official e-MK formula: ROUND((FZ + DT + EP) / 14, 0)
 */
export function computeCourseWeeklyHours(input: CourseHoursInput): ComputedCourseHours {
  const weeks = input.semesterWeeks && input.semesterWeeks > 0 ? input.semesterWeeks : 14;
  const totalSemesterHours = (input.fzHours || 0) + (input.dtHours || 0) + (input.epHours || 0);
  const weeklyHours =
    input.weeklyHoursOverride != null && input.weeklyHoursOverride >= 0
      ? input.weeklyHoursOverride
      : Math.round(totalSemesterHours / weeks);

  const jamLuarJw = Math.round((totalSemesterHours - weeklyHours * weeks) * 10) / 10;

  // Split weekly hours proportionally between Fizikal (FZ) and Dalam Talian (DT) if DT > 0
  let dtWeeklyHours = 0;
  if (input.dtHours > 0 && weeklyHours > 0) {
    dtWeeklyHours = Math.min(weeklyHours, Math.max(1, Math.round(input.dtHours / weeks)));
  }
  const fzWeeklyHours = Math.max(0, weeklyHours - dtWeeklyHours);

  return {
    totalSemesterHours,
    weeklyHours,
    fzWeeklyHours,
    dtWeeklyHours,
    jamLuarJw,
  };
}

export function computeSplitPattern(weeklyHours: number, splitRules: SplitRulesMap, override?: number[] | null): number[] {
  if (override && override.length > 0 && override.reduce((a, b) => a + b, 0) === weeklyHours) {
    return override;
  }
  if (weeklyHours <= 0) return [];
  const rule = splitRules[String(weeklyHours)];
  if (rule && rule.length > 0) return rule;
  const blocks: number[] = [];
  let rem = weeklyHours;
  while (rem > 2) {
    blocks.push(2);
    rem -= 2;
  }
  if (rem > 0) blocks.push(rem);
  return blocks;
}

export interface AssignmentLoadItem {
  teachingUnitId: number;
  courseCode: string;
  weeklyHours: number;
  shareMode: 'FULL' | 'SPLIT';
  shareRatio: number;
  isGabungan: boolean;
  groupCount: number;
}

export interface PrkaSupervisionItem {
  prkaType: 'PRAKTIKUM' | 'INTERNSHIP' | 'PBS';
  studentCount: number;
}

export interface LecturerWorkloadSummary {
  lecturerId: number;
  lecturerCode: string;
  fullName: string;
  roleTier: keyof RoleWorkloadCaps;
  lectureHours: number;
  prkaEquivalentHours: number;
  totalEffectiveHours: number;
  maxCap: number;
  courseCount: number;
  prkaStudentCount: number;
  status: 'UNDER' | 'OPTIMAL' | 'WARNING' | 'OVERLOAD';
}

export function calculateLecturerWorkload(params: {
  lecturerId: number;
  lecturerCode: string;
  fullName: string;
  roleTier: keyof RoleWorkloadCaps;
  maxHoursOverride: number | null;
  assignments: AssignmentLoadItem[];
  prkaSupervisions: PrkaSupervisionItem[];
  roleCaps: RoleWorkloadCaps;
  prkaConfig: PrkaWeightConfig;
}): LecturerWorkloadSummary {
  const { assignments, prkaSupervisions, roleCaps, prkaConfig } = params;

  let lectureHours = 0;
  const uniqueCourses = new Set<string>();

  for (const a of assignments) {
    uniqueCourses.add(a.courseCode);
    const effective = a.shareMode === 'SPLIT' ? a.weeklyHours * a.shareRatio : a.weeklyHours;
    lectureHours += effective;
  }
  lectureHours = Math.round(lectureHours * 100) / 100;

  let rawPrkaHours = 0;
  let prkaStudentCount = 0;
  for (const p of prkaSupervisions) {
    prkaStudentCount += p.studentCount;
    if (p.prkaType === 'PRAKTIKUM') rawPrkaHours += p.studentCount * prkaConfig.praktikumHoursPerStudent;
    else if (p.prkaType === 'INTERNSHIP') rawPrkaHours += p.studentCount * prkaConfig.internshipHoursPerStudent;
    else rawPrkaHours += p.studentCount * prkaConfig.pbsHoursPerStudent;
  }
  const prkaEquivalentHours = Math.round(Math.min(rawPrkaHours, prkaConfig.maxPrkaHoursCap) * 100) / 100;
  const totalEffectiveHours = Math.round((lectureHours + prkaEquivalentHours) * 100) / 100;
  const maxCap = params.maxHoursOverride ?? roleCaps[params.roleTier] ?? 20;

  let status: LecturerWorkloadSummary['status'] = 'OPTIMAL';
  if (totalEffectiveHours > maxCap) status = 'OVERLOAD';
  else if (totalEffectiveHours >= maxCap * 0.9 && maxCap > 0) status = 'WARNING';
  else if (totalEffectiveHours < maxCap * 0.4 && params.roleTier === 'PENSYARAH') status = 'UNDER';

  return {
    lecturerId: params.lecturerId,
    lecturerCode: params.lecturerCode,
    fullName: params.fullName,
    roleTier: params.roleTier,
    lectureHours,
    prkaEquivalentHours,
    totalEffectiveHours,
    maxCap,
    courseCount: uniqueCourses.size,
    prkaStudentCount,
    status,
  };
}

export function buildWeekBitmask(startWeek: number, endWeek: number, awayWeeks: number[] = []): number {
  let mask = 0;
  const awaySet = new Set(awayWeeks);
  for (let w = startWeek; w <= endWeek; w++) {
    if (w >= 1 && w <= 30 && !awaySet.has(w)) {
      mask |= 1 << (w - 1);
    }
  }
  return mask;
}

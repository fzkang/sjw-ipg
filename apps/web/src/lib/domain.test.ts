import { describe, it, expect } from 'vitest';
import { computeCourseWeeklyHours, computeSplitPattern, calculateLecturerWorkload, buildWeekBitmask } from './workload';
import { evaluateAllocationGuardrails } from './guardrails';
import { validateTimetableEntries } from './validator';
import { DEFAULT_ROLE_CAPS, DEFAULT_PRKA_WEIGHTS, DEFAULT_SPLIT_RULES } from './presets';

describe('SJW-IPG Workload & Hours Accounting', () => {
  it('computes e-MK weekly hours and Jam Luar JW accurately', () => {
    // RBTS6043: 69 KTAL + 1 EP = 70 / 14 = 5 hrs/wk, 0 luar JW
    const rbts = computeCourseWeeklyHours({ fzHours: 69, dtHours: 0, epHours: 1 });
    expect(rbts.weeklyHours).toBe(5);
    expect(rbts.jamLuarJw).toBe(0);

    // MPU7011 (PDPP COS): 16 FZ + 7 DT + 1 EP = 24 / 14 -> round=2 hrs/wk, luar JW = -4
    const mpu = computeCourseWeeklyHours({ fzHours: 16, dtHours: 7, epHours: 1 });
    expect(mpu.weeklyHours).toBe(2);
    expect(mpu.dtWeeklyHours).toBe(1);
    expect(mpu.fzWeeklyHours).toBe(1);
    expect(mpu.jamLuarJw).toBe(-4);
  });

  it('splits team-teaching hours while counting Unit Beruniform full hours and PRKA equivalents', () => {
    const summary = calculateLecturerWorkload({
      lecturerId: 1,
      lecturerCode: 'TEJ',
      fullName: 'Dr. Test',
      roleTier: 'PENSYARAH',
      maxHoursOverride: null,
      assignments: [
        { teachingUnitId: 1, courseCode: 'TSLB3483', weeklyHours: 3, shareMode: 'SPLIT', shareRatio: 0.5, isGabungan: false, groupCount: 1 },
        { teachingUnitId: 2, courseCode: 'MPU3431A', weeklyHours: 2, shareMode: 'FULL', shareRatio: 1.0, isGabungan: true, groupCount: 8 },
      ],
      prkaSupervisions: [{ prkaType: 'PRAKTIKUM', studentCount: 6 }], // 6 * 0.5 = 3h
      roleCaps: DEFAULT_ROLE_CAPS,
      prkaConfig: DEFAULT_PRKA_WEIGHTS,
    });
    expect(summary.lectureHours).toBe(3.5);
    expect(summary.prkaEquivalentHours).toBe(3);
    expect(summary.totalEffectiveHours).toBe(6.5);
    expect(summary.status).toBe('UNDER');
  });

  it('generates standard IPG split patterns and week bitmasks', () => {
    expect(computeSplitPattern(3, DEFAULT_SPLIT_RULES)).toEqual([2, 1]);
    expect(computeSplitPattern(5, DEFAULT_SPLIT_RULES)).toEqual([2, 2, 1]);
    // Weeks 1..4 excluding week 3 -> bits 0,1,3 -> 1 + 2 + 8 = 11
    expect(buildWeekBitmask(1, 4, [3])).toBe(11);
  });
});

describe('SJW-IPG Allocation Guardrails', () => {
  it('flags Kursus Penataran, PAKK pairing, overload, and sync pool self-clash', () => {
    const alerts = evaluateAllocationGuardrails({
      units: [
        {
          id: 1,
          label: 'PKUK7043 - PDPP K1',
          courseCode: 'PKUK7043',
          weeklyHours: 3,
          jamLuarJw: 3,
          syncPoolId: null,
          requiredRoomType: 'BILIK_KULIAH',
          effectiveHeadcount: 25,
          requiresCertificationTag: 'PENATARAN_PKUK7043',
          requiresDomainPairingTag: null,
          assignedLecturers: [{ id: 10, code: 'ABC', fullName: 'En ABC', certifications: [], domainTags: ['EDUP'] }],
        },
        {
          id: 2,
          label: 'PAKK1122 - PPISMP K1',
          courseCode: 'PAKK1122',
          weeklyHours: 2,
          jamLuarJw: 0,
          syncPoolId: 5,
          requiredRoomType: 'BILIK_KULIAH',
          effectiveHeadcount: 25,
          requiresCertificationTag: null,
          requiresDomainPairingTag: 'PAKK',
          assignedLecturers: [{ id: 11, code: 'XYZ', fullName: 'Pn XYZ', certifications: [], domainTags: ['BMMB'] }],
        },
        {
          id: 3,
          label: 'PAKK1142 - Sync Conflict',
          courseCode: 'PAKK1142',
          weeklyHours: 2,
          jamLuarJw: 0,
          syncPoolId: 5,
          requiredRoomType: 'BILIK_KULIAH',
          effectiveHeadcount: 25,
          requiresCertificationTag: null,
          requiresDomainPairingTag: null,
          assignedLecturers: [{ id: 11, code: 'XYZ', fullName: 'Pn XYZ', certifications: [], domainTags: ['BMMB'] }],
        },
      ],
      workloads: [
        {
          lecturerId: 99,
          lecturerCode: 'KGF',
          fullName: 'En Kang',
          roleTier: 'PENSYARAH',
          lectureHours: 35,
          prkaEquivalentHours: 0,
          totalEffectiveHours: 35,
          maxCap: 20,
          courseCount: 2,
          prkaStudentCount: 0,
          status: 'OVERLOAD',
        },
      ],
      roomCaps: { maxCapacityByType: { BILIK_KULIAH: 40 } },
    });

    const codes = alerts.map((a) => a.code);
    expect(codes).toContain('WORKLOAD_OVERLOAD');
    expect(codes).toContain('MISSING_CERTIFICATION');
    expect(codes).toContain('MISSING_DOMAIN_PAIRING');
    expect(codes).toContain('SYNC_POOL_LECTURER_CLASH');
    expect(codes).toContain('JAM_LUAR_JW');
  });
});

describe('SJW-IPG Live Drag-and-Drop Validator', () => {
  it('allows same-room reuse across non-overlapping week masks and flags Friday prayer overlap', () => {
    const issues = validateTimetableEntries({
      entries: [
        {
          id: 1, teachingUnitId: 1, courseCode: 'EDUP3143', label: 'A', blockIndex: 0,
          day: 5, startMin: 660, endMin: 780, // 11:00-13:00 overlaps Sabah Friday prayer 11:30-14:00!
          roomId: 1, roomCode: 'BK-01', roomCapacity: 30, roomType: 'BILIK_KULIAH',
          requiredRoomType: 'BILIK_KULIAH', effectiveHeadcount: 25, activeWeekMask: 0b0011,
          syncPoolId: null, lecturerIds: [1], lecturerCodes: ['L1'], studentGroupIds: [1], studentGroupCodes: ['G1'],
        },
        {
          id: 2, teachingUnitId: 2, courseCode: 'EDUP7013', label: 'B', blockIndex: 0,
          day: 1, startMin: 540, endMin: 660,
          roomId: 1, roomCode: 'BK-01', roomCapacity: 30, roomType: 'BILIK_KULIAH',
          requiredRoomType: 'BILIK_KULIAH', effectiveHeadcount: 25, activeWeekMask: 0b0011,
          syncPoolId: null, lecturerIds: [1], lecturerCodes: ['L1'], studentGroupIds: [1], studentGroupCodes: ['G1'],
        },
        {
          id: 3, teachingUnitId: 3, courseCode: 'EDUP7023', label: 'C (diff weeks)', blockIndex: 0,
          day: 1, startMin: 540, endMin: 660,
          roomId: 1, roomCode: 'BK-01', roomCapacity: 30, roomType: 'BILIK_KULIAH',
          requiredRoomType: 'BILIK_KULIAH', effectiveHeadcount: 25, activeWeekMask: 0b1100, // zero overlap with entry 2!
          syncPoolId: null, lecturerIds: [1], lecturerCodes: ['L1'], studentGroupIds: [1], studentGroupCodes: ['G1'],
        },
      ],
      workDays: [1, 2, 3, 4, 5],
      dayStartMin: 480,
      dayEndMin: 1020,
      lunchWindows: [],
      prayerWindows: [{ day: 5, startMin: 690, endMin: 840, label: 'Solat Jumaat Sabah' }],
      blockedSlots: [],
    });

    expect(issues.some((i) => i.code === 'FORBIDDEN_WINDOW')).toBe(true);
    expect(issues.some((i) => i.code === 'ROOM_CLASH')).toBe(false);
    expect(issues.some((i) => i.code === 'LECTURER_CLASH')).toBe(false);
  });
});

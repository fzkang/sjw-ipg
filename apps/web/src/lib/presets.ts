import type { TimeWindow, BlockedSlotConfig, RoleWorkloadCaps, PrkaWeightConfig, SplitRulesMap } from '@/db/schema';

export interface CampusGridPreset {
  id: string;
  name: string;
  region: string;
  description: string;
  workDays: number[];
  dayStartMin: number;
  dayEndMin: number;
  slotMinutes: number;
  lunchWindows: TimeWindow[];
  prayerWindows: TimeWindow[];
  blockedSlots: BlockedSlotConfig[];
}

export const DAY_LABELS: Record<number, { short: string; ms: string; en: string }> = {
  0: { short: 'Ahd', ms: 'Ahad', en: 'Sunday' },
  1: { short: 'Isn', ms: 'Isnin', en: 'Monday' },
  2: { short: 'Sel', ms: 'Selasa', en: 'Tuesday' },
  3: { short: 'Rab', ms: 'Rabu', en: 'Wednesday' },
  4: { short: 'Kha', ms: 'Khamis', en: 'Thursday' },
  5: { short: 'Jum', ms: 'Jumaat', en: 'Friday' },
  6: { short: 'Sab', ms: 'Sabtu', en: 'Saturday' },
};

export function formatMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const CAMPUS_PRESETS: CampusGridPreset[] = [
  {
    id: 'sabah-sarawak-mon-fri',
    name: 'Sabah & Sarawak (Isnin – Jumaat)',
    region: 'Sabah / Sarawak',
    description: '08:00 – 17:00, rehat 13:00–14:00, Solat Jumaat awal 11:30–14:00, Kokurikulum Rabu petang.',
    workDays: [1, 2, 3, 4, 5],
    dayStartMin: 480,  // 08:00
    dayEndMin: 1020,   // 17:00
    slotMinutes: 30,
    lunchWindows: [
      { day: 1, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 2, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 3, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 4, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
    ],
    prayerWindows: [
      { day: 5, startMin: 690, endMin: 840, label: 'Solat Jumaat (Sabah/Sarawak)' },
    ],
    blockedSlots: [
      { id: 'blk-perhimpunan', day: 1, startMin: 480, endMin: 540, label: 'Perhimpunan / Mentor-Mentee', scope: 'CAMPUS' },
      { id: 'blk-mesyuarat', day: 5, startMin: 840, endMin: 960, label: 'Mesyuarat Pengurusan / Jabatan', scope: 'CAMPUS' },
    ],
  },
  {
    id: 'semenanjung-mon-fri',
    name: 'Semenanjung (Isnin – Jumaat)',
    region: 'Semenanjung (KL/Selangor/Perak/P.Pinang/N9/Melaka/Pahang/Perlis/Johor)',
    description: '08:00 – 17:00, rehat 13:00–14:00, Solat Jumaat 12:30–14:30.',
    workDays: [1, 2, 3, 4, 5],
    dayStartMin: 480,
    dayEndMin: 1020,
    slotMinutes: 30,
    lunchWindows: [
      { day: 1, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 2, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 3, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 4, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
    ],
    prayerWindows: [
      { day: 5, startMin: 750, endMin: 870, label: 'Solat Jumaat (Semenanjung)' },
    ],
    blockedSlots: [
      { id: 'blk-perhimpunan', day: 1, startMin: 480, endMin: 540, label: 'Perhimpunan / Mentor-Mentee', scope: 'CAMPUS' },
    ],
  },
  {
    id: 'kumpulan-a-sun-thu',
    name: 'Kumpulan A (Ahad – Khamis)',
    region: 'Kedah / Kelantan / Terengganu',
    description: '08:00 – 17:00 Ahad–Rabu, Khamis tamat 15:30, rehat 13:00–14:00.',
    workDays: [0, 1, 2, 3, 4],
    dayStartMin: 480,
    dayEndMin: 1020,
    slotMinutes: 30,
    lunchWindows: [
      { day: 0, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 1, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 2, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 3, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
      { day: 4, startMin: 780, endMin: 840, label: 'Rehat Tengah Hari' },
    ],
    prayerWindows: [],
    blockedSlots: [
      { id: 'blk-perhimpunan-ahd', day: 0, startMin: 480, endMin: 540, label: 'Perhimpunan / Mentor-Mentee', scope: 'CAMPUS' },
      { id: 'blk-khamis-awal', day: 4, startMin: 930, endMin: 1020, label: 'Tamat Awal Hari Khamis', scope: 'CAMPUS' },
    ],
  },
];

export const DEFAULT_ROLE_CAPS: RoleWorkloadCaps = {
  PENGARAH: 2,
  TIMBALAN_PENGARAH: 4,
  KETUA_JABATAN: 12,
  KETUA_UNIT: 14,
  PENSYARAH: 20,
};

export const DEFAULT_PRKA_WEIGHTS: PrkaWeightConfig = {
  praktikumHoursPerStudent: 0.5,
  internshipHoursPerStudent: 0.25,
  pbsHoursPerStudent: 0.25,
  maxPrkaHoursCap: 8,
};

export const DEFAULT_SPLIT_RULES: SplitRulesMap = {
  '1': [1],
  '2': [2],
  '3': [2, 1],
  '4': [2, 2],
  '5': [2, 2, 1],
  '6': [2, 2, 2],
};

export const ROOM_TYPE_LABELS: Record<string, string> = {
  BILIK_KULIAH: 'Bilik Kuliah',
  BENGKEL_RBT: 'Bengkel RBT',
  MAKMAL_SAINS: 'Makmal Sains',
  STUDIO_PSV: 'Studio Seni Visual',
  BILIK_MUZIK: 'Bilik Muzik',
  PADANG_GIM: 'Padang / Gimnasium',
  DEWAN: 'Dewan Besar / Kuliah',
  SURAU: 'Surau / Bilik Agama',
  MAKMAL_KOMPUTER: 'Makmal Komputer',
  DALAM_TALIAN: 'Dalam Talian (Virtual)',
};

import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// ---------- Type Helpers for JSONB Configs ----------
export interface TimeWindow {
  day: number; // 0=Sun, 1=Mon, ..., 6=Sat
  startMin: number; // minutes from midnight, e.g. 690 = 11:30
  endMin: number;   // e.g. 840 = 14:00
  label: string;
}

export interface BlockedSlotConfig {
  id: string;
  day: number;
  startMin: number;
  endMin: number;
  label: string;
  scope: 'CAMPUS' | 'COHORT' | 'DEPARTMENT';
  targetCode?: string;
}

export interface RoleWorkloadCaps {
  PENGARAH: number;
  TIMBALAN_PENGARAH: number;
  KETUA_JABATAN: number;
  KETUA_UNIT: number;
  PENSYARAH: number;
}

export interface PrkaWeightConfig {
  praktikumHoursPerStudent: number;
  internshipHoursPerStudent: number;
  pbsHoursPerStudent: number;
  maxPrkaHoursCap: number;
}

export type SplitRulesMap = Record<string, number[]>; // e.g. { "1": [1], "2": [2], "3": [2,1], "4": [2,2], "5": [2,2,1] }

// ---------- 1. Campuses & Self-Managed Auth ----------
export const campuses = pgTable('campuses', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g. IPGKK, IPGKSAH
  name: text('name').notNull(),          // e.g. Institut Pendidikan Guru Kampus Keningau
  state: text('state').notNull().default('Sabah'),
  isActive: boolean('is_active').notNull().default(true),
  publicToken: text('public_token').notNull().unique(),
  // Time Grid Configuration (multi-campus adaptable)
  workDays: jsonb('work_days').$type<number[]>().notNull().default([1, 2, 3, 4, 5]), // 1=Mon..5=Fri, or 0=Sun..4=Thu
  dayStartMin: integer('day_start_min').notNull().default(480), // 08:00
  dayEndMin: integer('day_end_min').notNull().default(1020),    // 17:00
  slotMinutes: integer('slot_minutes').notNull().default(30),   // 30-min grid ticks
  lunchWindows: jsonb('lunch_windows').$type<TimeWindow[]>().notNull().default([]),
  prayerWindows: jsonb('prayer_windows').$type<TimeWindow[]>().notNull().default([]),
  blockedSlots: jsonb('blocked_slots').$type<BlockedSlotConfig[]>().notNull().default([]),
  defaultSplitRules: jsonb('default_split_rules')
    .$type<SplitRulesMap>()
    .notNull()
    .default({ '1': [1], '2': [2], '3': [2, 1], '4': [2, 2], '5': [2, 2, 1], '6': [2, 2, 2] }),
  roleWorkloadCaps: jsonb('role_workload_caps')
    .$type<RoleWorkloadCaps>()
    .notNull()
    .default({
      PENGARAH: 2,
      TIMBALAN_PENGARAH: 4,
      KETUA_JABATAN: 12,
      KETUA_UNIT: 14,
      PENSYARAH: 20,
    }),
  prkaWeightConfig: jsonb('prka_weight_config')
    .$type<PrkaWeightConfig>()
    .notNull()
    .default({
      praktikumHoursPerStudent: 0.5,
      internshipHoursPerStudent: 0.25,
      pbsHoursPerStudent: 0.25,
      maxPrkaHoursCap: 8,
    }),
  isoDocCode: text('iso_doc_code').notNull().default('LAM-PT-03-01'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<'SUPER_ADMIN' | 'CAMPUS_ADMIN'>().notNull().default('CAMPUS_ADMIN'),
  campusId: integer('campus_id').references(() => campuses.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const authSessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(), // random 32-byte hex token
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  activeCampusId: integer('active_campus_id').references(() => campuses.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ---------- 2. Campus Resources (Departments, Lecturers, Rooms) ----------
export const departments = pgTable(
  'departments',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'cascade' }),
    code: text('code').notNull(), // JIP, JB, JSTEM, JAPIM, JSS, JPSV, JPJK/KOKUM, JHEP, JKA, UPRAK...
    name: text('name').notNull(),
    isAcademic: boolean('is_academic').notNull().default(true),
  },
  (t) => [uniqueIndex('dept_campus_code_idx').on(t.campusId, t.code)],
);

export const coursePrefixMappings = pgTable(
  'course_prefix_mappings',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'cascade' }),
    prefix: text('prefix').notNull(), // EDUP, BMMB, RBTS, MPU3312...
    departmentId: integer('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'cascade' }),
  },
  (t) => [uniqueIndex('prefix_campus_idx').on(t.campusId, t.prefix)],
);

export const lecturers = pgTable(
  'lecturers',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'cascade' }),
    code: text('code').notNull(), // HBS, KGF, SBE, JPJ...
    fullName: text('full_name').notNull(),
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    roleTier: text('role_tier')
      .$type<'PENGARAH' | 'TIMBALAN_PENGARAH' | 'KETUA_JABATAN' | 'KETUA_UNIT' | 'PENSYARAH'>()
      .notNull()
      .default('PENSYARAH'),
    maxHoursOverride: doublePrecision('max_hours_override'),
    certifications: jsonb('certifications').$type<string[]>().notNull().default([]), // e.g. ["PENATARAN_PKUK7043"]
    domainTags: jsonb('domain_tags').$type<string[]>().notNull().default([]),         // e.g. ["PAKK", "RBT", "BMMB"]
    unavailableWindows: jsonb('unavailable_windows').$type<TimeWindow[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('lect_campus_code_idx').on(t.campusId, t.code)],
);

export type RoomType =
  | 'BILIK_KULIAH'
  | 'BENGKEL_RBT'
  | 'MAKMAL_SAINS'
  | 'STUDIO_PSV'
  | 'BILIK_MUZIK'
  | 'PADANG_GIM'
  | 'DEWAN'
  | 'SURAU'
  | 'MAKMAL_KOMPUTER'
  | 'DALAM_TALIAN';

export const rooms = pgTable(
  'rooms',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    building: text('building').notNull().default('Blok Akademik'),
    roomType: text('room_type').$type<RoomType>().notNull().default('BILIK_KULIAH'),
    capacity: integer('capacity').notNull().default(30),
    isVirtual: boolean('is_virtual').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('room_campus_code_idx').on(t.campusId, t.code)],
);

// ---------- 3. e-MK Course Catalog ----------
export const courses = pgTable(
  'courses',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'cascade' }),
    code: text('code').notNull(), // EDUP3143, BMMB3243, RBTS6043, MPU3431a...
    title: text('title').notNull(),
    component: text('component').notNull().default('TERAS'), // TERAS, ASAS PENDIDIKAN, MPU, ELEKTIF TERAS, ELEKTIF TERBUKA, GENERIK, AMALAN PROFESIONAL
    departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
    credits: doublePrecision('credits').notNull().default(3),
    ktalHours: doublePrecision('ktal_hours').notNull().default(36), // total semester KTAL/FZ+DT
    fzHours: doublePrecision('fz_hours').notNull().default(36),
    dtHours: doublePrecision('dt_hours').notNull().default(0),
    epHours: doublePrecision('ep_hours').notNull().default(6),
    semesterWeeks: integer('semester_weeks').notNull().default(14),
    weeklyHoursOverride: integer('weekly_hours_override'), // optional override if different from round((fz+dt+ep)/14)
    requiredRoomType: text('required_room_type').$type<RoomType>().notNull().default('BILIK_KULIAH'),
    defaultSplitPattern: jsonb('default_split_pattern').$type<number[] | null>(),
    emkUrl: text('emk_url'),
    requiresCertificationTag: text('requires_certification_tag'), // e.g. PENATARAN_PKUK7043
    requiresDomainPairingTag: text('requires_domain_pairing_tag'), // e.g. PAKK
    isPrka: boolean('is_prka').notNull().default(false),
    notes: text('notes'),
  },
  (t) => [uniqueIndex('course_campus_code_idx').on(t.campusId, t.code)],
);

// ---------- 4. Academic Sessions, Cohorts, Student Groups ----------
export const academicSessions = pgTable('academic_sessions', {
  id: serial('id').primaryKey(),
  campusId: integer('campus_id')
    .notNull()
    .references(() => campuses.id, { onDelete: 'cascade' }),
  name: text('name').notNull(), // e.g. Sesi Jan - Mei 2027
  startDate: text('start_date').notNull().default('2027-01-11'),
  totalWeeks: integer('total_weeks').notNull().default(18),
  isCurrent: boolean('is_current').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const cohorts = pgTable('cohorts', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => academicSessions.id, { onDelete: 'cascade' }),
  code: text('code').notNull(), // T4S2, T3S2, T2S2, T1S2, PPISMP, PDPP, PDPP_COS
  name: text('name').notNull(), // PISMP 25-30 Thn 1 Sem 2
  programme: text('programme').notNull().default('PISMP'), // PISMP, PPISMP, PDPP, PDPP_COS
  startWeek: integer('start_week').notNull().default(1), // 1-indexed within session horizon
  endWeek: integer('end_week').notNull().default(14),
  awayWeeks: jsonb('away_weeks').$type<number[]>().notNull().default([]), // e.g. Praktikum/PBS weeks
});

export const studentGroups = pgTable('student_groups', {
  id: serial('id').primaryKey(),
  cohortId: integer('cohort_id')
    .notNull()
    .references(() => cohorts.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),       // e.g. T1-BM-K1
  name: text('name').notNull(),       // e.g. 01 BAHASA MELAYU K1 SK
  studentCount: integer('student_count').notNull().default(24),
  isOffCampus: boolean('is_off_campus').notNull().default(false), // e.g. T4 Praktikum Fasa 2
});

// ---------- 5. Stage 1 Allocation (Sync Pools, Teaching Units, Assignments, PRKA) ----------
export type SyncPoolType = 'UNIT_BERUNIFORM' | 'RELIGION_SPLIT' | 'ELEKTIF_TERAS' | 'ELEKTIF_TERBUKA';

export const syncPools = pgTable('sync_pools', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => academicSessions.id, { onDelete: 'cascade' }),
  cohortId: integer('cohort_id').references(() => cohorts.id, { onDelete: 'set null' }),
  name: text('name').notNull(), // e.g. T1 Unit Beruniform (5-Way), T3 PAI/PM Split, T2 Elektif Teras
  poolType: text('pool_type').$type<SyncPoolType>().notNull(),
  preferredDay: integer('preferred_day'),       // optional e.g. 3 (Wed) for Kokurikulum
  preferredStartMin: integer('preferred_start_min'), // optional e.g. 840 (14:00)
});

export const teachingUnits = pgTable(
  'teaching_units',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => academicSessions.id, { onDelete: 'cascade' }),
    courseId: integer('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    syncPoolId: integer('sync_pool_id').references(() => syncPools.id, { onDelete: 'set null' }),
    label: text('label').notNull(), // human readable label e.g. "EDUP6034 - BM K1-K3 (Gabungan)"
    isGabungan: boolean('is_gabungan').notNull().default(false),
    headcountOverride: integer('headcount_override'), // e.g. 79 for PAI split across 6 classes
    weeklyHours: integer('weekly_hours').notNull().default(3),
    fzWeeklyHours: integer('fz_weekly_hours').notNull().default(3),
    dtWeeklyHours: integer('dt_weekly_hours').notNull().default(0),
    epAsyncHours: doublePrecision('ep_async_hours').notNull().default(0),
    jamLuarJw: doublePrecision('jam_luar_jw').notNull().default(0),
    splitPattern: jsonb('split_pattern').$type<number[]>().notNull().default([2, 1]),
    requiredRoomType: text('required_room_type').$type<RoomType>().notNull().default('BILIK_KULIAH'),
    activeWeekMask: integer('active_week_mask').notNull().default(16383), // 14-week bitmask: (1<<14)-1
    notes: text('notes'),
  },
  (t) => [index('tu_session_idx').on(t.sessionId)],
);

export const teachingUnitGroups = pgTable(
  'teaching_unit_groups',
  {
    id: serial('id').primaryKey(),
    teachingUnitId: integer('teaching_unit_id')
      .notNull()
      .references(() => teachingUnits.id, { onDelete: 'cascade' }),
    studentGroupId: integer('student_group_id')
      .notNull()
      .references(() => studentGroups.id, { onDelete: 'cascade' }),
  },
  (t) => [uniqueIndex('tug_unique_idx').on(t.teachingUnitId, t.studentGroupId)],
);

export const teachingAssignments = pgTable(
  'teaching_assignments',
  {
    id: serial('id').primaryKey(),
    teachingUnitId: integer('teaching_unit_id')
      .notNull()
      .references(() => teachingUnits.id, { onDelete: 'cascade' }),
    lecturerId: integer('lecturer_id')
      .notNull()
      .references(() => lecturers.id, { onDelete: 'cascade' }),
    shareMode: text('share_mode').$type<'FULL' | 'SPLIT'>().notNull().default('FULL'),
    shareRatio: doublePrecision('share_ratio').notNull().default(1.0), // 1.0 for single or FULL team; 0.5 for 2-way SPLIT
  },
  (t) => [uniqueIndex('ta_unique_idx').on(t.teachingUnitId, t.lecturerId)],
);

export const prkaSupervisions = pgTable('prka_supervisions', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => academicSessions.id, { onDelete: 'cascade' }),
  lecturerId: integer('lecturer_id')
    .notNull()
    .references(() => lecturers.id, { onDelete: 'cascade' }),
  courseCode: text('course_code').notNull(), // PRKA3245, PRKA3272, PRKA7011
  prkaType: text('prka_type').$type<'PRAKTIKUM' | 'INTERNSHIP' | 'PBS'>().notNull().default('PRAKTIKUM'),
  studentGroupId: integer('student_group_id').references(() => studentGroups.id, { onDelete: 'set null' }),
  studentCount: integer('student_count').notNull().default(1),
});

// ---------- 6. Stage 2 Timetable Runs, Blocks & Scheduled Entries ----------
export const timetableRuns = pgTable('timetable_runs', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => academicSessions.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  status: text('status')
    .$type<'DRAFT' | 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'INFEASIBLE' | 'FAILED'>()
    .notNull()
    .default('DRAFT'),
  isPublished: boolean('is_published').notNull().default(false),
  solverStatus: text('solver_status'),
  solveTimeMs: integer('solve_time_ms'),
  hardViolations: integer('hard_violations').notNull().default(0),
  softPenalty: integer('soft_penalty').notNull().default(0),
  softWeights: jsonb('soft_weights').$type<Record<string, number>>().notNull().default({
    studentGaps: 10,
    lecturerConsecutive: 15,
    afternoonOutdoor: 20,
    roomStability: 5,
    dailyBalance: 8,
  }),
  diagnostics: jsonb('diagnostics').$type<{
    preflightErrors?: string[];
    preflightWarnings?: string[];
    validationViolations?: string[];
    summary?: Record<string, unknown>;
  }>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  publishedAt: timestamp('published_at'),
});

export const scheduledEntries = pgTable(
  'scheduled_entries',
  {
    id: serial('id').primaryKey(),
    runId: integer('run_id')
      .notNull()
      .references(() => timetableRuns.id, { onDelete: 'cascade' }),
    teachingUnitId: integer('teaching_unit_id')
      .notNull()
      .references(() => teachingUnits.id, { onDelete: 'cascade' }),
    blockIndex: integer('block_index').notNull().default(0), // 0, 1, 2 for split blocks e.g. 2+1
    durationHours: integer('duration_hours').notNull().default(2),
    deliveryMode: text('delivery_mode').$type<'FIZIKAL' | 'DALAM_TALIAN'>().notNull().default('FIZIKAL'),
    day: integer('day').notNull(),             // 0=Sun..6=Sat
    startMin: integer('start_min').notNull(),  // e.g. 480 = 08:00
    endMin: integer('end_min').notNull(),      // e.g. 600 = 10:00
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    isLocked: boolean('is_locked').notNull().default(false),
  },
  (t) => [index('se_run_idx').on(t.runId)],
);

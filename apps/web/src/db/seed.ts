import fs from 'fs';
if (fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}
import path from 'path';
import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import {
  db,
  campuses,
  users,
  departments,
  coursePrefixMappings,
  lecturers,
  rooms,
  courses,
  academicSessions,
  cohorts,
  studentGroups,
  syncPools,
  teachingUnits,
  teachingUnitGroups,
  teachingAssignments,
  prkaSupervisions,
  type RoomType,
} from './index';
import { hashPassword } from '../lib/auth';
import { CAMPUS_PRESETS, DEFAULT_ROLE_CAPS, DEFAULT_PRKA_WEIGHTS, DEFAULT_SPLIT_RULES } from '../lib/presets';
import { computeCourseWeeklyHours, computeSplitPattern, buildWeekBitmask } from '../lib/workload';

const EXCEL_PATH =
  process.env.SEED_EXCEL_PATH ||
  '/home/antigravity/upload/AGIHAN MENGAJAR PISMP_PPISMP SESI JAN-MEI 2027.xlsx';

function cellStr(val: ExcelJS.CellValue | undefined): string {
  if (val == null) return '';
  if (typeof val === 'object') {
    if ('result' in val && val.result != null) return String(val.result).trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('text' in val && val.text != null) return String(val.text).trim();
    if ('hyperlink' in val && 'text' in val) return String(val.text).trim();
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

function cellNum(val: ExcelJS.CellValue | undefined): number {
  const s = cellStr(val);
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function inferRoomType(courseCode: string, component: string): RoomType {
  const code = courseCode.toUpperCase();
  if (code.startsWith('RBTS') || code.startsWith('PAKL')) return 'BENGKEL_RBT';
  if (code.startsWith('SCES') || code.startsWith('ESCS')) return 'MAKMAL_SAINS';
  if (code.startsWith('PSVK')) return 'STUDIO_PSV';
  if (code.startsWith('PEAM')) return 'BILIK_MUZIK';
  if (code.startsWith('PJMS') || code.startsWith('MPU34') || code.startsWith('MPU64') || code.startsWith('MPU7011')) {
    return 'PADANG_GIM';
  }
  if (code.startsWith('GAPD')) return 'MAKMAL_KOMPUTER';
  if (code.startsWith('PIMK') || code === 'MPU3312') return 'SURAU';
  if (component.includes('KOKURIKULUM')) return 'PADANG_GIM';
  return 'BILIK_KULIAH';
}

function inferRoleTier(deptCode: string, idx: number): 'PENGARAH' | 'TIMBALAN_PENGARAH' | 'KETUA_JABATAN' | 'KETUA_UNIT' | 'PENSYARAH' {
  if (deptCode === 'P') return 'PENGARAH';
  if (deptCode === 'TP') return 'TIMBALAN_PENGARAH';
  if (idx === 0 && deptCode.startsWith('J')) return 'KETUA_JABATAN';
  if (idx === 0 && deptCode.startsWith('U')) return 'KETUA_UNIT';
  return 'PENSYARAH';
}

function parseHeadcount(header: string): number {
  const m = header.match(/(\d+)\s*(?:ORANG|PELAJAR)/i);
  if (m) return Math.max(10, parseInt(m[1], 10));
  return 24;
}

async function seed() {
  console.log('🌱 Starting SJW-IPG Database Seed...');

  // 1. Bootstrap Super Admin account
  const superEmail = (process.env.SUPER_ADMIN_EMAIL || 'superadmin@sjw-ipg.edu.my').toLowerCase();
  const superPassword = process.env.SUPER_ADMIN_PASSWORD || 'SuperAdmin@2027!';
  const superName = process.env.SUPER_ADMIN_NAME || 'Super Admin SJW-IPG';

  const existingSuper = await db.select().from(users).where(eq(users.email, superEmail)).limit(1);
  if (existingSuper.length === 0) {
    await db.insert(users).values({
      email: superEmail,
      fullName: superName,
      passwordHash: hashPassword(superPassword),
      role: 'SUPER_ADMIN',
      campusId: null,
      isActive: true,
    });
    console.log(`✅ Created Super Admin: ${superEmail}`);
  } else {
    console.log(`ℹ️  Super Admin already exists: ${superEmail}`);
  }

  // 2. Check if IPG Kampus Keningau already seeded
  const shouldReset = process.argv.includes('--reset');
  const existingCampus = await db.select().from(campuses).where(eq(campuses.code, 'IPGKK')).limit(1);
  if (existingCampus.length > 0) {
    if (shouldReset) {
      await db.delete(campuses).where(eq(campuses.code, 'IPGKK'));
      await db.delete(campuses).where(eq(campuses.code, 'IPGKSAH'));
      console.log('♻️  Cleared existing IPGKK & IPGKSAH campuses for fresh seed.');
    } else {
      console.log('ℹ️  IPG Kampus Keningau (IPGKK) already seeded. Skipping duplicate seed.');
      process.exit(0);
    }
  }

  const sabahPreset = CAMPUS_PRESETS[0];
  const [campus] = await db
    .insert(campuses)
    .values({
      code: 'IPGKK',
      name: 'Institut Pendidikan Guru Kampus Keningau',
      state: 'Sabah',
      publicToken: 'ipgkk-jan-mei-2027',
      workDays: sabahPreset.workDays,
      dayStartMin: sabahPreset.dayStartMin,
      dayEndMin: sabahPreset.dayEndMin,
      slotMinutes: sabahPreset.slotMinutes,
      lunchWindows: sabahPreset.lunchWindows,
      prayerWindows: sabahPreset.prayerWindows,
      blockedSlots: sabahPreset.blockedSlots,
      defaultSplitRules: DEFAULT_SPLIT_RULES,
      roleWorkloadCaps: DEFAULT_ROLE_CAPS,
      prkaWeightConfig: DEFAULT_PRKA_WEIGHTS,
      isoDocCode: 'LAM-PT-03-01 (IPGKK)',
    })
    .returning();

  // Create Campus Admin account for IPGKK
  await db
    .insert(users)
    .values({
      email: 'penyelaras.keningau@sjw-ipg.edu.my',
      fullName: 'Penyelaras Jadual Waktu IPGKK',
      passwordHash: hashPassword('Keningau@2027!'),
      role: 'CAMPUS_ADMIN',
      campusId: campus.id,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: { campusId: campus.id, isActive: true },
    });
  console.log('✅ Created IPGKK Campus & Campus Admin (penyelaras.keningau@sjw-ipg.edu.my)');

  // Also register a second sample Sun-Thu campus (IPG Kampus Sultan Abdul Halim, Kedah) to demonstrate multi-campus Super Admin management
  const kedahPreset = CAMPUS_PRESETS[2];
  const [kedahCampus] = await db
    .insert(campuses)
    .values({
      code: 'IPGKSAH',
      name: 'Institut Pendidikan Guru Kampus Sultan Abdul Halim',
      state: 'Kedah',
      publicToken: 'ipgksah-2027',
      workDays: kedahPreset.workDays,
      dayStartMin: kedahPreset.dayStartMin,
      dayEndMin: kedahPreset.dayEndMin,
      slotMinutes: kedahPreset.slotMinutes,
      lunchWindows: kedahPreset.lunchWindows,
      prayerWindows: kedahPreset.prayerWindows,
      blockedSlots: kedahPreset.blockedSlots,
      defaultSplitRules: DEFAULT_SPLIT_RULES,
      roleWorkloadCaps: DEFAULT_ROLE_CAPS,
      prkaWeightConfig: DEFAULT_PRKA_WEIGHTS,
      isoDocCode: 'LAM-PT-03-01 (IPGKSAH)',
    })
    .returning();

  await db
    .insert(users)
    .values({
      email: 'penyelaras.kedah@sjw-ipg.edu.my',
      fullName: 'Penyelaras Jadual Waktu IPGKSAH',
      passwordHash: hashPassword('Kedah@2027!'),
      role: 'CAMPUS_ADMIN',
      campusId: kedahCampus.id,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: { campusId: kedahCampus.id, isActive: true },
    });
  await db.insert(rooms).values({
    campusId: kedahCampus.id,
    code: 'ONLINE-01',
    name: 'Bilik Dalam Talian',
    building: 'Maya',
    roomType: 'DALAM_TALIAN',
    capacity: 500,
    isVirtual: true,
  });
  await db.insert(academicSessions).values({
    campusId: kedahCampus.id,
    name: 'Sesi Jan - Mei 2027',
    startDate: '2027-01-10',
    totalWeeks: 18,
    isCurrent: true,
  });

  // 3. Seed realistic IPG Kampus Keningau Room Inventory
  const roomSeedData: Array<{ code: string; name: string; building: string; roomType: RoomType; capacity: number; isVirtual?: boolean }> = [
    ...Array.from({ length: 24 }, (_, i) => ({
      code: `BK-${String(i + 1).padStart(2, '0')}`,
      name: `Bilik Kuliah ${i + 1}`,
      building: i < 12 ? 'Blok Akademik A' : 'Blok Akademik B',
      roomType: 'BILIK_KULIAH' as RoomType,
      capacity: i < 6 ? 40 : 32,
    })),
    { code: 'DK-01', name: 'Dewan Kuliah 1 (Gabungan)', building: 'Blok Utama', roomType: 'DEWAN', capacity: 120 },
    { code: 'DK-02', name: 'Dewan Kuliah 2 (Gabungan)', building: 'Blok Utama', roomType: 'DEWAN', capacity: 100 },
    { code: 'DEWAN-BESAR', name: 'Dewan Besar IPGKK', building: 'Blok Utama', roomType: 'DEWAN', capacity: 300 },
    { code: 'BRBT-01', name: 'Bengkel RBT 1 (Kayu & Logam)', building: 'Blok JSTEM', roomType: 'BENGKEL_RBT', capacity: 35 },
    { code: 'BRBT-02', name: 'Bengkel RBT 2 (Elektrik & Elektronik)', building: 'Blok JSTEM', roomType: 'BENGKEL_RBT', capacity: 35 },
    { code: 'BRBT-03', name: 'Bengkel RBT 3 (Kulinari & SRT)', building: 'Blok JSTEM', roomType: 'BENGKEL_RBT', capacity: 35 },
    { code: 'BRBT-04', name: 'Bengkel RBT 4 (Pertanian & Reka Bentuk)', building: 'Blok JSTEM', roomType: 'BENGKEL_RBT', capacity: 35 },
    { code: 'MSN-01', name: 'Makmal Sains 1 (Kimia/Fizik)', building: 'Blok JSTEM', roomType: 'MAKMAL_SAINS', capacity: 35 },
    { code: 'MSN-02', name: 'Makmal Sains 2 (Biologi/Am)', building: 'Blok JSTEM', roomType: 'MAKMAL_SAINS', capacity: 35 },
    { code: 'MSN-03', name: 'Makmal Sains 3 (STEM)', building: 'Blok JSTEM', roomType: 'MAKMAL_SAINS', capacity: 35 },
    { code: 'SPSV-01', name: 'Studio Seni Visual 1 (Catan & Cetakan)', building: 'Blok JPSV', roomType: 'STUDIO_PSV', capacity: 35 },
    { code: 'SPSV-02', name: 'Studio Seni Visual 2 (Kraf & Reka Bentuk)', building: 'Blok JPSV', roomType: 'STUDIO_PSV', capacity: 35 },
    { code: 'SPSV-03', name: 'Studio Seni Visual 3 (Visual)', building: 'Blok JPSV', roomType: 'STUDIO_PSV', capacity: 35 },
    { code: 'BMZ-01', name: 'Bilik Muzik 1', building: 'Blok JPSV', roomType: 'BILIK_MUZIK', capacity: 35 },
    { code: 'BMZ-02', name: 'Bilik Muzik 2', building: 'Blok JPSV', roomType: 'BILIK_MUZIK', capacity: 35 },
    { code: 'PDG-01', name: 'Padang Utama & Trek', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'GIM-01', name: 'Gimnasium & Dewan Sukan', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'PDG-02', name: 'Gelanggang Serbaguna & Tapak Koko A', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'PDG-03', name: 'Tapak Kokurikulum B', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'PDG-04', name: 'Tapak Kokurikulum C', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'PDG-05', name: 'Tapak Kokurikulum D', building: 'Kompleks Sukan', roomType: 'PADANG_GIM', capacity: 120 },
    { code: 'SURAU-01', name: 'Surau / Bilik Kuliah JAPIM 1', building: 'Blok JAPIM', roomType: 'SURAU', capacity: 90 },
    { code: 'SURAU-02', name: 'Bilik Kuliah JAPIM 2', building: 'Blok JAPIM', roomType: 'SURAU', capacity: 45 },
    { code: 'MKOM-01', name: 'Makmal Komputer 1', building: 'Blok Teknologi', roomType: 'MAKMAL_KOMPUTER', capacity: 40 },
    { code: 'MKOM-02', name: 'Makmal Komputer 2', building: 'Blok Teknologi', roomType: 'MAKMAL_KOMPUTER', capacity: 40 },
    { code: 'MKOM-03', name: 'Makmal Komputer 3', building: 'Blok Teknologi', roomType: 'MAKMAL_KOMPUTER', capacity: 40 },
    { code: 'ONLINE-01', name: 'Bilik Dalam Talian (Google Meet / DELIMa)', building: 'Maya', roomType: 'DALAM_TALIAN', capacity: 500, isVirtual: true },
  ];

  await db.insert(rooms).values(
    roomSeedData.map((r) => ({
      campusId: campus.id,
      code: r.code,
      name: r.name,
      building: r.building,
      roomType: r.roomType,
      capacity: r.capacity,
      isVirtual: Boolean(r.isVirtual),
    })),
  );
  console.log(`✅ Seeded ${roomSeedData.length} IPGKK rooms (incl. Bengkel RBT, Makmal, Studio, Padang, Dewan, Online)`);

  // 4. Parse uploaded IPG Kampus Keningau Excel Workbook
  if (!fs.existsSync(EXCEL_PATH)) {
    console.warn(`⚠️  Seed Excel not found at ${EXCEL_PATH}. Basic campus created without Excel data.`);
    process.exit(0);
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(EXCEL_PATH);

  // 4a. Parse KOD NAMA PENSYARAH -> Departments & Lecturers
  const deptNameMap: Record<string, string> = {
    P: 'Pengarah',
    TP: 'Timbalan Pengarah',
    JHEP: 'Jabatan Hal Ehwal Pelajar',
    JKA: 'Jabatan Kecemerlangan Akademik',
    JIP: 'Jabatan Ilmu Pendidikan',
    JB: 'Jabatan Bahasa',
    JSTEM: 'Jabatan Sains, Teknologi, Kejuruteraan & Matematik',
    JAPIM: 'Jabatan Pendidikan Islam & Moral',
    JSS: 'Jabatan Sains Sosial',
    JPSV: 'Jabatan Pendidikan Seni Visual & Muzik',
    JPSVM: 'Jabatan Pendidikan Seni Visual & Muzik',
    'JPJK / KOKUM': 'Jabatan Pendidikan Jasmani, Kesihatan & Kokurikulum',
    'PJK & KOKUM': 'Jabatan Pendidikan Jasmani, Kesihatan & Kokurikulum',
    JPPI: 'Jabatan Perancangan, Penyelidikan & Inovasi',
    JAPEP: 'Jabatan Pembangunan Profesionalisme & Pendidikan Berterusan',
    JPL: 'Jabatan Pembangunan Latihan',
    UPP: 'Unit Peperiksaan & Penilaian',
    UPRAK: 'Unit Praktikum',
    UPSK: 'Unit Psikologi & Kaunseling',
    UPS: 'Unit Pusat Sumber',
    UKP: 'Unit Khidmat Pengurusan',
  };

  const deptIdByCode = new Map<string, number>();
  async function ensureDept(rawCode: string): Promise<number> {
    let norm = rawCode.trim().toUpperCase();
    if (norm === 'JPSVM') norm = 'JPSV';
    if (norm === 'PJK & KOKUM') norm = 'JPJK / KOKUM';
    if (deptIdByCode.has(norm)) return deptIdByCode.get(norm)!;
    const [d] = await db
      .insert(departments)
      .values({
        campusId: campus.id,
        code: norm,
        name: deptNameMap[norm] || norm,
        isAcademic: ['JIP', 'JB', 'JSTEM', 'JAPIM', 'JSS', 'JPSV', 'JPJK / KOKUM'].includes(norm),
      })
      .returning();
    deptIdByCode.set(norm, d.id);
    return d.id;
  }

  const lectSheet = wb.getWorksheet('KOD NAMA PENSYARAH');
  const lectIdByCode = new Map<string, number>();
  const deptMemberCounter = new Map<string, number>();
  let currentDept = 'JIP';

  if (lectSheet) {
    for (let r = 3; r <= lectSheet.rowCount; r++) {
      const row = lectSheet.getRow(r);
      const deptVal = cellStr(row.getCell(2).value);
      const nameVal = cellStr(row.getCell(3).value);
      const codeVal = cellStr(row.getCell(4).value).replace(/'/g, '').toUpperCase();
      if (deptVal) currentDept = deptVal;
      if (!nameVal || !codeVal || codeVal.length > 10) continue;
      if (lectIdByCode.has(codeVal)) continue;

      const deptId = await ensureDept(currentDept);
      const idx = deptMemberCounter.get(currentDept) ?? 0;
      deptMemberCounter.set(currentDept, idx + 1);

      const domainTags: string[] = [];
      if (currentDept === 'JIP') domainTags.push('EDUP', 'PAKK', 'PKUK');
      if (currentDept === 'JB') domainTags.push('BMMB', 'TSLB', 'BKDB');
      if (currentDept === 'JSTEM') domainTags.push('RBT', 'SCES');
      if (currentDept === 'JAPIM') domainTags.push('PAI', 'PM');
      if (currentDept === 'JSS') domainTags.push('SJHK');
      if (currentDept === 'JPSV') domainTags.push('PSVK', 'PEAM');
      if (currentDept.includes('PJK')) domainTags.push('PJMS', 'PKES', 'KOKUM');

      // Tag known certified lecturers for PKUK7043 (from workbook)
      const certifications: string[] = [];
      if (['HRY', 'ABB', 'JPJ', 'NHA', 'FMU', 'QWO'].includes(codeVal)) {
        certifications.push('PENATARAN_PKUK7043');
      }

      const [lect] = await db
        .insert(lecturers)
        .values({
          campusId: campus.id,
          code: codeVal,
          fullName: nameVal,
          departmentId: deptId,
          roleTier: inferRoleTier(currentDept, idx),
          certifications,
          domainTags,
        })
        .returning();
      lectIdByCode.set(codeVal, lect.id);
    }
  }
  console.log(`✅ Seeded ${deptIdByCode.size} departments & ${lectIdByCode.size} lecturers from KOD NAMA PENSYARAH`);

  // 4b. Parse PEMETAAN KURSUS -> Course Prefix Mappings
  const mapSheet = wb.getWorksheet('PEMETAAN KURSUS');
  const prefixToDeptId = new Map<string, number>();
  if (mapSheet) {
    for (let r = 2; r <= mapSheet.rowCount; r++) {
      const row = mapSheet.getRow(r);
      const prefix = cellStr(row.getCell(1).value).toUpperCase();
      const owner = cellStr(row.getCell(2).value).toUpperCase();
      if (!prefix || !owner) continue;
      const dId = await ensureDept(owner);
      prefixToDeptId.set(prefix, dId);
      await db
        .insert(coursePrefixMappings)
        .values({ campusId: campus.id, prefix, departmentId: dId })
        .onConflictDoNothing();
    }
  }

  function resolveDeptForCourse(code: string): number | null {
    const upper = code.toUpperCase();
    if (prefixToDeptId.has(upper)) return prefixToDeptId.get(upper)!;
    const p4 = upper.slice(0, 4);
    if (prefixToDeptId.has(p4)) return prefixToDeptId.get(p4)!;
    return deptIdByCode.get('JIP') ?? null;
  }

  // 4c. Create Academic Session Sesi Jan - Mei 2027
  const [session] = await db
    .insert(academicSessions)
    .values({
      campusId: campus.id,
      name: 'Sesi Jan - Mei 2027 (IPGKK)',
      startDate: '2027-01-11',
      totalWeeks: 18,
      isCurrent: true,
    })
    .returning();

  // Helper to ensure course in catalog
  const courseIdByCode = new Map<string, { id: number; weeklyHours: number; fzWeeklyHours: number; dtWeeklyHours: number; jamLuarJw: number; requiredRoomType: RoomType; isPrka: boolean }>();

  async function ensureCourse(params: {
    code: string;
    title: string;
    component: string;
    credits: number;
    fz: number;
    dt: number;
    ep: number;
    weeklyOverride: number | null;
    emkUrl: string;
  }) {
    const cleanCode = params.code.trim().toUpperCase();
    if (courseIdByCode.has(cleanCode)) return courseIdByCode.get(cleanCode)!;

    const isPrka = cleanCode.startsWith('PRKA');
    const hrs = computeCourseWeeklyHours({
      fzHours: params.fz,
      dtHours: params.dt,
      epHours: params.ep,
      semesterWeeks: 14,
      weeklyHoursOverride: params.weeklyOverride && params.weeklyOverride > 0 ? params.weeklyOverride : null,
    });
    const reqRoom = inferRoomType(cleanCode, params.component);

    const [c] = await db
      .insert(courses)
      .values({
        campusId: campus.id,
        code: cleanCode,
        title: params.title || cleanCode,
        component: params.component || 'TERAS',
        departmentId: resolveDeptForCourse(cleanCode),
        credits: params.credits || 3,
        ktalHours: params.fz + params.dt,
        fzHours: params.fz,
        dtHours: params.dt,
        epHours: params.ep,
        semesterWeeks: 14,
        weeklyHoursOverride: hrs.weeklyHours,
        requiredRoomType: reqRoom,
        defaultSplitPattern: computeSplitPattern(hrs.weeklyHours, DEFAULT_SPLIT_RULES),
        emkUrl: params.emkUrl || `https://mypdpp.moe.gov.my/myIPG/MK/PAPAR_KURSUS.CFM?KODMP=${cleanCode}`,
        requiresCertificationTag: cleanCode === 'PKUK7043' ? 'PENATARAN_PKUK7043' : null,
        requiresDomainPairingTag: cleanCode === 'PAKK1122' ? 'PAKK' : null,
        isPrka,
      })
      .returning();

    const meta = {
      id: c.id,
      weeklyHours: Math.max(1, hrs.weeklyHours),
      fzWeeklyHours: Math.max(1, hrs.fzWeeklyHours),
      dtWeeklyHours: hrs.dtWeeklyHours,
      jamLuarJw: hrs.jamLuarJw,
      requiredRoomType: reqRoom,
      isPrka,
    };
    courseIdByCode.set(cleanCode, meta);
    return meta;
  }

  function parseLecturerTokens(raw: string): { codes: string[]; isGabunganMark: boolean; shareMode: 'FULL' | 'SPLIT' } {
    if (!raw) return { codes: [], isGabunganMark: false, shareMode: 'FULL' };
    const isGabunganMark = raw.includes("'");
    const isSlash = raw.includes('/');
    const tokens = raw
      .replace(/'/g, '')
      .split(/[,/\s]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => t.length >= 2 && lectIdByCode.has(t));
    return {
      codes: Array.from(new Set(tokens)),
      isGabunganMark,
      shareMode: isSlash && tokens.length > 1 ? 'SPLIT' : 'FULL',
    };
  }

  // 4d. Parse all 7 active Jan-Mei 2027 Cohort Sheets
  const cohortConfigs = [
    { sheet: 'PISMP 22-27 Thn 4 Sem 2', code: 'T4S2', programme: 'PISMP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: true, isCos: false },
    { sheet: 'PISMP 23-28 Thn 3 Sem 2', code: 'T3S2', programme: 'PISMP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: false, isCos: false },
    { sheet: 'PISMP 24-29 Thn 2 Sem 2', code: 'T2S2', programme: 'PISMP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: false, isCos: false },
    { sheet: 'PISMP 25-30 Thn 1 Sem 2', code: 'T1S2', programme: 'PISMP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: false, isCos: false },
    { sheet: 'PPISMP 26-31 Sem 2', code: 'PPISMP', programme: 'PPISMP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: false, isCos: false },
    { sheet: 'PDPP', code: 'PDPP', programme: 'PDPP', startWeek: 1, endWeek: 14, awayWeeks: [], isOffCampus: false, isCos: false },
    { sheet: 'PDPP COS 26-27 Thn 1 Sem 1', code: 'PDPP_COS', programme: 'PDPP_COS', startWeek: 1, endWeek: 12, awayWeeks: [13, 14], isOffCampus: false, isCos: true },
  ];

  let totalGroups = 0;
  let totalUnits = 0;
  let totalSyncPools = 0;

  for (const cfg of cohortConfigs) {
    const ws = wb.getWorksheet(cfg.sheet);
    if (!ws) continue;

    const [cohort] = await db
      .insert(cohorts)
      .values({
        sessionId: session.id,
        code: cfg.code,
        name: cfg.sheet,
        programme: cfg.programme,
        startWeek: cfg.startWeek,
        endWeek: cfg.endWeek,
        awayWeeks: cfg.awayWeeks,
      })
      .returning();

    const weekMask = buildWeekBitmask(cfg.startWeek, cfg.endWeek, cfg.awayWeeks);

    // Parse blocks per class header + bottom elective pool
    type ParsedRow = {
      courseCode: string;
      title: string;
      component: string;
      credits: number;
      fz: number;
      dt: number;
      ep: number;
      weeklyHrs: number;
      rawLect: string;
      emkUrl: string;
    };

    const classBlocks: Array<{ header: string; headcount: number; rows: ParsedRow[] }> = [];
    const electivePoolRows: ParsedRow[] = [];
    let currentClass: { header: string; headcount: number; rows: ParsedRow[] } | null = null;
    let inElectivePool = false;
    let lastComponent = 'TERAS';

    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const a = cellStr(row.getCell(1).value);
      const b = cellStr(row.getCell(2).value);
      const c = cellStr(row.getCell(3).value);
      const d = cellStr(row.getCell(4).value);

      if (/^ELEKTIF\s+(TERAS|TERBUKA)/i.test(a)) {
        inElectivePool = true;
        currentClass = null;
        continue;
      }

      // Detect class header e.g. "01 BAHASA MELAYU K1 SK (23 ORANG)" or "1. BAHASA MELAYU (SK)"
      if (
        !inElectivePool &&
        /^\d{1,2}[.\s]+[A-Za-z]/.test(a) &&
        !a.toUpperCase().startsWith('JUMLAH') &&
        (b === '' || b === a) &&
        (d === '' || d === a || !/^[A-Z]{3,4}\d{4}[A-Za-z]?$/.test(d))
      ) {
        currentClass = { header: a, headcount: parseHeadcount(a), rows: [] };
        classBlocks.push(currentClass);
        lastComponent = 'TERAS';
        continue;
      }

      if (a.toUpperCase() === 'BIL' || a.toUpperCase().startsWith('JUMLAH') || c.toUpperCase().startsWith('JUMLAH')) {
        continue;
      }

      if (b && b !== a) lastComponent = b;

      // Course row has valid course code in col D (4)
      if (/^[A-Z]{3,4}\d{4}[A-Za-z]?$/.test(d)) {
        const credits = cellNum(row.getCell(5).value);
        let fz = 0;
        let dt = 0;
        let ep = 0;
        let weeklyHrs = 0;
        let rawLect = '';
        let emkUrl = '';

        if (cfg.isCos) {
          fz = cellNum(row.getCell(6).value);
          dt = cellNum(row.getCell(7).value);
          ep = cellNum(row.getCell(8).value);
          weeklyHrs = cellNum(row.getCell(9).value);
          rawLect = cellStr(row.getCell(11).value);
          emkUrl = cellStr(row.getCell(12).value);
        } else {
          fz = cellNum(row.getCell(6).value);
          ep = cellNum(row.getCell(7).value);
          weeklyHrs = cellNum(row.getCell(8).value);
          rawLect = cellStr(row.getCell(10).value);
          emkUrl = cellStr(row.getCell(11).value);
        }

        const pr: ParsedRow = {
          courseCode: d.toUpperCase(),
          title: c,
          component: lastComponent,
          credits,
          fz,
          dt,
          ep,
          weeklyHrs,
          rawLect,
          emkUrl,
        };

        if (inElectivePool) electivePoolRows.push(pr);
        else if (currentClass) currentClass.rows.push(pr);
      }
    }

    // Insert student groups for this cohort
    const createdGroups: Array<{ id: number; code: string; name: string; studentCount: number; rows: ParsedRow[] }> = [];
    for (let i = 0; i < classBlocks.length; i++) {
      const cb = classBlocks[i];
      const gCode = `${cfg.code}-K${String(i + 1).padStart(2, '0')}`;
      const [sg] = await db
        .insert(studentGroups)
        .values({
          cohortId: cohort.id,
          code: gCode,
          name: cb.header,
          studentCount: cb.headcount,
          isOffCampus: cfg.isOffCampus,
        })
        .returning();
      createdGroups.push({ ...sg, rows: cb.rows });
      totalGroups++;
    }

    const allCohortGroupIds = createdGroups.map((g) => g.id);

    // Handle PRKA-only cohort (T4S2)
    if (cfg.isOffCampus) {
      for (const grp of createdGroups) {
        for (const pr of grp.rows) {
          await ensureCourse({
            code: pr.courseCode,
            title: pr.title,
            component: pr.component,
            credits: pr.credits,
            fz: pr.fz,
            dt: pr.dt,
            ep: pr.ep,
            weeklyOverride: pr.weeklyHrs,
            emkUrl: pr.emkUrl,
          });
          const parsedLect = parseLecturerTokens(pr.rawLect);
          const perLect = Math.max(1, Math.round(grp.studentCount / Math.max(1, parsedLect.codes.length)));
          for (const lc of parsedLect.codes) {
            await db.insert(prkaSupervisions).values({
              sessionId: session.id,
              lecturerId: lectIdByCode.get(lc)!,
              courseCode: pr.courseCode,
              prkaType: pr.courseCode.includes('3272') ? 'INTERNSHIP' : 'PRAKTIKUM',
              studentGroupId: grp.id,
              studentCount: perLect,
            });
          }
        }
      }
      continue;
    }

    // Track cohort-level Sync Pools (Unit Beruniform 5-way, PAI/PM split, Elective Pool)
    let ubPoolId: number | null = null;
    let religionPoolId: number | null = null;
    const ubCoursesHandled = new Set<string>();
    const religionCoursesHandled = new Set<string>();
    // Track Gabungan units keyed by `${courseCode}::${sortedLectCodes}` when apostrophe is used
    const activeUnitByCourseLect = new Map<string, { unitId: number; groupIds: number[]; headcount: number }>();

    for (const grp of createdGroups) {
      for (const pr of grp.rows) {
        const cMeta = await ensureCourse({
          code: pr.courseCode,
          title: pr.title,
          component: pr.component,
          credits: pr.credits,
          fz: pr.fz,
          dt: pr.dt,
          ep: pr.ep,
          weeklyOverride: pr.weeklyHrs,
          emkUrl: pr.emkUrl,
        });

        const parsedLect = parseLecturerTokens(pr.rawLect);

        // PRKA inside PDPP COS (e.g. PRKA7011 PBS) -> record supervision + optional 1h briefing
        if (cMeta.isPrka) {
          for (const lc of parsedLect.codes) {
            await db.insert(prkaSupervisions).values({
              sessionId: session.id,
              lecturerId: lectIdByCode.get(lc)!,
              courseCode: pr.courseCode,
              prkaType: 'PBS',
              studentGroupId: grp.id,
              studentCount: Math.max(1, Math.round(grp.studentCount / Math.max(1, parsedLect.codes.length))),
            });
          }
          continue;
        }

        // Case A: Unit Beruniform 5-Way Cohort Split (MPU3431A..3471A / MPU6431..6471)
        if (/^MPU(34[3-7]1A?|64[3-7]1)$/i.test(pr.courseCode)) {
          if (!ubPoolId) {
            const [pool] = await db
              .insert(syncPools)
              .values({
                sessionId: session.id,
                cohortId: cohort.id,
                name: `${cfg.code} — Kokurikulum Unit Beruniform (5-Way)`,
                poolType: 'UNIT_BERUNIFORM',
                preferredDay: 3, // Wednesday afternoon
                preferredStartMin: 840, // 14:00
              })
              .returning();
            ubPoolId = pool.id;
            totalSyncPools++;
          }
          if (!ubCoursesHandled.has(pr.courseCode)) {
            ubCoursesHandled.add(pr.courseCode);
            const [tu] = await db
              .insert(teachingUnits)
              .values({
                sessionId: session.id,
                courseId: cMeta.id,
                syncPoolId: ubPoolId,
                label: `${pr.courseCode} — ${pr.title.slice(0, 42)} (${cfg.code} Gabungan UB)`,
                isGabungan: true,
                headcountOverride: 45,
                weeklyHours: 2,
                fzWeeklyHours: 2,
                dtWeeklyHours: 0,
                jamLuarJw: cMeta.jamLuarJw,
                splitPattern: [2],
                requiredRoomType: 'PADANG_GIM',
                activeWeekMask: weekMask,
              })
              .returning();
            totalUnits++;
            for (const gid of allCohortGroupIds) {
              await db.insert(teachingUnitGroups).values({ teachingUnitId: tu.id, studentGroupId: gid }).onConflictDoNothing();
            }
            for (const lc of parsedLect.codes) {
              await db
                .insert(teachingAssignments)
                .values({
                  teachingUnitId: tu.id,
                  lecturerId: lectIdByCode.get(lc)!,
                  shareMode: 'FULL',
                  shareRatio: 1.0,
                })
                .onConflictDoNothing();
            }
          }
          continue;
        }

        // Case B: PAI vs PM Religion Split (MPU3312 / MPU3322)
        if (pr.courseCode === 'MPU3312' || pr.courseCode === 'MPU3322') {
          if (!religionPoolId) {
            const [pool] = await db
              .insert(syncPools)
              .values({
                sessionId: session.id,
                cohortId: cohort.id,
                name: `${cfg.code} — Pendidikan Islam / Moral (Split)`,
                poolType: 'RELIGION_SPLIT',
              })
              .returning();
            religionPoolId = pool.id;
            totalSyncPools++;
          }
          if (!religionCoursesHandled.has(pr.courseCode)) {
            religionCoursesHandled.add(pr.courseCode);
            const isPai = pr.courseCode === 'MPU3312';
            const [tu] = await db
              .insert(teachingUnits)
              .values({
                sessionId: session.id,
                courseId: cMeta.id,
                syncPoolId: religionPoolId,
                label: `${pr.courseCode} — ${isPai ? 'Pendidikan Islam (79 pel.)' : 'Pendidikan Moral (56 pel.)'}`,
                isGabungan: true,
                headcountOverride: isPai ? 79 : 56,
                weeklyHours: cMeta.weeklyHours,
                fzWeeklyHours: cMeta.fzWeeklyHours,
                dtWeeklyHours: cMeta.dtWeeklyHours,
                jamLuarJw: cMeta.jamLuarJw,
                splitPattern: computeSplitPattern(cMeta.weeklyHours, DEFAULT_SPLIT_RULES),
                requiredRoomType: isPai ? 'SURAU' : 'DEWAN',
                activeWeekMask: weekMask,
              })
              .returning();
            totalUnits++;
            for (const gid of allCohortGroupIds) {
              await db.insert(teachingUnitGroups).values({ teachingUnitId: tu.id, studentGroupId: gid }).onConflictDoNothing();
            }
            for (const lc of parsedLect.codes) {
              await db
                .insert(teachingAssignments)
                .values({
                  teachingUnitId: tu.id,
                  lecturerId: lectIdByCode.get(lc)!,
                  shareMode: 'FULL',
                  shareRatio: 1.0,
                })
                .onConflictDoNothing();
            }
          }
          continue;
        }

        // Case C: Apostrophe Gabungan (attach this class to existing teaching_unit for same course+lecturer)
        const lectKey = `${pr.courseCode}::${parsedLect.codes.sort().join(',')}`;
        const existingGroupEntry = activeUnitByCourseLect.get(lectKey);
        const autoPairOversubscribed =
          pr.courseCode === 'RBTS1124' &&
          parsedLect.codes.includes('PAM') &&
          existingGroupEntry != null &&
          existingGroupEntry.groupIds.length < 3;

        if ((parsedLect.isGabunganMark || autoPairOversubscribed) && existingGroupEntry) {
          existingGroupEntry.groupIds.push(grp.id);
          existingGroupEntry.headcount += grp.studentCount;
          await db
            .insert(teachingUnitGroups)
            .values({ teachingUnitId: existingGroupEntry.unitId, studentGroupId: grp.id })
            .onConflictDoNothing();
          // Upgrade room to DEWAN if combined headcount > 40 (large lecture hall for Gabungan)
          const needsDewan = existingGroupEntry.headcount > 40;
          await db
            .update(teachingUnits)
            .set({
              isGabungan: true,
              headcountOverride: existingGroupEntry.headcount,
              requiredRoomType: needsDewan ? 'DEWAN' : cMeta.requiredRoomType,
              label: `${pr.courseCode} — ${cfg.code} Gabungan (${existingGroupEntry.groupIds.length} kelas, ${existingGroupEntry.headcount} pel.)`,
            })
            .where(eq(teachingUnits.id, existingGroupEntry.unitId));
          continue;
        }

        // Case D: Normal class teaching unit
        const effectiveHrs = Math.max(1, cMeta.weeklyHours);
        const [tu] = await db
          .insert(teachingUnits)
          .values({
            sessionId: session.id,
            courseId: cMeta.id,
            syncPoolId: null,
            label: `${pr.courseCode} — ${grp.code}`,
            isGabungan: false,
            headcountOverride: null,
            weeklyHours: effectiveHrs,
            fzWeeklyHours: cMeta.fzWeeklyHours,
            dtWeeklyHours: cMeta.dtWeeklyHours,
            jamLuarJw: cMeta.jamLuarJw,
            splitPattern: computeSplitPattern(effectiveHrs, DEFAULT_SPLIT_RULES),
            requiredRoomType: cMeta.requiredRoomType,
            activeWeekMask: weekMask,
          })
          .returning();
        totalUnits++;

        await db.insert(teachingUnitGroups).values({ teachingUnitId: tu.id, studentGroupId: grp.id }).onConflictDoNothing();

        const ratio = parsedLect.shareMode === 'SPLIT' && parsedLect.codes.length > 0 ? 1 / parsedLect.codes.length : 1.0;
        for (const lc of parsedLect.codes) {
          await db
            .insert(teachingAssignments)
            .values({
              teachingUnitId: tu.id,
              lecturerId: lectIdByCode.get(lc)!,
              shareMode: parsedLect.shareMode,
              shareRatio: ratio,
            })
            .onConflictDoNothing();
        }

        if (parsedLect.codes.length > 0) {
          activeUnitByCourseLect.set(lectKey, { unitId: tu.id, groupIds: [grp.id], headcount: grp.studentCount });
        }
      }
    }

    // Case E: Elective Pool at bottom of sheet (ELEKTIF TERAS / ELEKTIF TERBUKA)
    if (electivePoolRows.length > 0 && allCohortGroupIds.length > 0) {
      const poolType = cfg.code === 'T3S2' ? 'ELEKTIF_TERBUKA' : 'ELEKTIF_TERAS';
      const [ePool] = await db
        .insert(syncPools)
        .values({
          sessionId: session.id,
          cohortId: cohort.id,
          name: `${cfg.code} — ${poolType === 'ELEKTIF_TERBUKA' ? 'Elektif Terbuka' : 'Elektif Teras'} Pool`,
          poolType,
        })
        .returning();
      totalSyncPools++;

      // Avoid assigning the same lecturer twice inside the same sync pool by splitting into Pool A / Pool B if needed
      const usedLectInPool = new Set<string>();
      let overflowPoolId: number | null = null;

      for (const pr of electivePoolRows) {
        const cMeta = await ensureCourse({
          code: pr.courseCode,
          title: pr.title,
          component: poolType.replace('_', ' '),
          credits: pr.credits || 3,
          fz: pr.fz || 38,
          dt: pr.dt || 0,
          ep: pr.ep || 4,
          weeklyOverride: pr.weeklyHrs > 0 ? pr.weeklyHrs : 3,
          emkUrl: pr.emkUrl,
        });
        const parsedLect = parseLecturerTokens(pr.rawLect);
        const clashesPrimary = parsedLect.codes.some((c) => usedLectInPool.has(c));

        let targetPoolId = ePool.id;
        if (clashesPrimary) {
          if (!overflowPoolId) {
            const [pool2] = await db
              .insert(syncPools)
              .values({
                sessionId: session.id,
                cohortId: cohort.id,
                name: `${cfg.code} — ${poolType === 'ELEKTIF_TERBUKA' ? 'Elektif Terbuka' : 'Elektif Teras'} Pool B`,
                poolType,
              })
              .returning();
            overflowPoolId = pool2.id;
            totalSyncPools++;
          }
          targetPoolId = overflowPoolId;
        } else {
          parsedLect.codes.forEach((c) => usedLectInPool.add(c));
        }

        const effectiveHrs = Math.max(1, cMeta.weeklyHours);
        const [tu] = await db
          .insert(teachingUnits)
          .values({
            sessionId: session.id,
            courseId: cMeta.id,
            syncPoolId: targetPoolId,
            label: `${pr.courseCode} — ${pr.title.slice(0, 36)} (${cfg.code} Elektif)`,
            isGabungan: true,
            headcountOverride: 25,
            weeklyHours: effectiveHrs,
            fzWeeklyHours: effectiveHrs,
            dtWeeklyHours: 0,
            jamLuarJw: cMeta.jamLuarJw,
            splitPattern: computeSplitPattern(effectiveHrs, DEFAULT_SPLIT_RULES),
            requiredRoomType: cMeta.requiredRoomType,
            activeWeekMask: weekMask,
          })
          .returning();
        totalUnits++;

        for (const gid of allCohortGroupIds) {
          await db.insert(teachingUnitGroups).values({ teachingUnitId: tu.id, studentGroupId: gid }).onConflictDoNothing();
        }
        const ratio = parsedLect.shareMode === 'SPLIT' && parsedLect.codes.length > 0 ? 1 / parsedLect.codes.length : 1.0;
        for (const lc of parsedLect.codes) {
          await db
            .insert(teachingAssignments)
            .values({
              teachingUnitId: tu.id,
              lecturerId: lectIdByCode.get(lc)!,
              shareMode: parsedLect.shareMode,
              shareRatio: ratio,
            })
            .onConflictDoNothing();
        }
      }
    }
  }

  console.log(
    `🎉 Seed Complete! Courses: ${courseIdByCode.size} | Student Groups: ${totalGroups} | Teaching Units: ${totalUnits} | Sync Pools: ${totalSyncPools}`,
  );
  process.exit(0);
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});

/**
 * EduPlan AI — Type Definitions
 * ============================================================
 * สอดคล้องกับ Data Schema ของ public/data/curriculum.json v2.1.0
 * ============================================================
 */

export interface GradeLevel {
  id: string;
  code: string;
  name: string;
  level: string;
  ageRange?: string;
  // Backward compatibility alias
  label?: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  type: string; // 'core' | 'additional'
  description?: string;
  revisionYear?: string;
  targetGrades?: string[];
  // Backward compatibility alias
  label?: string;
}

export interface Indicator {
  id: string;
  code: string;
  text: string;
}

export interface Standard {
  id: string;
  subjectId: string;
  strand: string;
  code: string;
  title: string;
  gradeLevels: Record<string, Indicator[]>;
  // Backward compatibility alias
  label?: string;
}

export interface EarlyChildhoodIndicator {
  age: string;
  text: string;
}

export interface EarlyChildhoodStandard {
  code: string;
  title: string;
  indicators: EarlyChildhoodIndicator[];
}

export interface EarlyChildhoodDomainRaw {
  id: string;
  name: string;
  description: string;
  standards: EarlyChildhoodStandard[];
}

export interface EarlyChildhoodExperience {
  domain: string;
  title: string;
  details: string;
}

export interface EarlyChildhoodLearningStrand {
  id: string;
  name: string;
  description: string;
}

export interface EarlyChildhoodData {
  framework: string;
  domains: EarlyChildhoodDomainRaw[];
  learningStrands?: EarlyChildhoodLearningStrand[];
  experiences?: EarlyChildhoodExperience[];
}

export interface CurriculumMeta {
  version: string;
  curriculumStandard: string;
  authority: string;
  lastUpdated: string;
  totalSubjects: number;
  totalStandards: number;
  totalIndicators: number;
  encoding: string;
}

export interface CurriculumData {
  meta: CurriculumMeta;
  gradeLevels: GradeLevel[];
  subjects: Subject[];
  earlyChildhood: EarlyChildhoodData;
  standards: Standard[];
}

// UI helper domain structure for Early Childhood Checkbox Selector
export interface EarlyChildhoodDomainUI {
  id: string;
  name: string;
  label: string; // compatibility with UI
  description: string;
  experiences: string[];
  standards: EarlyChildhoodStandard[];
}

/** แถวในตารางวัดและประเมินผล (ข้อ 9) */
export interface EvaluationRow {
  dimension: string; // 'ด้านความรู้ (K)' | 'ด้านทักษะและกระบวนการ (P)' | 'ด้านคุณลักษณะอันพึงประสงค์ (A)'
  objective: string;
  method: string;
  tool: string;
  criteria: string;
}

/** โครงสร้างข้อมูลแผนการจัดการเรียนรู้มาตรฐาน 11 หัวข้อ */
export interface LessonPlanData {
  // ส่วนหัวแผน
  course_code?: string; // รหัสวิชา (เช่น ว22101)
  course_name?: string; // รายวิชา (เช่น ว22101 วิทยาการคำนวณ หรือ วิทยาการคำนวณ)
  subject_group?: string; // กลุ่มสาระการเรียนรู้ (รองรับหัวแผนมาตรฐานใหม่)
  subject: string; // กลุ่มสาระการเรียนรู้ (เช่น วิทยาศาสตร์และเทคโนโลยี)
  grade: string;
  unit?: string; // หน่วยการเรียนรู้ (เช่น หน่วยการเรียนรู้ที่ 1 การแก้ปัญหา)
  unit_hours?: string; // จำนวนชั่วโมงต่อหน่วยการเรียนรู้ (เช่น "6" หรือ "......")
  plan_name?: string; // แผนการจัดการเรียนรู้ (เช่น แผนการจัดการเรียนรู้ที่ 1 เรื่อง...)
  topic: string;
  hours_text: string;
  semester?: string; // ภาคเรียนที่ (เช่น 1 หรือ 2)
  year: string;
  date: string;
  month: string;
  buddhist_year: string;
  school: string;

  // 11 หัวข้อมาตรฐาน
  standards: string;
  indicators: string;
  concept: string;
  k_objective: string;
  p_objective: string;
  a_objective: string;
  learning_content: string;
  competencies: string;
  teaching_model: string;
  activities: string;
  media_resources: string;
  evaluation_rows: EvaluationRow[];
  suggestions: string;
  assignments: string;

  // ข้อมูลท้ายแผน (ข้อ 11)
  teacher_name?: string;
  teacher_position?: string;
}

/** โครงสร้างข้อมูลเกณฑ์การประเมินรูบริกสกอร์รุ่นเดิม (Legacy — คงไว้เพื่อรองรับไฟล์เก่าใน Vault) */
export interface RubricCriterion {
  aspect: string; // เช่น "1. ด้านความรู้ (Knowledge: K)"
  target: string; // เช่น "สรุปจุดประสงค์ K จากแผน..."
  descriptors: Record<string, string>; // เช่น { "level_3": "...", "level_2": "...", "level_1": "..." }
}

export interface RubricData {
  title: string;
  levelCount: number; // 3 | 4 | 5
  scaleLabels: string[]; // เช่น ["ดีมาก (4)", "ดี (3)", "พอใช้ (2)", "ปรับปรุง (1)"]
  criteria: RubricCriterion[];
}

/** โครงสร้างข้อมูลเกณฑ์การประเมินรูบริกแบบหลายเครื่องมือ (Multi-Instrument Rubric Generator) */
export type RubricDomain = 'K' | 'P' | 'A';
export type RubricLevelCount = 3 | 4 | 5;

export interface RubricCriterionRow {
  aspect: string;        // ประเด็นการประเมิน เช่น "ความรับผิดชอบ", "ซื่อสัตย์", "มีวินัย"
  descriptors: string[]; // คำอธิบายระดับคุณภาพ เรียงจากคะแนนสูงสุด -> ต่ำสุด จำนวนเท่ากับ levelCount
}

export interface RubricInstrumentTable {
  id: string;                     // รหัสอ้างอิงเฉพาะตาราง เช่น "rubric-k-p-1", "rubric-a-1"
  domains: RubricDomain[];        // อาเรย์ของด้านที่เครื่องมือนี้วัด เช่น ['K', 'P'] หรือ ['A']
  domain?: RubricDomain;          // คงไว้แบบ Optional เพื่อ Backward Compatibility กับข้อมูลเก่าที่บันทึกไว้ในคลัง/Storage
  domainLabel: string;            // เช่น "ด้านความรู้ (K) และด้านทักษะและกระบวนการ (P)"
  instrumentName: string;         // ชื่อเครื่องมือจริง เช่น "แบบประเมินแบบทดสอบท้ายบท" (ห้ามเติมวงเล็บด้านเพื่อแยกตาราง)
  criteria: RubricCriterionRow[]; // ประเด็นการประเมินย่อยแบบแยกประเด็นเดี่ยว
}

const RUBRIC_DOMAIN_ORDER: Record<RubricDomain, number> = { K: 0, P: 1, A: 2 };
const RUBRIC_DOMAIN_TEXT: Record<RubricDomain, string> = {
  K: 'ด้านความรู้ (K)',
  P: 'ด้านทักษะและกระบวนการ (P)',
  A: 'ด้านคุณลักษณะอันพึงประสงค์ (A)',
};

/**
 * Helper กลางคืนค่าอาเรย์ของด้าน (K, P, A) ที่ตารางนี้วัด รองรับทั้งรูปแบบใหม่ (domains[]) และรูปแบบเก่า (domain เดี่ยว)
 */
export function getRubricDomains(table: Partial<RubricInstrumentTable> | null | undefined): RubricDomain[] {
  if (!table) return [];
  const rawList: unknown[] =
    Array.isArray(table.domains) && table.domains.length > 0
      ? table.domains
      : table.domain
        ? [table.domain]
        : [];
  const unique = new Set<RubricDomain>();
  for (const item of rawList) {
    const up = String(item || '').trim().toUpperCase();
    if (up === 'K' || up === 'P' || up === 'A') {
      unique.add(up);
    }
  }
  return Array.from(unique).sort((a, b) => RUBRIC_DOMAIN_ORDER[a] - RUBRIC_DOMAIN_ORDER[b]);
}

/**
 * สร้างข้อความสรุปด้านภาษาไทยจากอาเรย์ domains เช่น ['K', 'P'] -> "ด้านความรู้ (K) และด้านทักษะและกระบวนการ (P)"
 */
export function formatRubricDomainsLabel(domains: RubricDomain[]): string {
  const ordered = Array.from(new Set(domains)).sort(
    (a, b) => RUBRIC_DOMAIN_ORDER[a] - RUBRIC_DOMAIN_ORDER[b]
  );
  const labels = ordered.map(d => RUBRIC_DOMAIN_TEXT[d]);
  if (labels.length === 0) return 'ด้านการเรียนรู้';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} และ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} และ${labels[labels.length - 1]}`;
}

export interface RubricScoringGuideItem {
  score: number; // เช่น 3, 2, 1
  label: string; // เช่น "ดี", "พอใช้", "ปรับปรุง"
}

export interface MultiRubricData {
  lessonTopic: string;
  gradeLevel?: string;
  detectionSource: 'section_9' | 'full_plan_fallback';
  levelCount: RubricLevelCount;
  scaleLabels: string[]; // เช่น ["ดี (3)", "พอใช้ (2)", "ปรับปรุง (1)"]
  scoringGuide: RubricScoringGuideItem[];
  rubrics: RubricInstrumentTable[]; // แตก 1 ตารางต่อ 1 เครื่องมือการวัด ครอบคลุมครบ K, P, A
}

/** Union รองรับทั้ง MultiRubricData ใหม่และ RubricData รุ่นเดิมในคลังเอกสาร */
export type AnyRubricPayload = MultiRubricData | RubricData;

/** ผลลัพธ์การสกัดเนื้อหาแผนการสอนจาก .docx แบบ 2 ชั้นสำหรับระบบ Rubric */
export interface RubricExtractionResult {
  detectionMode: 'section_9' | 'full_plan_fallback';
  lessonTopic: string;
  gradeLevel: string;
  rawTextLength: number;
  section9Markdown: string;
  contextSummary: string;
  fullPlanCompact: string;
}

export function isMultiRubricData(payload: unknown): payload is MultiRubricData {
  return Boolean(
    payload &&
    typeof payload === 'object' &&
    Array.isArray((payload as MultiRubricData).rubrics)
  );
}

/** โครงสร้างข้อมูลโมเดล BYOK ที่ดึงมาจาก Google API */
export interface ByokModelItem {
  id: string; // เช่น 'gemini-2.5-flash'
  displayName: string;
  status: 'available' | 'limited' | 'error';
}

/** โครงสร้าง Tier Models ของระบบสากล (Cloudflare KV) */
export interface SystemTierModels {
  kpa: string[];
  fast: string[];
  precision: string[];
}

/** ข้อมูลสรุปย่อของแต่ละหน่วยการเรียนรู้ */
export interface UnitBriefInput {
  unitNumber: number;
  title: string;
  description: string;
  hours?: number;
}

/** โครงสร้าง Input ของโครงการจัดการเรียนรู้ (Long-Term Plan Wizard) */
export interface LongTermPlanInput {
  gradeId: string;
  gradeName: string;              // อ.1 ถึง ม.6
  subjectGroupId: string;
  subjectGroupName: string;       // 8 กลุ่มสาระการเรียนรู้ หรือ อื่นๆ
  courseCode: string;             // รหัสวิชา เช่น ว22101
  courseName: string;             // ชื่อรายวิชา เช่น วิทยาการคำนวณ
  totalHours: number;             // จำนวนชั่วโมงรวมตลอดภาคเรียน เช่น 40
  totalCredits: number;           // จำนวนหน่วยกิตรวม (คำนวณอัตโนมัติ = totalHours / 40 หรือกรอกเอง)
  totalUnits: number;             // จำนวนหน่วยการเรียนรู้
  usePerUnitDetail: boolean;      // เปิด/ปิดโหมดอธิบายแยกหน่วยการเรียนรู้
  unitBriefs: UnitBriefInput[];   // รายละเอียดแยกแต่ละหน่วย (ถ้าเปิดใช้)
  courseOverviewPrompt: string;   // คำอธิบายโครงการจัดการเรียนรู้โดยรวม (เช่น พ.ร.บ.คอมพิวเตอร์, ลิขสิทธิ์, Canva, CapCut)
  selectedIndicators: string[];   // มาตรฐานและตัวชี้วัดที่เลือก (เลือกได้มากกว่า 1 มาตรฐาน)
  kObjective?: string;            // (Deprecated v6.1 — คงไว้แบบ Optional เพื่อ Backward Compatibility)
  pObjective?: string;            // (Deprecated v6.1 — คงไว้แบบ Optional เพื่อ Backward Compatibility)
  aObjective?: string;            // (Deprecated v6.1 — คงไว้แบบ Optional เพื่อ Backward Compatibility)
  teachingMethods: string[];      // วิธีจัดการเรียนรู้ (Multi-select: Active Learning, PBL, SCSS, GPAS 5 Steps, 5E ฯลฯ)
  scoringMethods: string[];       // วิธีจัดเก็บคะแนน (Multi-select หรือ [] หากให้ AI จัดการอัตโนมัติ)
  courseDirections: string[];     // ทิศทางของโครงการ (Multi-select: เน้นปฏิบัติจริง, ทำงานเป็นกลุ่ม, ถาม-โต้ตอบ, ฝึกคิดวิเคราะห์ ฯลฯ)
  customConstraints: string;      // ข้อกำหนดเพิ่มเติม (สื่อ/แหล่งเรียนรู้ หรือทิศทางเฉพาะ - เว้นว่างได้)
  teacherName: string;            // ชื่อผู้สอน
  semester: string;               // ภาคเรียนที่
  academicYear: string;           // ปีการศึกษา
}

export interface LongTermUnitRow {
  unitNumber: number | string;    // 1, 2, ..., n
  unitTitle: string;              // ชื่อหน่วยการเรียนรู้
  coreConcept: string;            // สาระสำคัญ / สาระการเรียนรู้
  indicators: string;             // มาตรฐาน / ตัวชี้วัด
  hours: number;                  // เวลา (ชม.)
  score: number;                  // คะแนน
}

export interface WeeklyPlanRow {
  planGroupTitle?: string;        // เช่น "แผนการจัดการเรียนรู้ที่ 1" (สำหรับแถวคั่น colspan=8)
  weekNumber: number | string;    // สัปดาห์ที่
  indicators: string;             // ตัวชี้วัด
  unitAndTopic: string;           // หน่วยการเรียนรู้/เรื่อง
  objectives: string;             // จุดประสงค์การเรียนรู้ K-P-A
  coreContent: string;            // หัวข้อ/สาระสำคัญ
  teachingMethod: string;         // วิธีจัดการเรียนรู้
  mediaResources: string;         // สื่อ/แหล่งเรียนรู้
  assessment: string;             // การวัดและการประเมินผล
}

export interface ScoringMethodRow {
  order: number;
  methodDescription: string;      // วิธีจัดเก็บคะแนน
  score: number;                  // คะแนน
}

export interface LongTermPlanData {
  subjectGroupName: string;
  courseName: string;
  courseCode: string;
  gradeName: string;
  totalHours: number;
  totalCredits: number | string;
  semester: string;
  academicYear: string;
  teacherName: string;

  // ส่วนที่ 1: คำอธิบายรายวิชา
  courseDescriptionPara1: string; // อธิบายโครงการจัดการเรียนรู้โดยย่อ (เนื้อหาที่ศึกษา)
  courseDescriptionPara2: string; // อธิบายการจัดกิจกรรมการเรียนรู้ ทักษะ และคุณลักษณะที่มุ่งหวัง
  indicatorsList: string[];       // รายการตัวชี้วัดที่ใช้
  totalIndicatorsCount: number;   // จำนวนตัวชี้วัดรวม
  kObjective?: string;            // (Deprecated v6.1 — คงไว้แบบ Optional เพื่อรองรับไฟล์เก่าใน Vault)
  pObjective?: string;
  aObjective?: string;

  // ส่วนที่ 2: ตารางโครงสร้างโครงการจัดการเรียนรู้ระยะยาว
  hasOrientation: boolean;        // แถวปฐมนิเทศ
  unitRows: LongTermUnitRow[];    // แถวหน่วยที่ 1 ถึง n
  affectiveScore: number;         // คะแนนการเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ
  finalExamHours: number;         // เวลาสอบปลายภาค (ชม.)
  finalExamScore: number;         // คะแนนสอบปลายภาค

  // ส่วนที่ 3: ตารางแผนการจัดการเรียนรู้รายสัปดาห์ (8 คอลัมน์)
  weeklyRows: WeeklyPlanRow[];

  // ส่วนที่ 4: ตารางวิธีจัดเก็บคะแนน (ระหว่างเรียน 80 / ปลายภาค 20 รวม 100)
  formativeScoreTotal: number;    // ค่าเริ่มต้น 80
  formativeScoringRows: ScoringMethodRow[];
  summativeScoreTotal: number;    // ค่าเริ่มต้น 20
  summativeScoringRows: ScoringMethodRow[];
}



// ============================================================
// EDUPLAN Classroom — Grading Engine (ปพ.5), แจ้งเตือนเสี่ยง มส & Eye Toggle Helper
// ============================================================
import {
  uid,
  type Assignment,
  type AssignmentGradingRule,
  type AttendanceSession,
  type Classroom,
  type GradeTemplateId,
  type GradeThresholdRow,
  type RoomGradingConfig,
  type Student,
} from './types';

// ---------------- Eye Toggle View-Only LocalStorage Helper ----------------
// โหมดแสดงผลฝั่งหน้าเว็บเท่านั้น ห้ามส่งคำสั่งแก้ไข Google Sheet หรือทับคะแนนใน IndexedDB
export function getRoomEyeShowScores(roomId: string): boolean {
  try {
    const raw = localStorage.getItem(`eduplan_eye_show_scores_${roomId}`);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setRoomEyeShowScores(roomId: string, show: boolean): void {
  try {
    localStorage.setItem(`eduplan_eye_show_scores_${roomId}`, show ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

// ---------------- Built-in Grade Templates (3 ชุดมาตรฐาน) ----------------
export interface GradeTemplatePreset {
  id: Exclude<GradeTemplateId, 'custom'>;
  name: string;
  subtitle: string;
  thresholds: Array<{ label: string; minScore: number; description?: string }>;
}

export const GRADE_TEMPLATE_PRESETS: Record<Exclude<GradeTemplateId, 'custom'>, GradeTemplatePreset> = {
  thai_8_level: {
    id: 'thai_8_level',
    name: 'เกรด 8 ระดับ (มาตรฐาน สพฐ.)',
    subtitle: '4, 3.5, 3, 2.5, 2, 1.5, 1, 0 พร้อม ร และ มส',
    thresholds: [
      { label: '4', minScore: 80, description: 'ดีเยี่ยม' },
      { label: '3.5', minScore: 75, description: 'ดีมาก' },
      { label: '3', minScore: 70, description: 'ดี' },
      { label: '2.5', minScore: 65, description: 'ค่อนข้างดี' },
      { label: '2', minScore: 60, description: 'น่าพอใจ' },
      { label: '1.5', minScore: 55, description: 'พอใช้' },
      { label: '1', minScore: 50, description: 'ผ่านเกณฑ์ขั้นต่ำ' },
      { label: '0', minScore: 0, description: 'ต่ำกว่าเกณฑ์' },
    ],
  },
  pass_fail: {
    id: 'pass_fail',
    name: 'ผ่าน / ไม่ผ่าน (ผ / มผ)',
    subtitle: 'ผ (50 ขึ้นไป), มผ (ต่ำกว่า 50) พร้อม ร และ มส',
    thresholds: [
      { label: 'ผ', minScore: 50, description: 'ผ่านเกณฑ์การประเมิน' },
      { label: 'มผ', minScore: 0, description: 'ไม่ผ่านเกณฑ์การประเมิน' },
    ],
  },
  quality_4_level: {
    id: 'quality_4_level',
    name: 'ระดับคุณภาพ 4 ระดับ',
    subtitle: 'ดีเยี่ยม (80+), ดี (70+), ผ่าน (50+), ไม่ผ่าน (<50)',
    thresholds: [
      { label: 'ดีเยี่ยม', minScore: 80, description: '80 คะแนนขึ้นไป' },
      { label: 'ดี', minScore: 70, description: '70 - 79 คะแนน' },
      { label: 'ผ่าน', minScore: 50, description: '50 - 69 คะแนน' },
      { label: 'ไม่ผ่าน', minScore: 0, description: 'ต่ำกว่า 50 คะแนน' },
    ],
  },
};

export function buildThresholdsFromTemplate(templateId: Exclude<GradeTemplateId, 'custom'>): GradeThresholdRow[] {
  const preset = GRADE_TEMPLATE_PRESETS[templateId] ?? GRADE_TEMPLATE_PRESETS.thai_8_level;
  return preset.thresholds.map((row, idx) => ({
    id: `th_${templateId}_${idx}`,
    label: row.label,
    minScore: row.minScore,
    description: row.description,
  }));
}

export function createDefaultGradingConfig(assignments: Assignment[] = []): RoomGradingConfig {
  const assignmentRules: Record<string, AssignmentGradingRule> = {};
  for (const a of assignments) {
    assignmentRules[a.id] = {
      maxScore: a.maxScore !== null && a.maxScore !== undefined && a.maxScore >= 0 ? Number(a.maxScore) : 10,
      requiredForPass: true,
      includeInGrade: true,
    };
  }
  return {
    calcMode: 'raw',
    templateId: 'thai_8_level',
    thresholds: buildThresholdsFromTemplate('thai_8_level'),
    specialRLabel: 'ร',
    specialMsLabel: 'มส',
    assignmentRules,
    extraItems: [],
    attendanceRule: {
      totalCoursePeriods: null,
      minAttendancePercent: 80,
      lateConversionEnabled: false,
      latesPerAbsence: 3,
    },
  };
}

/**
 * รวมค่าตั้งค่าตัดเกรดของห้องกับรายการงานล่าสุดจาก AssignmentsTab (ไม่ทำลายการตั้งค่าเดิม)
 */
export function resolveRoomGradingConfig(
  room: Classroom,
  assignments: Assignment[],
): RoomGradingConfig {
  const def = createDefaultGradingConfig(assignments);
  const raw = room.gradingConfig;
  if (!raw) return def;

  const mergedRules: Record<string, AssignmentGradingRule> = {};
  for (const a of assignments) {
    const existing = raw.assignmentRules?.[a.id];
    if (existing) {
      mergedRules[a.id] = {
        maxScore: Number.isFinite(Number(existing.maxScore)) && Number(existing.maxScore) >= 0
          ? Number(existing.maxScore)
          : (a.maxScore !== null && a.maxScore !== undefined ? Number(a.maxScore) : 10),
        requiredForPass: existing.requiredForPass ?? true,
        includeInGrade: existing.includeInGrade ?? true,
      };
    } else {
      mergedRules[a.id] = {
        maxScore: a.maxScore !== null && a.maxScore !== undefined && a.maxScore >= 0 ? Number(a.maxScore) : 10,
        requiredForPass: true,
        includeInGrade: true,
      };
    }
  }

  const thresholds =
    Array.isArray(raw.thresholds) && raw.thresholds.length > 0
      ? raw.thresholds.map((t) => ({
          id: t.id || uid(),
          label: String(t.label ?? '').trim() || '-',
          minScore: Number.isFinite(Number(t.minScore)) ? Number(t.minScore) : 0,
          description: t.description,
        }))
      : def.thresholds;

  const extraItems = Array.isArray(raw.extraItems)
    ? raw.extraItems.map((ex) => ({
        id: ex.id || uid(),
        title: String(ex.title ?? '').trim() || 'คะแนนพิเศษ',
        maxScore: Number.isFinite(Number(ex.maxScore)) && Number(ex.maxScore) >= 0 ? Number(ex.maxScore) : 0,
        requiredForPass: Boolean(ex.requiredForPass),
        scores: { ...(ex.scores || {}) },
      }))
    : [];

  const att = raw.attendanceRule || def.attendanceRule;
  const totalCoursePeriods =
    att.totalCoursePeriods !== null &&
    att.totalCoursePeriods !== undefined &&
    Number(att.totalCoursePeriods) > 0
      ? Math.floor(Number(att.totalCoursePeriods))
      : null;

  return {
    calcMode: raw.calcMode === 'percentage' ? 'percentage' : 'raw',
    templateId: raw.templateId || 'thai_8_level',
    thresholds,
    specialRLabel: (raw.specialRLabel || 'ร').trim() || 'ร',
    specialMsLabel: (raw.specialMsLabel || 'มส').trim() || 'มส',
    assignmentRules: mergedRules,
    extraItems,
    attendanceRule: {
      totalCoursePeriods,
      minAttendancePercent:
        Number.isFinite(Number(att.minAttendancePercent)) && Number(att.minAttendancePercent) > 0 && Number(att.minAttendancePercent) <= 100
          ? Number(att.minAttendancePercent)
          : 80,
      lateConversionEnabled: Boolean(att.lateConversionEnabled),
      latesPerAbsence:
        Number.isFinite(Number(att.latesPerAbsence)) && Number(att.latesPerAbsence) >= 1
          ? Math.floor(Number(att.latesPerAbsence))
          : 3,
    },
  };
}

/**
 * ตรวจสอบความถูกต้องของตารางช่วงคะแนน (กันชื่อว่างและคะแนนขั้นต่ำซ้ำซ้อน)
 */
export function validateThresholds(thresholds: GradeThresholdRow[]): string | null {
  if (!thresholds || thresholds.length === 0) {
    return 'ต้องมีเกณฑ์การตัดสินผลการเรียนอย่างน้อย 1 แถว';
  }
  const seenMin = new Set<number>();
  for (const row of thresholds) {
    const label = String(row.label ?? '').trim();
    if (!label) return 'กรุณาระบุชื่อเกรดให้ครบทุกแถว';
    const min = Number(row.minScore);
    if (!Number.isFinite(min) || min < 0) {
      return `คะแนนขั้นต่ำของเกรด "${label}" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`;
    }
    if (seenMin.has(min)) {
      return `พบคะแนนขั้นต่ำซ้ำกัน (${min} คะแนน) กรุณาแก้ไขไม่ให้ช่วงคะแนนทับซ้อน`;
    }
    seenMin.add(min);
  }
  return null;
}

// ---------------- Computed Student Row & Summary Types ----------------
export type AttendanceRiskStatus = 'normal' | 'risk_ms' | 'ms';
export type FinalGradeKind = 'normal' | 'r' | 'ms';

export interface ComputedAssignmentCell {
  assignmentId: string;
  title: string;
  maxScore: number;
  includeInGrade: boolean;
  requiredForPass: boolean;
  submitted: boolean;
  hasNumericScore: boolean;
  computedScore: number; // หากเช็คส่งอย่างเดียว (ไม่มีตัวเลข) และส่งแล้ว = maxScore (เฉพาะในระบบตัดเกรด)
}

export interface ComputedExtraCell {
  extraId: string;
  title: string;
  maxScore: number;
  requiredForPass: boolean;
  rawScore: number | null;
  computedScore: number;
}

export interface ComputedStudentGradeRow {
  student: Student;
  // Attendance
  basePeriods: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  effectiveAbsences: number;
  maxAllowedAbsences: number;
  remainingAllowedAbsences: number;
  attendancePercent: number;
  attendanceStatus: AttendanceRiskStatus;
  // Scores
  assignmentCells: ComputedAssignmentCell[];
  extraCells: ComputedExtraCell[];
  rawTotalScore: number;
  totalMaxScore: number;
  percentageScore: number;
  effectiveScore: number; // คะแนนที่ใช้เข้าเกณฑ์ตัดสินเกรด (raw หรือ percentage)
  // Decision (Strict Priority: มส > ร > เกรด)
  missingRequiredItems: string[];
  finalGrade: string;
  gradeKind: FinalGradeKind;
  passed: boolean;
  remark: string;
}

export interface RoomGradingSummary {
  config: RoomGradingConfig;
  includedAssignments: Assignment[];
  basePeriods: number;
  actualRecordedSessions: number;
  maxAllowedAbsences: number;
  totalMaxScore: number;
  rows: ComputedStudentGradeRow[];
  stats: {
    totalStudents: number;
    passedCount: number;
    riskMsCount: number;
    msCount: number;
    rCount: number;
    averageScore: number;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const FAILING_LABELS = new Set(['0', 'มผ', 'ไม่ผ่าน', 'F', 'f']);

/**
 * คำนวณผลการเรียน ปพ.5, เวลาเรียน, แจ้งเตือนเสี่ยง มส, ติด ร และเกรดสุดท้ายสำหรับนักเรียนทุกคนในห้อง
 * ลำดับความสำคัญเด็ดขาด: มส > ร > เกรดตามช่วงคะแนน (thresholds เรียงจาก minScore มาก -> น้อย)
 */
export function computeRoomGrading(
  room: Classroom,
  students: Student[],
  sessions: AttendanceSession[],
  assignments: Assignment[],
  configOverride?: RoomGradingConfig,
): RoomGradingSummary {
  const config = configOverride ?? resolveRoomGradingConfig(room, assignments);
  const attRule = config.attendanceRule;

  const actualRecordedSessions = sessions.length;
  const basePeriods =
    attRule.totalCoursePeriods && attRule.totalCoursePeriods > 0
      ? attRule.totalCoursePeriods
      : actualRecordedSessions;

  const maxAllowedAbsences =
    basePeriods > 0
      ? Math.floor((basePeriods * (100 - attRule.minAttendancePercent)) / 100 + 1e-9)
      : 0;

  const includedAssignments = assignments.filter((a) => config.assignmentRules[a.id]?.includeInGrade !== false);

  const totalAssignmentsMax = includedAssignments.reduce(
    (sum, a) => sum + (config.assignmentRules[a.id]?.maxScore ?? 0),
    0,
  );
  const totalExtrasMax = config.extraItems.reduce((sum, ex) => sum + (ex.maxScore || 0), 0);
  const totalMaxScore = round2(totalAssignmentsMax + totalExtrasMax);

  const sortedThresholds = [...config.thresholds].sort((a, b) => b.minScore - a.minScore);
  const lowestThreshold = sortedThresholds[sortedThresholds.length - 1];

  let passedCount = 0;
  let riskMsCount = 0;
  let msCount = 0;
  let rCount = 0;
  let scoreSum = 0;

  const rows: ComputedStudentGradeRow[] = students.map((student) => {
    // 1. คำนวณเวลาเรียน
    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    for (const ses of sessions) {
      const st = ses.records[student.id];
      if (st === 'present') presentCount++;
      else if (st === 'absent') absentCount++;
      else if (st === 'late') lateCount++;
    }

    const latePenalty =
      attRule.lateConversionEnabled && attRule.latesPerAbsence > 0
        ? Math.floor(lateCount / attRule.latesPerAbsence)
        : 0;
    const effectiveAbsences = absentCount + latePenalty;
    const attendancePercent =
      basePeriods > 0
        ? round2(Math.max(0, Math.min(100, ((basePeriods - effectiveAbsences) / basePeriods) * 100)))
        : 100;
    const remainingAllowedAbsences = maxAllowedAbsences - effectiveAbsences;

    let attendanceStatus: AttendanceRiskStatus = 'normal';
    if (basePeriods > 0) {
      if (effectiveAbsences > maxAllowedAbsences || attendancePercent < attRule.minAttendancePercent) {
        attendanceStatus = 'ms';
      } else if (
        effectiveAbsences > 0 &&
        (remainingAllowedAbsences <= 2 ||
          (maxAllowedAbsences > 0 && effectiveAbsences >= maxAllowedAbsences * 0.6))
      ) {
        attendanceStatus = 'risk_ms';
      }
    }

    // 2. คำนวณคะแนนจากชิ้นงาน (ไม่แก้ข้อมูลใน Google Sheet)
    const missingRequiredItems: string[] = [];
    let rawTotal = 0;

    const assignmentCells: ComputedAssignmentCell[] = assignments.map((a) => {
      const rule = config.assignmentRules[a.id] ?? {
        maxScore: a.maxScore ?? 10,
        requiredForPass: true,
        includeInGrade: true,
      };
      const sub = a.submissions[student.id];
      const hasNumericScore =
        sub?.score !== null && sub?.score !== undefined && !Number.isNaN(Number(sub.score));
      const submitted = hasNumericScore || sub?.status === 'submitted';

      let computedScore = 0;
      if (hasNumericScore) {
        computedScore = Number(sub!.score);
      } else if (submitted) {
        // งานแบบเช็คส่งอย่างเดียว: ส่งแล้วคำนวณเท่ากับ maxScore เฉพาะฝั่ง GradingEngine
        computedScore = rule.maxScore;
      }

      if (rule.includeInGrade) {
        rawTotal += computedScore;
      }
      if (rule.requiredForPass && !submitted) {
        missingRequiredItems.push(a.title);
      }

      return {
        assignmentId: a.id,
        title: a.title,
        maxScore: rule.maxScore,
        includeInGrade: rule.includeInGrade,
        requiredForPass: rule.requiredForPass,
        submitted,
        hasNumericScore,
        computedScore: round2(computedScore),
      };
    });

    // 3. คำนวณคะแนนพิเศษ (สอบกลางภาค / ปลายภาค / จิตพิสัย ฯลฯ)
    const extraCells: ComputedExtraCell[] = config.extraItems.map((ex) => {
      const rawVal = ex.scores[student.id];
      const hasScore = rawVal !== null && rawVal !== undefined && !Number.isNaN(Number(rawVal));
      const computedScore = hasScore ? Number(rawVal) : 0;
      rawTotal += computedScore;
      if (ex.requiredForPass && !hasScore) {
        missingRequiredItems.push(ex.title);
      }
      return {
        extraId: ex.id,
        title: ex.title,
        maxScore: ex.maxScore,
        requiredForPass: ex.requiredForPass,
        rawScore: hasScore ? Number(rawVal) : null,
        computedScore: round2(computedScore),
      };
    });

    const rawTotalScore = round2(rawTotal);
    const percentageScore = totalMaxScore > 0 ? round2((rawTotalScore / totalMaxScore) * 100) : 0;
    const effectiveScore = config.calcMode === 'percentage' ? percentageScore : rawTotalScore;

    // 4. ตัดสินเกรดตามลำดับความสำคัญเด็ดขาด: มส > ร > เกรดตามช่วงคะแนน
    let finalGrade = lowestThreshold?.label ?? '0';
    let gradeKind: FinalGradeKind = 'normal';
    let passed = false;

    if (attendanceStatus === 'ms') {
      finalGrade = config.specialMsLabel || 'มส';
      gradeKind = 'ms';
      passed = false;
      msCount++;
    } else if (missingRequiredItems.length > 0) {
      finalGrade = config.specialRLabel || 'ร';
      gradeKind = 'r';
      passed = false;
      rCount++;
    } else {
      const hit = sortedThresholds.find((th) => effectiveScore >= th.minScore) ?? lowestThreshold;
      finalGrade = hit ? hit.label : '0';
      gradeKind = 'normal';
      passed = !FAILING_LABELS.has(finalGrade.trim());
      if (passed) passedCount++;
    }

    if (attendanceStatus === 'risk_ms') {
      riskMsCount++;
    }

    scoreSum += effectiveScore;

    // หมายเหตุสำหรับตาราง / Excel / Google Sheet
    const remarks: string[] = [];
    if (attendanceStatus === 'ms') {
      remarks.push(`เวลาเรียนไม่ครบ ${attRule.minAttendancePercent}% (${attendancePercent}%)`);
    } else if (attendanceStatus === 'risk_ms') {
      remarks.push(`เสี่ยง มส (ขาดได้อีก ${Math.max(0, remainingAllowedAbsences)} คาบ)`);
    }
    if (missingRequiredItems.length > 0) {
      remarks.push(`ค้างส่ง: ${missingRequiredItems.join(', ')}`);
    }

    return {
      student,
      basePeriods,
      presentCount,
      absentCount,
      lateCount,
      effectiveAbsences,
      maxAllowedAbsences,
      remainingAllowedAbsences,
      attendancePercent,
      attendanceStatus,
      assignmentCells,
      extraCells,
      rawTotalScore,
      totalMaxScore,
      percentageScore,
      effectiveScore,
      missingRequiredItems,
      finalGrade,
      gradeKind,
      passed,
      remark: remarks.join(' | '),
    };
  });

  return {
    config,
    includedAssignments,
    basePeriods,
    actualRecordedSessions,
    maxAllowedAbsences,
    totalMaxScore,
    rows,
    stats: {
      totalStudents: students.length,
      passedCount,
      riskMsCount,
      msCount,
      rCount,
      averageScore: students.length > 0 ? round2(scoreSum / students.length) : 0,
    },
  };
}

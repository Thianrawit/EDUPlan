/**
 * EduPlan AI — Zero-Reupload Cross-Module Pipeline Bridge (v6.0 Phase 1)
 * ============================================================
 * แปลงข้อมูล JSON ข้ามโมดูลโดยตรงแบบ 0 Token โดยไม่ต้องดาวน์โหลด .docx แล้วอัปโหลดซ้ำ:
 * 1. โครงการจัดการเรียนรู้ระยะยาว (LongTermPlanData) -> คิวสร้างแผนทั้งเทอม (CourseStructureBatchJob)
 * 2. แผนการจัดการเรียนรู้ 11 หัวข้อ (LessonPlanData) -> บริบทสร้างเกณฑ์รูบริก (RubricExtractionResult)
 * ============================================================
 */

import { enrichStandardsString, findStandardByCode } from './curriculum';
import {
  buildFullPlanPlainText,
  formatCombinedLearningObjectives,
  normalizeEvaluationRows,
} from './exporter';
import {
  getSavedHeaderDefaults,
  isSpecialNonUnitPlan,
  matchPlanToUnitCatalog,
  normalizeUnitHoursValue,
  splitKpaObjectives,
  type CourseStructureBatchJob,
  type ExtractedPlanItem,
  type UnitCatalogItem,
} from './structureParser';
import type {
  LessonPlanData,
  LongTermPlanData,
  RubricExtractionResult,
} from './types';

const NON_UNIT_ROW_RE =
  /^(?:ปฐมนิเทศ|การเข้าชั้นเรียน|จิตพิสัย|สอบกลางภาค|สอบปลายภาค|การสอบกลางภาค|การสอบปลายภาค|วัดผลกลางภาค|วัดผลปลายภาค|วัดผลสัมฤทธิ์(?:กลาง|ปลาย)ภาค|รวม|รวมทั้งหมด|รวมทั้งสิ้น)/i;

function makeBridgeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function mergeUniqueLines(a: string, b: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of [a, b]) {
    const lines = String(src || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && l !== '-');
    for (const line of lines) {
      const key = line.replace(/\s+/g, ' ').toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(line);
      }
    }
  }
  return out.join('\n');
}

function parseWeekNumbers(raw: number | string): number[] {
  const s = String(raw ?? '').trim();
  const nums = (s.match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n) && n > 0);
  if (nums.length === 2 && nums[1] > nums[0]) {
    const expanded: number[] = [];
    for (let i = nums[0]; i <= nums[1]; i++) expanded.push(i);
    return expanded;
  }
  return nums;
}

function formatBridgeWeekLabel(weeks: number[], rawLabels: string[]): string {
  const uniq = Array.from(new Set(weeks.filter(n => !Number.isNaN(n) && n > 0))).sort((a, b) => a - b);
  if (uniq.length === 1) return `สัปดาห์ที่ ${uniq[0]}`;
  if (uniq.length > 1) {
    const min = uniq[0];
    const max = uniq[uniq.length - 1];
    if (uniq.length === max - min + 1) return `สัปดาห์ที่ ${min}-${max}`;
    return `สัปดาห์ที่ ${uniq.join(', ')}`;
  }
  const cleanRaw = Array.from(new Set(rawLabels.map(r => r.replace(/^สัปดาห์ที่\s*/, '').trim()).filter(Boolean)));
  return cleanRaw.length ? `สัปดาห์ที่ ${cleanRaw.join('-')}` : 'สัปดาห์ที่ 1';
}

function extractIndicatorsAndStandardsFromLongTerm(
  rawIndicators: string,
  indicatorsList: string[]
): { standards: string; indicators: string } {
  const raw = String(rawIndicators || '').trim();
  if (!raw || raw === '-' || /^ไม่มี/.test(raw)) {
    return { standards: '-', indicators: '-' };
  }

  // สร้างแผนที่รหัสตัวชี้วัด -> ข้อความเต็มจากส่วนที่ 1 (indicatorsList)
  const docIndMap = new Map<string, string>();
  for (const item of indicatorsList || []) {
    const line = String(item || '').trim();
    const m = line.match(/^([ก-ฮ]{1,3}\s*\d+\.\d+\s*(?:ม\.|ป\.|อ\.)\s*\d+(?:\s*-\s*\d+)?\/\d+)\s*[:：\-]?\s*(.*)$/);
    if (m) {
      const code = m[1].replace(/\s+/g, ' ').trim();
      const desc = m[2].trim();
      docIndMap.set(code.replace(/\s+/g, '').toLowerCase(), desc ? `${code}: ${desc}` : code);
    }
  }

  const codeRegex = /([ก-ฮ]{1,3}\s*\d+\.\d+\s*(?:ม\.|ป\.|อ\.)\s*\d+(?:\s*-\s*\d+)?\/\d+|มฐ\.?\s*\d+(?:\.\d+)?)/g;
  const matchedCodes = raw.match(codeRegex) || [];

  const indLines: string[] = [];
  const stdLines: string[] = [];
  const seenInd = new Set<string>();
  const seenStd = new Set<string>();

  if (matchedCodes.length > 0) {
    for (const codeRaw of matchedCodes) {
      const cleanCode = codeRaw.replace(/\s+/g, ' ').trim();
      const normKey = cleanCode.replace(/\s+/g, '').toLowerCase();
      if (!seenInd.has(normKey)) {
        seenInd.add(normKey);
        indLines.push(docIndMap.get(normKey) || cleanCode);
      }
      const stdPrefix = cleanCode.match(/([ก-ฮ]{1,3}\s*\d+\.\d+)/);
      if (stdPrefix) {
        const stdCode = stdPrefix[1].replace(/\s+/g, ' ').trim();
        const stdKey = stdCode.replace(/\s+/g, '').toLowerCase();
        if (!seenStd.has(stdKey)) {
          seenStd.add(stdKey);
          const stdObj = findStandardByCode(stdCode);
          if (stdObj) {
            const cClean = stdObj.code.replace(/^มาตรฐาน\s*/, '').trim();
            stdLines.push(`${cClean}: ${stdObj.title}`);
          } else {
            stdLines.push(enrichStandardsString(stdCode));
          }
        }
      }
    }
  } else {
    for (const line of raw.split(/\r?\n|[,;]/).map(l => l.trim()).filter(Boolean)) {
      if (!seenInd.has(line.toLowerCase())) {
        seenInd.add(line.toLowerCase());
        indLines.push(line);
      }
    }
  }

  return {
    standards: stdLines.length > 0 ? stdLines.join('\n') : '-',
    indicators: indLines.length > 0 ? indLines.join('\n') : raw,
  };
}

/**
 * แปลง LongTermPlanData (โครงการจัดการเรียนรู้ 5 ส่วน) -> CourseStructureBatchJob (0 Token)
 * - สร้าง UnitCatalog จากส่วนที่ 2 (unitRows 6 คอลัมน์) ข้ามแถวปฐมนิเทศ/จิตพิสัย/สอบ/รวม
 * - แกะส่วนที่ 3 (weeklyRows 8 คอลัมน์) ยุบรวมแผน (ต่อ) ข้ามสัปดาห์ บวกชั่วโมง แยก K/P/A และจับคู่ unitHours
 */
export function convertLongTermPlanToBatchJob(lt: LongTermPlanData): CourseStructureBatchJob {
  const savedDefaults = getSavedHeaderDefaults();

  // 1. สร้าง UnitCatalog จากตารางส่วนที่ 2 (unitRows)
  const unitCatalog: UnitCatalogItem[] = [];
  const seenUnitNums = new Set<number>();
  for (const u of lt.unitRows || []) {
    const rawNum = String(u.unitNumber ?? '').trim();
    const rawTitle = String(u.unitTitle || '').trim();
    if (!rawTitle || NON_UNIT_ROW_RE.test(rawTitle) || NON_UNIT_ROW_RE.test(rawNum)) {
      continue;
    }
    const numMatch = rawNum.match(/\d+/);
    const unitNumber = numMatch ? parseInt(numMatch[0], 10) : null;
    const cleanName = rawTitle
      .replace(/^(?:ชื่อ)?หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d*\s*(?:เรื่อง\s*)?[:：\-]?\s*/i, '')
      .trim() || rawTitle;
    const normHours = normalizeUnitHoursValue(u.hours);
    const unitHours = normHours === '......' ? '' : normHours;

    if (unitNumber !== null && seenUnitNums.has(unitNumber)) continue;
    if (unitNumber !== null) seenUnitNums.add(unitNumber);

    unitCatalog.push({
      unitNumber,
      unitName: cleanName,
      coreConcept: String(u.coreConcept || '').trim(),
      indicators: String(u.indicators || '').trim(),
      unitHours,
    });
  }

  // 2. แกะและยุบรวมตารางส่วนที่ 3 (weeklyRows)
  interface AccPlan {
    planNumber: number;
    weeks: number[];
    rawWeekLabels: string[];
    explicitUnit: string;
    rawUnitCells: string[];
    bannerTitle: string;
    sectionBannerTitle: string;
    topics: string[];
    hours: number;
    indicatorsRaw: string;
    k_objective: string;
    p_objective: string;
    a_objective: string;
    key_concepts: string;
    teaching_method: string;
    media_resources: string;
    evaluation_method: string;
  }

  const planMap = new Map<number, AccPlan>();
  const planOrder: number[] = [];

  let activeBannerTitle = '';
  let lastSectionBannerTitle = '';
  let autoPlanSeq = 0;

  const stripTopicPrefix = (s: string) =>
    s
      .replace(/\(\s*ต่อ\s*\)/g, '')
      .replace(/\s+ต่อ\s*$/g, '')
      .replace(/^แผน(?:การจัดการเรียนรู้)?ที่\s*\d+\s*[:：\-]?\s*/i, '')
      .replace(/^เรื่อง\s*[:：]?\s*/i, '')
      .trim();

  for (const row of lt.weeklyRows || []) {
    const groupTitle = String(row.planGroupTitle || '').trim();
    const rawCell = String(row.unitAndTopic || '').trim();
    const weekStr = String(row.weekNumber ?? '').trim();

    if (groupTitle) {
      activeBannerTitle = groupTitle;
      lastSectionBannerTitle = groupTitle;
    }

    const isContinuation =
      /\(\s*ต่อ\s*\)|(?:\s|^)ต่อ\s*$/.test(rawCell) || /\(\s*ต่อ\s*\)/.test(groupTitle);

    let explicitPlanNum: number | null = null;
    const planNumMatch = `${groupTitle}\n${rawCell}`.match(/แผน(?:การจัดการเรียนรู้)?ที่\s*(\d+)/);
    if (planNumMatch) {
      explicitPlanNum = parseInt(planNumMatch[1], 10);
    }

    // แยก explicit unit (ถ้ามี "หน่วยที่ X") และชื่อเรื่อง
    let explicitUnit = '';
    const topicParts: string[] = [];
    for (const line of rawCell.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      if (/^หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d+/i.test(line)) {
        const splitOnTopic = line.split(/\s+(?=เรื่อง\s*[:：]?)/i);
        if (splitOnTopic.length > 1) {
          explicitUnit = splitOnTopic[0].replace(/\(\s*ต่อ\s*\)/g, '').trim();
          const cleanedTopic = stripTopicPrefix(splitOnTopic.slice(1).join(' '));
          if (cleanedTopic) topicParts.push(cleanedTopic);
        } else {
          explicitUnit = line.replace(/\(\s*ต่อ\s*\)/g, '').trim();
        }
      } else {
        const cleanedTopic = stripTopicPrefix(line);
        if (cleanedTopic) topicParts.push(cleanedTopic);
      }
    }

    const topicText =
      topicParts.join(' - ').trim() ||
      stripTopicPrefix(groupTitle) ||
      stripTopicPrefix(explicitUnit) ||
      'บทเรียนตามโครงการจัดการเรียนรู้';

    const weekNums = parseWeekNumbers(row.weekNumber);
    const weekCount = Math.max(1, weekNums.length);

    let resolvedPlanNum: number;
    if (explicitPlanNum !== null) {
      resolvedPlanNum = explicitPlanNum;
    } else if (isContinuation && planOrder.length > 0) {
      resolvedPlanNum = planOrder[planOrder.length - 1];
    } else {
      autoPlanSeq = Math.max(autoPlanSeq + 1, (planOrder[planOrder.length - 1] || 0) + 1);
      resolvedPlanNum = autoPlanSeq;
    }

    if (isContinuation && !planMap.has(resolvedPlanNum) && planOrder.length > 0) {
      resolvedPlanNum = planOrder[planOrder.length - 1];
    }

    const kpa = splitKpaObjectives(String(row.objectives || ''));
    const indRaw = String(row.indicators || '').trim();
    const conceptRaw = String(row.coreContent || '').trim();
    const methodRaw = String(row.teachingMethod || '').trim();
    const mediaRaw = String(row.mediaResources || '').trim();
    const evalRaw = String(row.assessment || '').trim();

    const existing = planMap.get(resolvedPlanNum);
    if (existing) {
      existing.weeks.push(...weekNums);
      if (weekStr) existing.rawWeekLabels.push(weekStr);
      existing.hours += weekCount;
      if (!existing.explicitUnit && explicitUnit) existing.explicitUnit = explicitUnit;
      if (rawCell && !existing.rawUnitCells.includes(rawCell)) existing.rawUnitCells.push(rawCell);
      if (!existing.bannerTitle && activeBannerTitle) existing.bannerTitle = activeBannerTitle;
      if (topicText && !existing.topics.includes(topicText)) existing.topics.push(topicText);
      existing.indicatorsRaw = mergeUniqueLines(existing.indicatorsRaw, indRaw);
      existing.k_objective = mergeUniqueLines(existing.k_objective, kpa.k);
      existing.p_objective = mergeUniqueLines(existing.p_objective, kpa.p);
      existing.a_objective = mergeUniqueLines(existing.a_objective, kpa.a);
      existing.key_concepts = mergeUniqueLines(existing.key_concepts, conceptRaw);
      existing.teaching_method = mergeUniqueLines(existing.teaching_method, methodRaw);
      existing.media_resources = mergeUniqueLines(existing.media_resources, mediaRaw);
      existing.evaluation_method = mergeUniqueLines(existing.evaluation_method, evalRaw);
    } else {
      planOrder.push(resolvedPlanNum);
      planMap.set(resolvedPlanNum, {
        planNumber: resolvedPlanNum,
        weeks: [...weekNums],
        rawWeekLabels: weekStr ? [weekStr] : [],
        explicitUnit,
        rawUnitCells: rawCell ? [rawCell] : [],
        bannerTitle: activeBannerTitle,
        sectionBannerTitle: lastSectionBannerTitle,
        topics: topicText ? [topicText] : [],
        hours: weekCount,
        indicatorsRaw: indRaw,
        k_objective: kpa.k,
        p_objective: kpa.p,
        a_objective: kpa.a,
        key_concepts: conceptRaw,
        teaching_method: methodRaw,
        media_resources: mediaRaw,
        evaluation_method: evalRaw,
      });
    }

    activeBannerTitle = '';
  }

  // คำนวณตัวคูณชั่วโมงต่อสัปดาห์ (เช่น 40 ชม. / 20 สัปดาห์ = 2 ชม./สัปดาห์)
  const totalWeekUnits = Array.from(planMap.values()).reduce((sum, p) => sum + p.hours, 0);
  const totalCourseHours = Number(lt.totalHours) || 0;
  const hoursMultiplier =
    totalCourseHours > totalWeekUnits &&
    totalWeekUnits > 0 &&
    totalCourseHours % totalWeekUnits === 0
      ? totalCourseHours / totalWeekUnits
      : 1;

  const plans: ExtractedPlanItem[] = planOrder.map((num, idx) => {
    const acc = planMap.get(num)!;
    const combinedTopic = acc.topics.join(' / ').trim() || `แผนการจัดการเรียนรู้ที่ ${idx + 1}`;
    const { standards, indicators } = extractIndicatorsAndStandardsFromLongTerm(
      acc.indicatorsRaw,
      lt.indicatorsList || []
    );

    const isSpecial = isSpecialNonUnitPlan(acc.explicitUnit, combinedTopic, acc.bannerTitle);
    const matched = matchPlanToUnitCatalog(
      {
        rawUnitCell: acc.rawUnitCells.join('\n'),
        explicitUnit: acc.explicitUnit,
        bannerTitle: acc.bannerTitle,
        sectionBannerTitle: acc.sectionBannerTitle,
        topic: combinedTopic,
        keyConcepts: acc.key_concepts,
        indicators: acc.indicatorsRaw,
      },
      unitCatalog
    );

    const resolvedUnit = isSpecial
      ? acc.explicitUnit || combinedTopic
      : matched.unit
        ? matched.unitLabel
        : acc.explicitUnit || 'หน่วยการเรียนรู้';
    const resolvedUnitHours = isSpecial ? '......' : matched.unitHours;

    return {
      id: makeBridgeId(`lt_plan_${idx + 1}`),
      planNumber: idx + 1,
      weekLabel: formatBridgeWeekLabel(acc.weeks, acc.rawWeekLabels),
      unit: resolvedUnit,
      unitHours: resolvedUnitHours,
      topic: combinedTopic,
      hours: Math.max(1, acc.hours * hoursMultiplier),
      standards,
      indicators,
      k_objective: acc.k_objective || '-',
      p_objective: acc.p_objective || '-',
      a_objective: acc.a_objective || '-',
      key_concepts: acc.key_concepts || '-',
      teaching_method: acc.teaching_method || 'Active Learning',
      media_resources: acc.media_resources || '-',
      evaluation_method: acc.evaluation_method || '-',
      selected: true,
      status: 'idle',
    };
  });

  const cleanCourseName = String(lt.courseName || '').trim() || 'รายวิชาตามโครงการระยะยาว';
  const cleanCourseCode = String(lt.courseCode || '').trim();

  return {
    jobId: makeBridgeId('lt_batch_job'),
    fileName: `โครงการระยะยาว_${cleanCourseCode ? `${cleanCourseCode}_` : ''}${cleanCourseName}`,
    subjectGroup: String(lt.subjectGroupName || '').trim() || 'วิทยาศาสตร์และเทคโนโลยี',
    courseCode: cleanCourseCode,
    courseName: cleanCourseName,
    grade: String(lt.gradeName || '').trim() || 'ม.2',
    totalHours: String(totalCourseHours || plans.reduce((s, p) => s + p.hours, 0)),
    semester: String(lt.semester || '').trim() || savedDefaults.semester,
    academicYear: String(lt.academicYear || '').trim() || savedDefaults.academicYear,
    teacherName: String(lt.teacherName || '').trim() || savedDefaults.teacherName,
    teacherPosition: savedDefaults.teacherPosition,
    schoolName: savedDefaults.schoolName,
    teachingDate: '………………………………',
    parseSource: 'template-match',
    plans,
  };
}

/**
 * แปลง LessonPlanData (แผนการจัดการเรียนรู้ 11 หัวข้อ) -> RubricExtractionResult (0 Token)
 * - ดึงตารางข้อ 9 การวัดผลประเมินผล 3 แถว (K, P, A) เป็น detectionMode: 'section_9'
 * - ดึงข้อ 4 จุดประสงค์การเรียนรู้ (K)/(P)/(A), ชื่อเรื่อง, รายวิชา, ระดับชั้น, หน่วยการเรียนรู้
 */
export function buildRubricContextFromLessonPlan(data: LessonPlanData): RubricExtractionResult {
  const normalizedRows = normalizeEvaluationRows(data.evaluation_rows, data);
  const combinedObjectives = formatCombinedLearningObjectives(data);

  const escapeMdCell = (s: string) =>
    String(s || '-')
      .replace(/\|/g, '/')
      .replace(/\r?\n/g, ' ; ')
      .replace(/\s+/g, ' ')
      .trim() || '-';

  const section9TableRows = normalizedRows.map(
    r =>
      `| ${escapeMdCell(`${r.dimension}: ${r.objective}`)} | ${escapeMdCell(r.method)} | ${escapeMdCell(r.tool)} | ${escapeMdCell(r.criteria)} |`
  );

  const section9Markdown = [
    '9. การวัดผลประเมินผล',
    '',
    '| จุดประสงค์การเรียนรู้ | วิธีการวัด | เครื่องมือวัด | เกณฑ์การวัด |',
    '| --- | --- | --- | --- |',
    ...section9TableRows,
  ].join('\n');

  const lessonTopic =
    String(data.topic || '').trim() ||
    String(data.plan_name || '')
      .replace(/^แผน(?:การจัดการเรียนรู้|จัดการเรียนรู้)?(?:ที่)?\s*\d*\s*(?:เรื่อง\s*)?/i, '')
      .trim() ||
    String(data.course_name || '').trim() ||
    'แผนการจัดการเรียนรู้';

  const gradeLevel = String(data.grade || '').trim();
  const courseDisplay = [data.course_code, data.course_name || data.subject].filter(Boolean).join(' ').trim();
  const unitDisplay = String(data.unit || '').trim();

  const contextLines: string[] = [
    `ชื่อเรื่อง/หัวข้อ: ${lessonTopic}`,
    courseDisplay ? `รายวิชา: ${courseDisplay}` : '',
    gradeLevel ? `ระดับชั้น: ${gradeLevel}` : '',
    unitDisplay ? `หน่วยการเรียนรู้: ${unitDisplay}` : '',
    '',
    '4. จุดประสงค์การเรียนรู้:',
    combinedObjectives.length > 0 ? combinedObjectives.join('\n') : '-',
    data.activities ? `\n7. สรุปกิจกรรมการเรียนรู้:\n${String(data.activities).slice(0, 1800)}` : '',
  ].filter(Boolean);

  const contextSummary = contextLines.join('\n').trim();
  const plainPlan = buildFullPlanPlainText(data);
  const fullPlanCompact = (
    plainPlan.length >= 120 ? plainPlan : `${contextSummary}\n\n${section9Markdown}`
  ).slice(0, 10000);

  return {
    detectionMode: 'section_9',
    lessonTopic,
    gradeLevel,
    rawTextLength: Math.max(fullPlanCompact.length, section9Markdown.length + contextSummary.length),
    section9Markdown,
    contextSummary,
    fullPlanCompact,
  };
}

// ============================================================
// Global Cross-Module Bridge Action Registry (Zero Circular Deps)
// ============================================================
export interface PipelineBridgeHandlers {
  onSendLongTermToBatch: (lt: LongTermPlanData) => void | Promise<void>;
  onSendLessonPlanToRubric: (lp: LessonPlanData, displayLabel?: string) => void | Promise<void>;
}

let registeredHandlers: PipelineBridgeHandlers | null = null;

export function configurePipelineBridge(handlers: PipelineBridgeHandlers): void {
  registeredHandlers = handlers;
}

export async function triggerSendLongTermToBatch(lt: LongTermPlanData): Promise<void> {
  if (!registeredHandlers) return;
  await registeredHandlers.onSendLongTermToBatch(lt);
}

export async function triggerSendLessonPlanToRubric(
  lp: LessonPlanData,
  displayLabel?: string
): Promise<void> {
  if (!registeredHandlers) return;
  await registeredHandlers.onSendLessonPlanToRubric(lp, displayLabel);
}

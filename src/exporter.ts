/**
 * EduPlan AI — Export & Clipboard Module
 * ============================================================
 * สร้างเอกสาร .docx มาตรฐานราชการ 11 หัวข้อด้วย docx library
 * ขนาดกระดาษ A4 ขอบ 1 นิ้ว ตารางล็อกความกว้างไม่ล้นหน้ากระดาษ
 * และสร้าง Rich-Text Clipboard สำหรับ Microsoft Word
 * ============================================================
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  TableLayoutType,
  convertInchesToTwip,
  TabStopType,
} from 'docx';
import { saveAs } from 'file-saver';
import type { LessonPlanData, RubricData } from './types';
import { getRubricScaleInfo, normalizeEvaluationRows } from './templates';
import { THAI_FONT, THAI_LANG, cleanThaiText, createThaiTextRun } from './longTermExporter';
export { normalizeEvaluationRows };
export * from './rubricExporter';
export * from './longTermExporter';

const FONT_FAMILY = 'TH SarabunPSK';
const HEADER_DIVIDER = '……………………………………………………………………………………………………………………………………………………';

// A4 Dimensions in DXA (Twips): 210mm x 297mm
const A4_WIDTH_DXA = 11906;
const A4_HEIGHT_DXA = 16838;
const MARGIN_1_INCH_DXA = 1440; // convertInchesToTwip(1)
// Printable content width: 11,906 - 2,880 = 9,026 DXA -> Use 9,000 DXA for safety
const CONTENT_WIDTH_DXA = 9000;

const noBorderSpec = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const noBorders = {
  top: noBorderSpec,
  bottom: noBorderSpec,
  left: noBorderSpec,
  right: noBorderSpec,
  insideHorizontal: noBorderSpec,
  insideVertical: noBorderSpec,
};

/**
 * สร้าง Paragraph หัวข้อย่อย (16pt Bold)
 */
function createSectionTitle(title: string): Paragraph {
  return new Paragraph({
    spacing: { before: 180, after: 80, line: 280 },
    children: [createThaiTextRun(title, { size: 32, bold: true })],
  });
}

/**
 * สร้าง Paragraph ข้อความทั่วไป (16pt Regular)
 */
function createBodyParagraph(text: string, options: { bold?: boolean; indent?: boolean } = {}): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: 40, line: 280 },
    indent: options.indent ? { left: convertInchesToTwip(0.4) } : undefined,
    children: [createThaiTextRun(text, { size: 32, bold: options.bold })],
  });
}

/**
 * ============================================================
 * [จุดแก้ไขการ TAB ในไฟล์ Word: exporter.ts]
 * ============================================================
 * คุณครูสามารถปรับเปลี่ยนระยะ Tab ของบันทึกหลังสอน (ข้อ 11) ได้ตรงนี้:
 * - firstTabInches: ระยะ [TAB] ด้านหน้าบรรทัด (เช่น 0.4 นิ้ว หรือ 0.5 นิ้ว)
 * - secondTabInches: ตำแหน่ง [TAB] ตัวที่สอง กลางบรรทัด (เช่น ตรง "คิดเป็นร้อยละ")
 * ============================================================
 */
export const SECTION_11_TAB_CONFIG = {
  firstTabInches: 0.4,   // [แก้ระยะ Tab หน้าบรรทัด Word ที่นี่] ค่าเริ่มต้น 0.4 นิ้ว (ประมาณ 1 Tab)
  secondTabInches: 4.2,  // [แก้ตำแหน่ง Tab ตัวที่สอง Word ที่นี่] ค่าเริ่มต้น 4.2 นิ้ว (ตรงข้อความ "คิดเป็นร้อยละ")
};

function createSection11TabParagraph(text: string, hasSecondTab = false): Paragraph {
  return new Paragraph({
    spacing: { before: 30, after: 30, line: 280 },
    indent: { left: convertInchesToTwip(SECTION_11_TAB_CONFIG.firstTabInches) },
    tabStops: hasSecondTab ? [
      { type: TabStopType.LEFT, position: convertInchesToTwip(SECTION_11_TAB_CONFIG.secondTabInches) },
    ] : undefined,
    children: [
      new TextRun({
        text,
        font: FONT_FAMILY,
        size: 32, // 16pt
      }),
    ],
  });
}

/**
 * แยกข้อความหลายบรรทัดเป็น Paragraphs พร้อม Indent
 */
function createMultiLineParagraphs(text: string, options: { indent?: boolean } = {}): Paragraph[] {
  if (!text) return [createBodyParagraph('-', options)];
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return [createBodyParagraph('-', options)];
  return lines.map(line => createBodyParagraph(line, options));
}

/**
 * จัดรูปแบบกิจกรรมการเรียนรู้ (ข้อ 7) ใน Word:
 * - ขั้นการสอน: [Tab] 0.4 นิ้ว + ตัวหนา (Bold)
 * - กิจกรรมย่อย: [Tab][Tab] 0.8 นิ้ว + ตัวปกติ (Regular)
 */
function createActivitiesDocxParagraphs(text: string): Paragraph[] {
  if (!text) return [createBodyParagraph('-', { indent: true })];
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return [createBodyParagraph('-', { indent: true })];

  return lines.map(line => {
    const cleanLine = line.replace(/^[\t\s#*-]+/, '').replace(/[*_]+$/, '').trim();
    // ตรวจจับขั้นหลัก เช่น "1. ขั้น...", "2. ขั้น...", "3. ขั้น..."
    if (/^[1-9]\.\s*ขั้น/.test(cleanLine) || /^[1-9]\.\s+[^\d]/.test(cleanLine)) {
      return new Paragraph({
        spacing: { before: 180, after: 60, line: 280 },
        indent: { left: 0 },
        children: [
          new TextRun({
            text: cleanLine,
            font: FONT_FAMILY,
            size: 32,
            bold: true,
          }),
        ],
      });
    } else if (/^[1-9]\.[0-9]+/.test(cleanLine)) {
      // ข้อย่อย เช่น "1.1", "2.1", "3.2"
      return new Paragraph({
        spacing: { before: 40, after: 40, line: 280 },
        indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.25) },
        children: [
          new TextRun({
            text: cleanLine,
            font: FONT_FAMILY,
            size: 32,
            bold: false,
          }),
        ],
      });
    } else {
      // บรรทัดอธิบายทั่วไป
      return new Paragraph({
        spacing: { before: 40, after: 40, line: 280 },
        indent: { left: convertInchesToTwip(0.5) },
        children: [
          new TextRun({
            text: cleanLine,
            font: FONT_FAMILY,
            size: 32,
            bold: false,
          }),
        ],
      });
    }
  });
}

/**
 * ตรวจสอบว่าข้อความว่างหรือมีเฉพาะจุดไข่ปลา/ขีดกลางหรือไม่
 */
function isBlankOrDots(val?: string | null): boolean {
  const s = cleanThaiText(val || '');
  return !s || /^[\s.…\-_–—]+$/.test(s);
}

/**
 * Helper กลางรวมจุดประสงค์การเรียนรู้ทุกด้าน (K -> P -> A) เป็นรายการเรียงข้อต่อเนื่อง 1., 2., 3.
 * พร้อมต่อท้ายด้วยวงเล็บตัวย่อด้าน (K), (P), (A) และป้องกันวงเล็บซ้ำ
 */
export function formatCombinedLearningObjectives(data: LessonPlanData): string[] {
  type DomainTag = 'K' | 'P' | 'A';
  const buckets: Array<{ raw: string; tag: DomainTag }> = [
    { raw: data.k_objective || '', tag: 'K' },
    { raw: data.p_objective || '', tag: 'P' },
    { raw: data.a_objective || '', tag: 'A' },
  ];

  const onlyKPopulated =
    !isBlankOrDots(data.k_objective) &&
    isBlankOrDots(data.p_objective) &&
    isBlankOrDots(data.a_objective);

  const pureDomainHeaderRe =
    /^(?:ด้านความรู้|ความรู้|ด้านทักษะ(?:และ)?กระบวนการ|ทักษะ(?:และ)?กระบวนการ|ด้านทักษะ|ด้านคุณลักษณะ(?:อันพึงประสงค์)?|คุณลักษณะ(?:อันพึงประสงค์)?|ด้านเจตคติ|เจตคติ)(?:\s*\(\s*[KPA]\s*\))?\s*[:：\-]?$|^[KPA]\s*[:：]$/i;

  const inlineDomainPrefixRe =
    /^(?:(?:ด้านความรู้|ความรู้|ด้านทักษะ(?:และ)?กระบวนการ|ทักษะ(?:และ)?กระบวนการ|ด้านทักษะ|ด้านคุณลักษณะ(?:อันพึงประสงค์)?|คุณลักษณะ(?:อันพึงประสงค์)?|ด้านเจตคติ|เจตคติ)\s*(?:\(\s*[KPA]\s*\))?\s*[:：\-]\s*|[KPA]\s*[:：]\s*)/i;

  const items: Array<{ text: string; tag: DomainTag }> = [];

  for (const bucket of buckets) {
    if (isBlankOrDots(bucket.raw)) continue;
    const lines = String(bucket.raw)
      .split(/\r?\n/)
      .map(l => cleanThaiText(l))
      .filter(l => l.length > 0 && l !== '-');

    for (const rawLine of lines) {
      if (pureDomainHeaderRe.test(rawLine)) continue;

      let text = rawLine
        .replace(/^(?:\d+[\.\)]\s*|[-•*–—]+\s*)+/, '')
        .replace(inlineDomainPrefixRe, '')
        .replace(/^(?:\d+[\.\)]\s*|[-•*–—]+\s*)+/, '')
        .trim();

      if (!text || text === '-' || pureDomainHeaderRe.test(text)) continue;

      // ตรวจหาแท็ก (K)/(P)/(A) ท้ายประโยคที่มีอยู่เดิม แล้วลบแท็กซ้ำทั้งหมดออกก่อนต่อท้ายเพียง 1 ครั้ง
      const trailingTagMatch = text.match(/\(\s*([KPA])\s*\)\s*$/i);
      const explicitTag = trailingTagMatch ? (trailingTagMatch[1].toUpperCase() as DomainTag) : null;
      text = text.replace(/(?:\s*\(\s*[KPA]\s*\)\s*)+$/i, '').trim();

      if (!text) continue;
      const resolvedTag: DomainTag = onlyKPopulated && explicitTag ? explicitTag : bucket.tag;
      items.push({ text, tag: resolvedTag });
    }
  }

  if (items.length === 0) return ['-'];
  return items.map((item, idx) => `${idx + 1}. ${item.text} (${item.tag})`);
}

/**
 * แปลงข้อความข้อ 4 ที่ครูแก้สด (เรียงข้อ 1., 2., 3. พร้อม (K)/(P)/(A)) กลับเป็น k_objective / p_objective / a_objective
 */
export function parseCombinedLearningObjectivesToKpa(rawText: string): {
  k_objective: string;
  p_objective: string;
  a_objective: string;
} {
  const kLines: string[] = [];
  const pLines: string[] = [];
  const aLines: string[] = [];
  let lastBucket: 'K' | 'P' | 'A' = 'K';

  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map(l => cleanThaiText(l))
    .filter(l => l.length > 0 && l !== '-');

  for (const line of lines) {
    const tagMatch = line.match(/\(\s*([KPA])\s*\)\s*$/i);
    const bucket: 'K' | 'P' | 'A' = tagMatch ? (tagMatch[1].toUpperCase() as 'K' | 'P' | 'A') : lastBucket;
    lastBucket = bucket;

    const cleanBody = line
      .replace(/^(?:\d+[\.\)]\s*|[-•*–—]+\s*)+/, '')
      .replace(/(?:\s*\(\s*[KPA]\s*\)\s*)+$/i, '')
      .trim();

    if (!cleanBody) continue;
    if (bucket === 'K') kLines.push(cleanBody);
    else if (bucket === 'P') pLines.push(cleanBody);
    else aLines.push(cleanBody);
  }

  return {
    k_objective: kLines.join('\n'),
    p_objective: pLines.join('\n'),
    a_objective: aLines.join('\n'),
  };
}

/**
 * จัดเตรียมข้อความส่วนหัวแผน 5 แถว × 2 คอลัมน์ ตามรูปแบบมาตรฐาน หัวแผนจัดการเรียนรู้_2.docx
 * พร้อมป้องกันคำนำหน้าซ้ำ คำลงท้ายซ้ำ และเว้นวรรคเกินทุกช่อง
 */
export function getHeaderDisplayValues(data: LessonPlanData) {
  // 1. แถว 1 ซ้าย: รายวิชา [รหัสวิชา] [ชื่อรายวิชา]
  const rawCode = cleanThaiText(data.course_code || '')
    .replace(/^รหัสวิชา\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  let rawCourseName = cleanThaiText(data.course_name || '')
    .replace(/^(?:ชื่อ)?รายวิชา\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (isBlankOrDots(rawCourseName)) rawCourseName = '';
  const cleanCode = isBlankOrDots(rawCode) ? '' : rawCode;

  let courseCombined = '';
  if (cleanCode && rawCourseName) {
    const codeCompact = cleanCode.replace(/\s+/g, '').toLowerCase();
    const nameCompact = rawCourseName.replace(/\s+/g, '').toLowerCase();
    courseCombined = nameCompact.startsWith(codeCompact)
      ? rawCourseName
      : `${cleanCode} ${rawCourseName}`;
  } else {
    courseCombined = cleanCode || rawCourseName;
  }
  const courseValue = courseCombined || '………………………………';
  const courseText = `รายวิชา ${courseValue}`;

  // 2. แถว 1 ขวา: ชั้น[ระดับชั้น]
  const cleanGrade = cleanThaiText(data.grade || '')
    .replace(/^(?:ระดับ)?ชั้น\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const gradeValue = isBlankOrDots(cleanGrade) ? '......' : cleanGrade;
  const gradeText = `ชั้น${gradeValue}`;

  // 3. แถว 2 ซ้าย: กลุ่มสาระการเรียนรู้ [กลุ่มสาระการเรียนรู้]
  const cleanSubjectGroup = cleanThaiText(data.subject_group || data.subject || '')
    .replace(/^กลุ่มสาระ(?:การเรียนรู้)?\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const subjectGroupValue = isBlankOrDots(cleanSubjectGroup) ? '………………………………' : cleanSubjectGroup;
  const subjectText = `กลุ่มสาระการเรียนรู้ ${subjectGroupValue}`;

  // 4. แถว 2 ขวา: ภาคเรียนที่ [ภาคเรียน] ปีการศึกษา [ปีการศึกษา]
  const cleanSemester = cleanThaiText(data.semester || '')
    .replace(/^ภาคเรียน(?:ที่)?\s*[:：]?\s*/i, '')
    .trim();
  const cleanYear = cleanThaiText(data.year || data.buddhist_year || '')
    .replace(/^ปีการศึกษา\s*[:：]?\s*/i, '')
    .trim();
  const semesterValue = isBlankOrDots(cleanSemester) ? '......' : cleanSemester;
  const yearValue = isBlankOrDots(cleanYear) ? '......' : cleanYear;
  const semesterYearText = `ภาคเรียนที่ ${semesterValue} ปีการศึกษา ${yearValue}`;

  // 5. แถว 3 ซ้าย: หน่วยการเรียนรู้ที่ [หน่วยการเรียนรู้]
  const cleanUnit = cleanThaiText(data.unit || '')
    .replace(/^(?:หน่วย(?:การเรียนรู้)?(?:ที่)?\s*[:：]?\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const unitValue = isBlankOrDots(cleanUnit) ? '………………………………' : cleanUnit;
  const unitText = `หน่วยการเรียนรู้ที่ ${unitValue}`;

  // 6. แถว 3 ขวา: จำนวน [จำนวนชั่วโมงต่อหน่วย] ชั่วโมง
  const rawUnitHours = cleanThaiText(data.unit_hours || '')
    .replace(/^(?:จำนวน\s*)+/i, '')
    .replace(/(?:\s*(?:ชั่วโมง|ชม\.?))+\s*$/i, '')
    .trim();
  const unitHoursValue = isBlankOrDots(rawUnitHours) ? '......' : rawUnitHours;
  const unitHoursText = `จำนวน ${unitHoursValue} ชั่วโมง`;

  // 7. แถว 4 ซ้าย: แผนการจัดการเรียนรู้ที่ [ชื่อแผน]
  const planSource = !isBlankOrDots(data.plan_name)
    ? data.plan_name!
    : !isBlankOrDots(data.topic)
      ? `เรื่อง ${data.topic}`
      : '';
  const cleanPlan = cleanThaiText(planSource)
    .replace(/^แผน(?:การจัดการเรียนรู้|จัดการเรียนรู้)?(?:ที่)?\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const planValue = isBlankOrDots(cleanPlan) ? '………………………………' : cleanPlan;
  const planText = `แผนการจัดการเรียนรู้ที่ ${planValue}`;

  // 8. แถว 4 ขวา: จำนวน [จำนวนชั่วโมงต่อแผน] ชั่วโมง
  const rawPlanHours = cleanThaiText(data.hours_text || '')
    .replace(/^จำนวน\s*/i, '')
    .trim();
  let planHoursValue = '......';
  let hoursText = 'จำนวน ...... ชั่วโมง';
  let planHoursHasMinutes = false;
  if (!isBlankOrDots(rawPlanHours)) {
    if (/นาที/.test(rawPlanHours)) {
      planHoursHasMinutes = true;
      planHoursValue = rawPlanHours;
      hoursText = `จำนวน ${rawPlanHours}`;
    } else {
      const stripped = rawPlanHours.replace(/(?:\s*(?:ชั่วโมง|ชม\.?))+\s*$/i, '').trim();
      planHoursValue = isBlankOrDots(stripped) ? '......' : stripped;
      hoursText = `จำนวน ${planHoursValue} ชั่วโมง`;
    }
  }

  // 9. แถว 5 ซ้าย: ครูผู้สอน [ชื่อผู้สอน]
  const cleanTeacher = cleanThaiText(data.teacher_name || '')
    .replace(/^(?:ชื่อ)?(?:ครู)?ผู้สอน\s*[:：]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const teacherValue = isBlankOrDots(cleanTeacher) ? '………………………………' : cleanTeacher;
  const teacherText = `ครูผู้สอน ${teacherValue}`;

  // 10. แถว 5 ขวา: [ชื่อโรงเรียน]
  const cleanSchool = cleanThaiText(data.school || '')
    .replace(/^โรงเรียน\s*โรงเรียน/i, 'โรงเรียน')
    .replace(/\s+/g, ' ')
    .trim();
  const schoolValue = isBlankOrDots(cleanSchool) ? '………………………………' : cleanSchool;
  const schoolText = schoolValue;

  return {
    // ข้อความเต็มแต่ละเซลล์ (5 แถว × 2 คอลัมน์)
    row1Left: courseText,
    row1Right: gradeText,
    row2Left: subjectText,
    row2Right: semesterYearText,
    row3Left: unitText,
    row3Right: unitHoursText,
    row4Left: planText,
    row4Right: hoursText,
    row5Left: teacherText,
    row5Right: schoolText,

    // ค่าที่ทำความสะอาดแล้ว (ใช้กับ contenteditable บน A4 Preview)
    courseValue,
    gradeValue,
    subjectGroupValue,
    semesterValue,
    yearValue,
    unitValue,
    unitHoursValue,
    planValue,
    planHoursValue,
    planHoursHasMinutes,
    teacherValue,
    schoolValue,

    // Backward-compatible aliases
    courseText,
    gradeText,
    subjectText,
    semesterText: semesterYearText,
    semesterYearText,
    unitText,
    unitHoursText,
    planText,
    hoursText,
    teacherText,
    schoolText,
  };
}

/**
 * สร้างตารางหัวแผนการสอน 5 แถว × 2 คอลัมน์ ไร้เส้นขอบ (ความกว้างรวม 9,000 DXA)
 * คอลัมน์ซ้าย 5,400 DXA ชิดซ้าย | คอลัมน์ขวา 3,600 DXA ชิดขวา
 * ฟอนต์ TH SarabunPSK 16pt (size: 32) ผ่าน createThaiTextRun + cleanThaiText
 */
function createHeaderDocxTable(data: LessonPlanData): Table {
  const h = getHeaderDisplayValues(data);
  const COL_WIDTHS = [5400, 3600];

  const rowPairs: Array<[string, string]> = [
    [h.row1Left, h.row1Right],
    [h.row2Left, h.row2Right],
    [h.row3Left, h.row3Right],
    [h.row4Left, h.row4Right],
    [h.row5Left, h.row5Right],
  ];

  const rows = rowPairs.map(([leftText, rightText]) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: COL_WIDTHS[0], type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { before: 20, after: 20, line: 280 },
              children: [createThaiTextRun(leftText, { size: 32, bold: false })],
            }),
          ],
        }),
        new TableCell({
          width: { size: COL_WIDTHS[1], type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 20, after: 20, line: 280 },
              children: [createThaiTextRun(rightText, { size: 32, bold: false })],
            }),
          ],
        }),
      ],
    })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: COL_WIDTHS,
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows,
  });
}

/**
 * สร้าง HTML ตารางส่วนหัวแผน 5 แถว × 2 คอลัมน์ ไร้เส้นขอบ + เส้นประด้านล่าง (ใช้ร่วมกันทั้งคัดลอกหัวแผนและคัดลอกทั้งแผน)
 */
function buildHeaderHtmlFragment(data: LessonPlanData): string {
  const h = getHeaderDisplayValues(data);
  const rows: Array<[string, string]> = [
    [h.row1Left, h.row1Right],
    [h.row2Left, h.row2Right],
    [h.row3Left, h.row3Right],
    [h.row4Left, h.row4Right],
    [h.row5Left, h.row5Right],
  ];

  const trs = rows
    .map(
      ([left, right]) => `
    <tr>
      <td style="border:none; padding:2pt 0; text-align:left; font-family:'TH SarabunPSK',Sarabun,sans-serif; font-size:16pt; width:60%; vertical-align:top;">
        ${escapeHtml(left)}
      </td>
      <td style="border:none; padding:2pt 0; text-align:right; font-family:'TH SarabunPSK',Sarabun,sans-serif; font-size:16pt; width:40%; vertical-align:top;">
        ${escapeHtml(right)}
      </td>
    </tr>`
    )
    .join('');

  return `
  <h1 style="font-family:'TH SarabunPSK',Sarabun,sans-serif; font-size:18pt; font-weight:bold; text-align:center; margin:0 0 6pt 0; color:#000;">แผนจัดการเรียนรู้</h1>
  <table style="width:100%; border-collapse:collapse; border:none; margin:2pt 0 6pt 0;">
    <tbody>${trs}</tbody>
  </table>
  <p style="font-family:'TH SarabunPSK',Sarabun,sans-serif; font-size:12pt; color:#666; text-align:center; margin:4pt 0 10pt 0;">${HEADER_DIVIDER}</p>`.trim();
}

function buildHeaderPlainText(data: LessonPlanData): string {
  const h = getHeaderDisplayValues(data);
  return [
    'แผนจัดการเรียนรู้',
    `${h.row1Left}\t\t${h.row1Right}`,
    `${h.row2Left}\t\t${h.row2Right}`,
    `${h.row3Left}\t\t${h.row3Right}`,
    `${h.row4Left}\t\t${h.row4Right}`,
    `${h.row5Left}\t\t${h.row5Right}`,
    HEADER_DIVIDER,
  ].join('\n');
}

/**
 * สร้างตารางลงชื่อผู้เขียนแผน ไร้ขอบ จัดชิดขวาของเอกสาร แต่ละแถวกึ่งกลางในตาราง
 * 4 แถว:
 * 1. [..........] ไว้ใช้ในการเซ็น
 * 2. [{ชื่อผู้สอน}]
 * 3. [ตำแหน่ง {ตำแหน่งผู้สอน}]
 * 4. [{วันที่}/{เดือน}/{ปี พ.ศ.}]
 */
function createSignatureDocxTable(data: LessonPlanData): Table {
  const teacherName = data.teacher_name || '……………………………………………………';
  const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';
  const dateStr = (data.date && data.month && data.buddhist_year)
    ? `วันที่ ${data.date} / ${data.month} / ${data.buddhist_year}`
    : 'วันที่ ............ / ............ / ............';

  const SIGN_WIDTH = 4500; // DXA

  const rows = [
    new TableRow({
      children: [
        new TableCell({
          width: { size: SIGN_WIDTH, type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 140, after: 30, line: 280 },
              children: [new TextRun({ text: 'ลงชื่อ.................................................................', font: FONT_FAMILY, size: 32 })],
            }),
          ],
        }),
      ],
    }),
    new TableRow({
      children: [
        new TableCell({
          width: { size: SIGN_WIDTH, type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 30, after: 30, line: 280 },
              children: [new TextRun({ text: `( ${teacherName} )`, font: FONT_FAMILY, size: 32 })],
            }),
          ],
        }),
      ],
    }),
    new TableRow({
      children: [
        new TableCell({
          width: { size: SIGN_WIDTH, type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 30, after: 30, line: 280 },
              children: [new TextRun({ text: `ตำแหน่ง ${teacherPos}`, font: FONT_FAMILY, size: 32 })],
            }),
          ],
        }),
      ],
    }),
    new TableRow({
      children: [
        new TableCell({
          width: { size: SIGN_WIDTH, type: WidthType.DXA },
          borders: noBorders,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 30, after: 80, line: 280 },
              children: [new TextRun({ text: dateStr, font: FONT_FAMILY, size: 32 })],
            }),
          ],
        }),
      ],
    }),
  ];

  return new Table({
    width: { size: SIGN_WIDTH, type: WidthType.DXA },
    columnWidths: [SIGN_WIDTH],
    alignment: AlignmentType.RIGHT,
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows,
  });
}

/**
 * สร้างรายการ Paragraph ย่อยภายใน TableCell รองรับหลายบรรทัด (\n) ด้วย createThaiTextRun + cleanThaiText
 */
function createTableCellParagraphs(
  text: string,
  options: { bold?: boolean; size?: number; firstSpacingBefore?: number } = {}
): Paragraph[] {
  const size = options.size ?? 30;
  const bold = options.bold ?? false;
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => cleanThaiText(l))
    .filter(l => l.length > 0);
  const safeLines = lines.length > 0 ? lines : ['-'];
  return safeLines.map((line, idx) =>
    new Paragraph({
      spacing: {
        before: idx === 0 ? (options.firstSpacingBefore ?? 60) : 20,
        after: idx === safeLines.length - 1 ? 40 : 20,
        line: 260,
      },
      children: [createThaiTextRun(line, { size, bold })],
    })
  );
}

/**
 * สร้างตารางการวัดและประเมินผล 4 คอลัมน์ (ข้อ 9) ขนาด 9,000 DXA
 * ล็อก 3 แถวตามด้าน (K, P, A) ผ่าน normalizeEvaluationRows และแตกจุดประสงค์หลายบรรทัดเป็น Paragraph ย่อย
 */
function createEvaluationDocxTable(data: LessonPlanData): Table {
  const borderSpec = {
    style: BorderStyle.SINGLE,
    size: 1,
    color: '000000',
  };

  const tableBorders = {
    top: borderSpec,
    bottom: borderSpec,
    left: borderSpec,
    right: borderSpec,
    insideHorizontal: borderSpec,
    insideVertical: borderSpec,
  };

  // รวม 9,000 DXA พอดีพิมพ์ A4 (ขอบ 1 นิ้ว = 9,026 DXA)
  const COL_WIDTHS = [2700, 2100, 2100, 2100];

  const headerTitles = ['จุดประสงค์การเรียนรู้', 'วิธีการวัด', 'เครื่องมือวัด', 'เกณฑ์การวัด'];
  const headerRow = new TableRow({
    tableHeader: true,
    children: headerTitles.map((title, idx) =>
      new TableCell({
        width: { size: COL_WIDTHS[idx], type: WidthType.DXA },
        borders: tableBorders,
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60, line: 260 },
            children: [createThaiTextRun(title, { size: 32, bold: true })],
          }),
        ],
      })
    ),
  });

  const rows = normalizeEvaluationRows(data.evaluation_rows, data);

  const bodyRows: TableRow[] = rows.map(r =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: COL_WIDTHS[0], type: WidthType.DXA },
          borders: tableBorders,
          children: [
            new Paragraph({
              spacing: { before: 60, after: 20, line: 260 },
              children: [createThaiTextRun(r.dimension, { size: 30, bold: true })],
            }),
            ...createTableCellParagraphs(r.objective, { size: 30, bold: false, firstSpacingBefore: 20 }),
          ],
        }),
        new TableCell({
          width: { size: COL_WIDTHS[1], type: WidthType.DXA },
          borders: tableBorders,
          children: createTableCellParagraphs(r.method, { size: 30 }),
        }),
        new TableCell({
          width: { size: COL_WIDTHS[2], type: WidthType.DXA },
          borders: tableBorders,
          children: createTableCellParagraphs(r.tool, { size: 30 }),
        }),
        new TableCell({
          width: { size: COL_WIDTHS[3], type: WidthType.DXA },
          borders: tableBorders,
          children: createTableCellParagraphs(r.criteria, { size: 30 }),
        }),
      ],
    })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: COL_WIDTHS,
    layout: TableLayoutType.FIXED,
    borders: tableBorders,
    rows: [headerRow, ...bodyRows],
  });
}

/**
 * สร้าง Blob ของไฟล์ .docx มาตรฐาน 11 หัวข้อ (ใช้ร่วมกันระหว่างส่งออกเดี่ยวและส่งออกเป็นชุด .zip)
 */
export async function generateLessonPlanDocxBlob(data: LessonPlanData): Promise<Blob> {
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_DXA,
              height: A4_HEIGHT_DXA,
            },
            margin: {
              top: MARGIN_1_INCH_DXA,
              bottom: MARGIN_1_INCH_DXA,
              left: MARGIN_1_INCH_DXA,
              right: MARGIN_1_INCH_DXA,
            },
          },
        },
        children: [
          // ส่วนหัวแผน: คำว่า "แผนจัดการเรียนรู้" กึ่งกลาง ตัวหนา TH SarabunPSK 18pt (size: 36)
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 80, line: 300 },
            children: [createThaiTextRun('แผนจัดการเรียนรู้', { size: 36, bold: true })],
          }),

          // หัวแผนการสอน ตาราง 5 แถว × 2 คอลัมน์ ไร้ขอบ (5400 / 3600 DXA)
          createHeaderDocxTable(data),

          // เส้นคั่นประ
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 140, line: 240 },
            children: [createThaiTextRun(HEADER_DIVIDER, { size: 24, color: '888888' })],
          }),

          // 1. มาตรฐานการเรียนรู้
          createSectionTitle('1. มาตรฐานการเรียนรู้'),
          ...createMultiLineParagraphs(data.standards, { indent: true }),

          // 2. ตัวชี้วัด
          createSectionTitle('2. ตัวชี้วัด'),
          ...createMultiLineParagraphs(data.indicators, { indent: true }),

          // 3. สาระสำคัญ
          createSectionTitle('3. สาระสำคัญ'),
          ...createMultiLineParagraphs(data.concept, { indent: true }),

          // 4. จุดประสงค์การเรียนรู้ (เรียงข้อต่อเนื่อง 1., 2., 3. ต่อท้าย (K), (P), (A))
          createSectionTitle('4. จุดประสงค์การเรียนรู้'),
          ...formatCombinedLearningObjectives(data).map(line =>
            createBodyParagraph(line, { indent: true })
          ),

          // 5. สาระการเรียนรู้
          createSectionTitle('5. สาระการเรียนรู้'),
          ...createMultiLineParagraphs(data.learning_content, { indent: true }),

          // 6. สมรรถนะสำคัญของผู้เรียน
          createSectionTitle('6. สมรรถนะสำคัญของผู้เรียน'),
          ...createMultiLineParagraphs(data.competencies, { indent: true }),

          // 7. กิจกรรมการเรียนรู้ (จัดย่อหน้า Tab ตามลำดับขั้น)
          createSectionTitle(`7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${data.teaching_model})`),
          ...createActivitiesDocxParagraphs(data.activities),

          // 8. สื่อและแหล่งการเรียนรู้
          createSectionTitle('8. สื่อและแหล่งการเรียนรู้'),
          ...createMultiLineParagraphs(data.media_resources, { indent: true }),

          // 9. การวัดผลประเมินผล (ตาราง 4 คอลัมน์)
          createSectionTitle('9. การวัดผลประเมินผล'),
          createEvaluationDocxTable(data),

          // 10. กิจกรรมเสนอแนะ/งานที่มอบหมาย
          createSectionTitle('10. กิจกรรมเสนอแนะ/งานที่มอบหมาย'),
          createBodyParagraph('1. กิจกรรมเสนอแนะ:', { bold: true }),
          ...createMultiLineParagraphs(data.suggestions, { indent: true }),
          createBodyParagraph('2. งานที่มอบหมาย:', { bold: true }),
          ...createMultiLineParagraphs(data.assignments, { indent: true }),

          // 11. บันทึกหลังกระบวนการจัดการเรียนรู้
          createSectionTitle('11. บันทึกหลังกระบวนการจัดการเรียนรู้'),
          createBodyParagraph('ผลการจัดการเรียนการสอน', { bold: true }),
          createSection11TabParagraph('นักเรียนจำนวน................คน'),
          createSection11TabParagraph('ผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............', true),
          createSection11TabParagraph('ไม่ผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............', true),

          createBodyParagraph('ด้านความรู้ (K)', { bold: true }),
          createSection11TabParagraph('............................................................................................................................................................................................................'),

          createBodyParagraph('ด้านทักษะและกระบวนการ (P)', { bold: true }),
          createSection11TabParagraph('............................................................................................................................................................................................................'),

          createBodyParagraph('ด้านคุณลักษณะอันพึงประสงค์ (A)', { bold: true }),
          createSection11TabParagraph('............................................................................................................................................................................................................'),

          createBodyParagraph('ปัญหา / อุปสรรค', { bold: true }),
          createSection11TabParagraph('............................................................................................................................................................................................................'),

          createBodyParagraph('ข้อเสนอแนะ / แนวทางแก้ไข', { bold: true }),
          createSection11TabParagraph('............................................................................................................................................................................................................'),

          // ตารางลงชื่อผู้เขียนแผนจัดขวาสุด กึ่งกลาง
          createSignatureDocxTable(data),
        ],
      },
    ],
  });

  return await Packer.toBlob(doc);
}

/** Alias สำหรับความเข้ากันได้ตามสเปค */
export const buildLessonPlanDocxBlob = generateLessonPlanDocxBlob;

/**
 * ดาวน์โหลดไฟล์ .docx มาตรฐาน 11 หัวข้อ
 */
export async function exportToDocx(data: LessonPlanData, customFilename?: string): Promise<void> {
  const blob = await generateLessonPlanDocxBlob(data);
  const defaultName = `แผนจัดการเรียนรู้_${(data.topic || 'บทเรียน').replace(/\s+/g, '_')}_${data.grade}`;
  const rawName = (customFilename && customFilename.trim()) ? customFilename.trim() : defaultName;
  const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_').replace(/\.docx$/i, '').substring(0, 120) || 'แผนจัดการเรียนรู้';
  saveAs(blob, `${safeName}.docx`);
}

function formatCellMultilineHtml(text: string): string {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => cleanThaiText(l))
    .filter(l => l.length > 0);
  if (lines.length === 0) return '<p style="margin:2pt 0; font-family:\'TH SarabunPSK\',Sarabun; font-size:16pt;">-</p>';
  return lines
    .map(line => `<p style="margin:2pt 0; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">${escapeHtml(line)}</p>`)
    .join('');
}

/**
 * ฟังก์ชันสร้าง Rich-Text Table เป็น HTML (ล็อก 3 แถว K, P, A + รองรับจุดประสงค์หลายบรรทัด)
 */
function buildEvaluationHtmlTable(data: LessonPlanData): string {
  const rows = normalizeEvaluationRows(data.evaluation_rows, data);

  let trs = '';
  rows.forEach(r => {
    trs += `
      <tr>
        <td style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; vertical-align:top; width:30%;">
          <p style="margin:0 0 2pt 0; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;"><strong>${escapeHtml(r.dimension)}</strong></p>
          ${formatCellMultilineHtml(r.objective)}
        </td>
        <td style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; vertical-align:top; width:24%;">
          ${formatCellMultilineHtml(r.method)}
        </td>
        <td style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; vertical-align:top; width:24%;">
          ${formatCellMultilineHtml(r.tool)}
        </td>
        <td style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; vertical-align:top; width:22%;">
          ${formatCellMultilineHtml(r.criteria)}
        </td>
      </tr>
    `;
  });

  return `
    <table border="1" style="border-collapse:collapse; width:100%; border:1px solid #000; margin:12px 0;">
      <thead>
        <tr style="background-color:#f1f5f9;">
          <th style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-align:center; width:30%;">จุดประสงค์การเรียนรู้</th>
          <th style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-align:center; width:24%;">วิธีการวัด</th>
          <th style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-align:center; width:24%;">เครื่องมือวัด</th>
          <th style="border:1px solid #000; padding:6px 8px; font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-align:center; width:22%;">เกณฑ์การวัด</th>
        </tr>
      </thead>
      <tbody>
        ${trs}
      </tbody>
    </table>
  `;
}

/**
 * แปลงกิจกรรมการเรียนรู้เป็น HTML ที่มี Indent และตัวหนาสำหรับ Word
 */
function formatActivitiesHtml(text: string): string {
  if (!text) return '<p style="padding-left: 24pt;">-</p>';
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

  return lines.map(line => {
    const rawClean = line.replace(/^[\t\s#*-]+/, '').replace(/[*_]+$/, '').trim();
    const clean = escapeHtml(rawClean);
    if (/^[1-9]\.\s*ขั้น/.test(rawClean) || /^[1-9]\.\s+[^\d]/.test(rawClean)) {
      return `<p style="margin: 8pt 0 2pt 0; padding-left: 0; font-weight: bold; font-family: 'TH SarabunPSK', Sarabun; font-size: 16pt;">${clean}</p>`;
    } else if (/^[1-9]\.[0-9]+/.test(rawClean)) {
      return `<p style="margin: 2pt 0; padding-left: 24pt; font-family: 'TH SarabunPSK', Sarabun; font-size: 16pt;">${clean}</p>`;
    } else {
      return `<p style="margin: 2pt 0; padding-left: 24pt; font-family: 'TH SarabunPSK', Sarabun; font-size: 16pt;">${clean}</p>`;
    }
  }).join('\n');
}

/**
 * จัดรูปแบบกิจกรรมการเรียนรู้สำหรับ Plain Text (Tab สำหรับขั้น และ Tab Tab สำหรับกิจกรรมย่อย)
 */
function formatActivitiesPlainText(text: string): string {
  if (!text) return '-';
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

  return lines.map(line => {
    const clean = line.replace(/^[\t\s#*-]+/, '').replace(/[*_]+$/, '').trim();
    if (/^[1-9]\.\s*ขั้น/.test(clean) || /^[1-9]\.\s+[^\d]/.test(clean)) {
      return clean;
    } else if (/^[1-9]\.[0-9]+/.test(clean)) {
      return `\t${clean}`;
    } else {
      return `\t${clean}`;
    }
  }).join('\n');
}

export function buildFullPlanHtml(data: LessonPlanData): string {
  const teacherName = !isBlankOrDots(data.teacher_name) ? cleanThaiText(data.teacher_name!) : '………………………………';
  const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';
  const formatText = (t: string) => escapeHtml(t).replace(/\n/g, '<br/>');

  const signDateStr = (data.date && data.month && data.buddhist_year)
    ? `วันที่ ${escapeHtml(data.date)} / ${escapeHtml(data.month)} / ${escapeHtml(data.buddhist_year)}`
    : 'วันที่ ............ / ............ / ............';

  const combinedObjectivesHtml = formatCombinedLearningObjectives(data)
    .map(line => `<p style="padding-left: 24pt; margin: 2pt 0;">${escapeHtml(line)}</p>`)
    .join('\n  ');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body, p, div, td, th { font-family: 'TH SarabunPSK', 'Sarabun', sans-serif; font-size: 16pt; line-height: 1.4; color: #000; }
  h1 { font-size: 18pt; font-weight: bold; text-align: center; margin: 0 0 6pt 0; }
  h2 { font-size: 16pt; font-weight: bold; margin: 12pt 0 4pt 0; }
  .center { text-align: center; }
  .divider { color: #888; text-align: center; margin: 6pt 0 12pt 0; }
  table { border-collapse: collapse; width: 100%; font-size: 16pt; }
</style>
</head>
<body>
  ${buildHeaderHtmlFragment(data)}

  <h2>1. มาตรฐานการเรียนรู้</h2>
  <p style="text-indent: 24pt;">${formatText(data.standards)}</p>

  <h2>2. ตัวชี้วัด</h2>
  <p style="text-indent: 24pt;">${formatText(data.indicators)}</p>

  <h2>3. สาระสำคัญ</h2>
  <p style="text-indent: 24pt;">${formatText(data.concept)}</p>

  <h2>4. จุดประสงค์การเรียนรู้</h2>
  ${combinedObjectivesHtml}

  <h2>5. สาระการเรียนรู้</h2>
  <p style="text-indent: 24pt;">${formatText(data.learning_content)}</p>

  <h2>6. สมรรถนะสำคัญของผู้เรียน</h2>
  <p style="text-indent: 24pt;">${formatText(data.competencies)}</p>

  <h2>7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${escapeHtml(data.teaching_model)})</h2>
  ${formatActivitiesHtml(data.activities)}

  <h2>8. สื่อและแหล่งการเรียนรู้</h2>
  <p style="text-indent: 24pt;">${formatText(data.media_resources)}</p>

  <h2>9. การวัดผลประเมินผล</h2>
  ${buildEvaluationHtmlTable(data)}

  <h2>10. กิจกรรมเสนอแนะ/งานที่มอบหมาย</h2>
  <p><strong>1. กิจกรรมเสนอแนะ</strong></p>
  <p style="text-indent: 24pt;">${formatText(data.suggestions)}</p>
  <p><strong>2. งานที่มอบหมาย</strong></p>
  <p style="text-indent: 24pt;">${formatText(data.assignments)}</p>

  <h2>11. บันทึกหลังกระบวนการจัดการเรียนรู้</h2>
  <p><strong>ผลการจัดการเรียนการสอน</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">นักเรียนจำนวน................คน</p>
  <p style="text-indent: 24pt; margin: 2pt 0;">ผ่านจุดประสงค์การเรียนรู้................คน&emsp;&emsp;&emsp;&emsp;คิดเป็นร้อยละ...............</p>
  <p style="text-indent: 24pt; margin: 2pt 0;">ไม่ผ่านจุดประสงค์การเรียนรู้................คน&emsp;&emsp;&emsp;&emsp;คิดเป็นร้อยละ...............</p>

  <p><strong>ด้านความรู้ (K)</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">............................................................................................................................................................................................................</p>

  <p><strong>ด้านทักษะและกระบวนการ (P)</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">............................................................................................................................................................................................................</p>

  <p><strong>ด้านคุณลักษณะอันพึงประสงค์ (A)</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">............................................................................................................................................................................................................</p>

  <p><strong>ปัญหา / อุปสรรค</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">............................................................................................................................................................................................................</p>

  <p><strong>ข้อเสนอแนะ / แนวทางแก้ไข</strong></p>
  <p style="text-indent: 24pt; margin: 2pt 0;">............................................................................................................................................................................................................</p>

  <!-- ตารางลงชื่อผู้เขียนแผน 4 แถว จัดกึ่งกลาง ชิดขวาสุด ไร้เส้น -->
  <table style="width:340px; margin-left:auto; margin-right:0; border:none; border-collapse:collapse; text-align:center; margin-top:20pt;">
    <tr>
      <td style="border:none; padding:3pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">
        ลงชื่อ.................................................................
      </td>
    </tr>
    <tr>
      <td style="border:none; padding:3pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">
        ( ${escapeHtml(teacherName)} )
      </td>
    </tr>
    <tr>
      <td style="border:none; padding:3pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">
        ตำแหน่ง ${escapeHtml(teacherPos)}
      </td>
    </tr>
    <tr>
      <td style="border:none; padding:3pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">
        ${signDateStr}
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

/**
 * สร้าง Plain Text ทั้งแผนสำหรับ Clipboard สำรอง
 */
export function buildFullPlanPlainText(data: LessonPlanData): string {
  const teacherName = !isBlankOrDots(data.teacher_name) ? cleanThaiText(data.teacher_name!) : '………………………………';
  const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';

  const signDateStr = (data.date && data.month && data.buddhist_year)
    ? `วันที่ ${data.date} / ${data.month} / ${data.buddhist_year}`
    : 'วันที่ ............ / ............ / ............';

  const normalizedEvalRows = normalizeEvaluationRows(data.evaluation_rows, data);
  let evalText = '9. การวัดผลประเมินผล:\n';
  normalizedEvalRows.forEach(r => {
    const objLines = r.objective.split(/\r?\n/).map(l => `\t${l.trim()}`).join('\n');
    evalText += `[${r.dimension}]\n${objLines}\n\tวิธีวัด: ${r.method} | เครื่องมือ: ${r.tool} | เกณฑ์: ${r.criteria}\n`;
  });

  const combinedObjectivesText = formatCombinedLearningObjectives(data).join('\n');

  return `${buildHeaderPlainText(data)}

1. มาตรฐานการเรียนรู้:
${data.standards}

2. ตัวชี้วัด:
${data.indicators}

3. สาระสำคัญ:
${data.concept}

4. จุดประสงค์การเรียนรู้:
${combinedObjectivesText}

5. สาระการเรียนรู้:
${data.learning_content}

6. สมรรถนะสำคัญของผู้เรียน:
${data.competencies}

7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${data.teaching_model}):
${formatActivitiesPlainText(data.activities)}

8. สื่อและแหล่งการเรียนรู้:
${data.media_resources}

${evalText}
10. กิจกรรมเสนอแนะ/งานที่มอบหมาย:
1. กิจกรรมเสนอแนะ:
${data.suggestions}
2. งานที่มอบหมาย:
${data.assignments}

11. บันทึกหลังกระบวนการจัดการเรียนรู้:
ผลการจัดการเรียนการสอน
\tนักเรียนจำนวน................คน
\tผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............
\tไม่ผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............

ด้านความรู้ (K)
\t............................................................................................................................................................................................................
ด้านทักษะและกระบวนการ (P)
\t............................................................................................................................................................................................................
ด้านคุณลักษณะอันพึงประสงค์ (A)
\t............................................................................................................................................................................................................

ปัญหา / อุปสรรค
\t............................................................................................................................................................................................................
ข้อเสนอแนะ / แนวทางแก้ไข
\t............................................................................................................................................................................................................

\t\t\t\tลงชื่อ.................................................................
\t\t\t\t( ${teacherName} )
\t\t\t\tตำแหน่ง ${teacherPos}
\t\t\t\t${signDateStr}
`;
}

/**
 * คัดลอก Rich-Text ลง Clipboard (Word วางแล้วตารางและฟอนต์ไม่แตก)
 */
export async function copyRichText(html: string, plainText: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      const blobHtml = new Blob([html], { type: 'text/html' });
      const blobText = new Blob([plainText], { type: 'text/plain' });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blobHtml,
          'text/plain': blobText,
        }),
      ]);
      return true;
    }
  } catch (_e) {
    // fallback
  }

  try {
    await navigator.clipboard.writeText(plainText);
    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * ดึงข้อมูลเฉพาะหัวข้อสำหรับปุ่ม "คัดลอกหัวข้อนี้"
 */
export function getSectionCopyContent(secNumber: number, data: LessonPlanData): { html: string; text: string } {
  const formatText = (t: string) => escapeHtml(t).replace(/\n/g, '<br/>');

  switch (secNumber) {
    case 0:
      return {
        html: buildHeaderHtmlFragment(data),
        text: buildHeaderPlainText(data),
      };
    case 1:
      return {
        html: `<h3>1. มาตรฐานการเรียนรู้</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.standards)}</p>`,
        text: `1. มาตรฐานการเรียนรู้\n${data.standards}`,
      };
    case 2:
      return {
        html: `<h3>2. ตัวชี้วัด</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.indicators)}</p>`,
        text: `2. ตัวชี้วัด\n${data.indicators}`,
      };
    case 3:
      return {
        html: `<h3>3. สาระสำคัญ</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.concept)}</p>`,
        text: `3. สาระสำคัญ\n${data.concept}`,
      };
    case 4: {
      const lines = formatCombinedLearningObjectives(data);
      const htmlLines = lines
        .map(l => `<p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; padding-left:24pt; margin:2pt 0;">${escapeHtml(l)}</p>`)
        .join('');
      return {
        html: `<h3 style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; font-weight:bold;">4. จุดประสงค์การเรียนรู้</h3>${htmlLines}`,
        text: `4. จุดประสงค์การเรียนรู้\n${lines.join('\n')}`,
      };
    }
    case 5:
      return {
        html: `<h3>5. สาระการเรียนรู้</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.learning_content)}</p>`,
        text: `5. สาระการเรียนรู้\n${data.learning_content}`,
      };
    case 6:
      return {
        html: `<h3>6. สมรรถนะสำคัญของผู้เรียน</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.competencies)}</p>`,
        text: `6. สมรรถนะสำคัญของผู้เรียน\n${data.competencies}`,
      };
    case 7:
      return {
        html: `<h3>7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${escapeHtml(data.teaching_model)})</h3>${formatActivitiesHtml(data.activities)}`,
        text: `7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${data.teaching_model})\n${formatActivitiesPlainText(data.activities)}`,
      };
    case 8:
      return {
        html: `<h3>8. สื่อและแหล่งการเรียนรู้</h3><p style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; text-indent:24pt;">${formatText(data.media_resources)}</p>`,
        text: `8. สื่อและแหล่งการเรียนรู้\n${data.media_resources}`,
      };
    case 9: {
      const normalizedRows = normalizeEvaluationRows(data.evaluation_rows, data);
      const plain = normalizedRows
        .map(r => {
          const objLines = r.objective.split(/\r?\n/).map(l => `\t${l.trim()}`).join('\n');
          return `[${r.dimension}]\n${objLines}\n\tวิธีวัด: ${r.method} | เครื่องมือ: ${r.tool} | เกณฑ์: ${r.criteria}`;
        })
        .join('\n');
      return {
        html: `<h3 style="font-family:'TH SarabunPSK',Sarabun; font-size:16pt; font-weight:bold;">9. การวัดผลประเมินผล</h3>${buildEvaluationHtmlTable(data)}`,
        text: `9. การวัดผลประเมินผล\n${plain}`,
      };
    }
    case 10:
      return {
        html: `
          <h3>10. กิจกรรมเสนอแนะ/งานที่มอบหมาย</h3>
          <p><strong>1. กิจกรรมเสนอแนะ:</strong><br/><span style="padding-left:24pt; display:inline-block;">${formatText(data.suggestions)}</span></p>
          <p><strong>2. งานที่มอบหมาย:</strong><br/><span style="padding-left:24pt; display:inline-block;">${formatText(data.assignments)}</span></p>
        `,
        text: `10. กิจกรรมเสนอแนะ/งานที่มอบหมาย\n1. กิจกรรมเสนอแนะ: ${data.suggestions}\n2. งานที่มอบหมาย: ${data.assignments}`,
      };
    case 11:
      const teacherName = data.teacher_name || '……………………………………………………';
      const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';
      const signDateStr = (data.date && data.month && data.buddhist_year)
        ? `วันที่ ${escapeHtml(data.date)} / ${escapeHtml(data.month)} / ${escapeHtml(data.buddhist_year)}`
        : 'วันที่ ............ / ............ / ............';
      return {
        html: `
          <h3>11. บันทึกหลังกระบวนการจัดการเรียนรู้</h3>
          <p><strong>ผลการจัดการเรียนการสอน</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">นักเรียนจำนวน................คน</p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">ผ่านจุดประสงค์การเรียนรู้................คน&emsp;&emsp;&emsp;&emsp;คิดเป็นร้อยละ...............</p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">ไม่ผ่านจุดประสงค์การเรียนรู้................คน&emsp;&emsp;&emsp;&emsp;คิดเป็นร้อยละ...............</p>

          <p><strong>ด้านความรู้ (K)</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">............................................................................................................................................................................................................</p>

          <p><strong>ด้านทักษะและกระบวนการ (P)</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">............................................................................................................................................................................................................</p>

          <p><strong>ด้านคุณลักษณะอันพึงประสงค์ (A)</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">............................................................................................................................................................................................................</p>

          <p><strong>ปัญหา / อุปสรรค</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">............................................................................................................................................................................................................</p>

          <p><strong>ข้อเสนอแนะ / แนวทางแก้ไข</strong></p>
          <p style="text-indent:24pt; font-size:16pt; margin:2pt 0;">............................................................................................................................................................................................................</p>
          <table style="width:340px; margin-left:auto; margin-right:0; border:none; border-collapse:collapse; text-align:center; margin-top:16pt;">
            <tr><td style="border:none; padding:2pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">ลงชื่อ.................................................................</td></tr>
            <tr><td style="border:none; padding:2pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">( ${escapeHtml(teacherName)} )</td></tr>
            <tr><td style="border:none; padding:2pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">ตำแหน่ง ${escapeHtml(teacherPos)}</td></tr>
            <tr><td style="border:none; padding:2pt 0; text-align:center; font-family:'TH SarabunPSK',Sarabun; font-size:16pt;">${signDateStr}</td></tr>
          </table>
        `,
        text: `11. บันทึกหลังกระบวนการจัดการเรียนรู้\nผลการจัดการเรียนการสอน\n\tนักเรียนจำนวน................คน\n\tผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............\n\tไม่ผ่านจุดประสงค์การเรียนรู้................คน\tคิดเป็นร้อยละ...............\n\nด้านความรู้ (K)\n\t............................................................................................................................................................................................................\nด้านทักษะและกระบวนการ (P)\n\t............................................................................................................................................................................................................\nด้านคุณลักษณะอันพึงประสงค์ (A)\n\t............................................................................................................................................................................................................\n\nปัญหา / อุปสรรค\n\t............................................................................................................................................................................................................\nข้อเสนอแนะ / แนวทางแก้ไข\n\t............................................................................................................................................................................................................\n\n\t\t\t\tลงชื่อ.................................................................\n\t\t\t\t( ${teacherName} )\n\t\t\t\tตำแหน่ง ${teacherPos}\n\t\t\t\t${signDateStr}`,
      };
    default:
      return { html: '', text: '' };
  }
}

function escapeHtml(text: string): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

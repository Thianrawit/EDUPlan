/**
 * EduPlan AI — Course Structure (.docx) Dual-Mode Parser
 * ============================================================
 * ชั้นที่ 1: Zero-Token DOM Parser (แกะตารางแผนรายสัปดาห์ 8 คอลัมน์ + ยุบรวมแผน (ต่อ))
 * ชั้นที่ 2: AI Smart Extractor Fallback (BYOK โหมดด่วนเท่านั้น + ประหยัด Token สูงสุด)
 * ============================================================
 */

import {
  loadCurriculum,
  findStandardByCode,
  enrichStandardsString,
  type CurriculumData,
} from './curriculum';
import { callGeminiByokFastOnly, sanitizeJsonString } from './gemini';
import { STRICT_KPA_RULES } from './templates';
import type { LessonPlanData } from './types';

export interface ExtractedPlanItem {
  id: string;
  planNumber: number; // ลำดับแผน เช่น 1, 2, 3...
  weekLabel: string; // เช่น "สัปดาห์ที่ 2-3" หรือ "สัปดาห์ที่ 1"
  unit: string; // หน่วยการเรียนรู้
  unitHours: string; // จำนวนชั่วโมงต่อหน่วยการเรียนรู้ (เช่น "6" หรือ "......")
  topic: string; // ชื่อแผน / เรื่อง
  hours: number; // จำนวนชั่วโมง (คำนวณจากจำนวนสัปดาห์/คาบ)
  standards: string; // มาตรฐานการเรียนรู้
  indicators: string; // ตัวชี้วัด เช่น "ว 4.2 ม.2/4"
  k_objective: string; // ด้านความรู้ (K)
  p_objective: string; // ด้านทักษะกระบวนการ (P)
  a_objective: string; // ด้านคุณลักษณะอันพึงประสงค์ (A)
  key_concepts: string; // หัวข้อ / สาระสำคัญ
  teaching_method: string; // วิธีจัดการเรียนรู้
  media_resources: string; // สื่อ / แหล่งเรียนรู้
  evaluation_method: string; // วิธีการวัดและประเมินผล
  selected: boolean; // ค่าเริ่มต้น = true (ติ๊กเลือกทั้งหมด)
  status: 'idle' | 'queued' | 'generating' | 'completed' | 'error';
  generatedPlan?: LessonPlanData;
  errorMessage?: string;
}

export interface CourseStructureBatchJob {
  jobId: string;
  fileName: string;
  subjectGroup: string; // กลุ่มสาระการเรียนรู้
  courseCode: string; // รหัสวิชา เช่น "ว22101"
  courseName: string; // ชื่อรายวิชา เช่น "ออกแบบฯ"
  grade: string; // ระดับชั้น เช่น "ม.2"
  totalHours: string; // จำนวนชั่วโมงรวม
  semester: string; // ภาคเรียน
  academicYear: string; // ปีการศึกษา
  teacherName: string; // ชื่อผู้สอน
  teacherPosition: string; // ตำแหน่งผู้สอน
  schoolName: string; // ชื่อโรงเรียน
  teachingDate: string; // วันที่สอน (ค่าเริ่มต้น "………………………………")
  parseSource: 'template-match' | 'ai-fallback';
  plans: ExtractedPlanItem[];
  notificationDismissed?: boolean; // บันทึกสถานะการกดปิด Floating Status Bar ถาวร
  lastFinishedAt?: number; // เวลาที่คิวสร้างแผนเสร็จสิ้นล่าสุด
}

export interface SavedHeaderDefaults {
  schoolName: string;
  teacherName: string;
  teacherPosition: string;
  semester: string;
  academicYear: string;
}

/**
 * ดึงค่าเริ่มต้นส่วนหัวที่ผู้ใช้เคยกรอกค้างไว้จาก LocalStorage ของระบบสร้างแผนเดิม
 */
export function getSavedHeaderDefaults(): SavedHeaderDefaults {
  const currentBuddhistYear = String(new Date().getFullYear() + 543);
  const defaults: SavedHeaderDefaults = {
    schoolName: '……………………………………………',
    teacherName: '',
    teacherPosition: 'ครู',
    semester: '1',
    academicYear: currentBuddhistYear,
  };

  try {
    const rawDraft = localStorage.getItem('eduplan_ai_draft');
    if (rawDraft) {
      const draft = JSON.parse(rawDraft);
      if (draft?.school && String(draft.school).trim()) {
        defaults.schoolName = String(draft.school).trim();
      }
      if (draft?.teacherName && String(draft.teacherName).trim()) {
        defaults.teacherName = String(draft.teacherName).trim();
      }
      if (draft?.teacherPosition && String(draft.teacherPosition).trim()) {
        defaults.teacherPosition = String(draft.teacherPosition).trim();
      }
      if (draft?.semester && String(draft.semester).trim()) {
        defaults.semester = String(draft.semester).trim();
      }
      if (draft?.academicYear && String(draft.academicYear).trim()) {
        defaults.academicYear = String(draft.academicYear).trim();
      }
    }
  } catch {
    // ignore
  }

  try {
    const rawLt = localStorage.getItem('eduplan_longterm_draft');
    if (rawLt) {
      const lt = JSON.parse(rawLt);
      const inp = lt?.inputs;
      if (!defaults.teacherName && inp?.teacherName && String(inp.teacherName).trim()) {
        defaults.teacherName = String(inp.teacherName).trim();
      }
      if (inp?.semester && String(inp.semester).trim()) {
        defaults.semester = String(inp.semester).trim();
      }
      if (inp?.academicYear && String(inp.academicYear).trim()) {
        defaults.academicYear = String(inp.academicYear).trim();
      }
    }
  } catch {
    // ignore
  }

  return defaults;
}

function makeId(prefix = 'plan'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * อ่านข้อความจาก Element โดยรักษาการขึ้นบรรทัดใหม่ของ <p>, <br>, <li>
 */
function extractCellLines(el: Element | null | undefined): string[] {
  if (!el) return [];
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  clone.querySelectorAll('p, div, li, tr').forEach(block => {
    block.append('\n');
  });
  const raw = (clone.textContent || '').replace(/\u00A0/g, ' ');
  return raw
    .split(/\r?\n/)
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function extractCellText(el: Element | null | undefined): string {
  return extractCellLines(el).join('\n');
}

/**
 * รวมข้อความ 2 ส่วนโดยตัดบรรทัดที่ซ้ำกันออกอย่างเป็นระเบียบ
 */
function mergeUniqueMultiline(a: string, b: string): string {
  const linesA = (a || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && l !== '-');
  const linesB = (b || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && l !== '-');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of [...linesA, ...linesB]) {
    const norm = line.replace(/\s+/g, ' ').toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(line);
    }
  }
  return out.join('\n');
}

/**
 * แยกข้อความในช่องจุดประสงค์การเรียนรู้ K:, P:, A: (รองรับทั้งอยู่บรรทัดเดียวกัน, คั่นด้วย |, แยกหลายบรรทัด และแบบมีวงเล็บ [...])
 */
export function splitKpaObjectives(raw: string): { k: string; p: string; a: string } {
  const text = (raw || '').replace(/\u00A0/g, ' ').trim();
  if (!text || text === '-') return { k: '', p: '', a: '' };

  const kLabel = '(?:ด้านความรู้\\s*\\(\\s*K\\s*\\)|ความรู้\\s*\\(\\s*K\\s*\\))\\s*[:：\\-]?|(?:(?<![A-Za-z0-9])K\\s*[:：])';
  const pLabel =
    '(?:ด้านทักษะ(?:และ)?กระบวนการ\\s*\\(\\s*P\\s*\\)|ทักษะ(?:และ)?กระบวนการ\\s*\\(\\s*P\\s*\\)|ด้านทักษะ\\s*\\(\\s*P\\s*\\))\\s*[:：\\-]?|(?:(?<![A-Za-z0-9])P\\s*[:：])';
  const aLabel =
    '(?:ด้านคุณลักษณะ(?:อันพึงประสงค์)?\\s*\\(\\s*A\\s*\\)|คุณลักษณะ(?:อันพึงประสงค์)?\\s*\\(\\s*A\\s*\\))\\s*[:：\\-]?|(?:(?<![A-Za-z0-9])A\\s*[:：])';

  const markerRegex = new RegExp(
    `(?:^|[\\s|;•\\[\\]\\n\\r]+|(?<=[ก-๛]))(?:(?:\\d+[\\.\\)]\\s*)|(?:[-•*–—]+\\s*))?(?:(${kLabel})|(${pLabel})|(${aLabel}))\\s*`,
    'gi',
  );

  const matches: { bucket: 'k' | 'p' | 'a'; index: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(text)) !== null) {
    const bucket: 'k' | 'p' | 'a' = m[1] ? 'k' : m[2] ? 'p' : 'a';
    matches.push({ bucket, index: m.index, end: m.index + m[0].length });
  }

  if (matches.length === 0) {
    return { k: text, p: '', a: '' };
  }

  const buckets: Record<'k' | 'p' | 'a', string[]> = { k: [], p: [], a: [] };
  const lead = text
    .slice(0, matches[0].index)
    .replace(/^[\s\[|;•\-–—]+|[\s\]|;•\-–—]+$/g, '')
    .trim();
  if (lead) buckets.k.push(lead);

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextIdx = i + 1 < matches.length ? matches[i + 1].index : text.length;
    let chunk = text.slice(cur.end, nextIdx).trim();
    if (i === matches.length - 1 && text.startsWith('[') && chunk.endsWith(']')) {
      chunk = chunk.slice(0, -1).trim();
    }
    chunk = chunk.replace(/^[\s|;]+|[\s|;]+$/g, '').trim();
    if (chunk) buckets[cur.bucket].push(chunk);
  }

  return {
    k: buckets.k.join('\n').trim(),
    p: buckets.p.join('\n').trim(),
    a: buckets.a.join('\n').trim(),
  };
}

/**
 * แยกหน่วยการเรียนรู้และชื่อเรื่องออกจากคอลัมน์ "หน่วยการเรียนรู้/เรื่อง"
 */
function splitUnitAndTopic(
  rawCell: string,
  bannerTitle: string,
  lastKnownUnit: string
): {
  unit: string;
  explicitUnit: string;
  topic: string;
  isContinuation: boolean;
  explicitPlanNum: number | null;
} {
  const fullText = `${bannerTitle}\n${rawCell}`;
  const isContinuation = /\(\s*ต่อ\s*\)|(?:\s|^)ต่อ\s*$/.test(rawCell.trim()) || /\(\s*ต่อ\s*\)/.test(bannerTitle.trim());

  let explicitPlanNum: number | null = null;
  const planMatch = fullText.match(/แผน(?:การจัดการเรียนรู้)?ที่\s*(\d+)/);
  if (planMatch) {
    explicitPlanNum = parseInt(planMatch[1], 10);
  }

  const stripCont = (s: string) =>
    s
      .replace(/\(\s*ต่อ\s*\)/g, '')
      .replace(/\s+ต่อ\s*$/g, '')
      .replace(/^แผน(?:การจัดการเรียนรู้)?ที่\s*\d+\s*[:：\-]?\s*/i, '')
      .replace(/^เรื่อง\s*[:：]?\s*/i, '')
      .trim();

  const lines = rawCell
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let explicitUnit = '';
  const topicParts: string[] = [];

  for (const line of lines) {
    if (/^หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d+/i.test(line)) {
      // กรณีบรรทัดเดียวมีทั้งหน่วยและเรื่อง เช่น "หน่วยการเรียนรู้ที่ 1 แนวคิดเชิงคำนวณ เรื่อง อัลกอริทึม"
      const splitOnTopic = line.split(/\s+(?=เรื่อง\s*[:：]?)/i);
      if (splitOnTopic.length > 1) {
        explicitUnit = splitOnTopic[0].replace(/\(\s*ต่อ\s*\)/g, '').trim();
        topicParts.push(stripCont(splitOnTopic.slice(1).join(' ')));
      } else {
        explicitUnit = line.replace(/\(\s*ต่อ\s*\)/g, '').trim();
      }
    } else if (/^แผน(?:การจัดการเรียนรู้)?ที่\s*\d+/i.test(line)) {
      const cleaned = stripCont(line);
      if (cleaned) topicParts.push(cleaned);
    } else {
      const cleaned = stripCont(line);
      if (cleaned) topicParts.push(cleaned);
    }
  }

  let topic = topicParts.filter(Boolean).join(' - ').trim();
  if (!topic && bannerTitle) {
    topic = stripCont(bannerTitle);
  }
  if (!topic && explicitUnit) {
    topic = stripCont(explicitUnit);
  }

  const isSpecial = isSpecialNonUnitPlan(explicitUnit, topic, bannerTitle);
  let unit = explicitUnit;
  if (!unit && !isSpecial && lastKnownUnit) {
    unit = lastKnownUnit;
  }
  if (!unit && isSpecial) {
    unit = topic || stripCont(bannerTitle) || 'กิจกรรมพิเศษ';
  }

  return {
    unit: unit || 'หน่วยการเรียนรู้',
    explicitUnit,
    topic: topic || 'บทเรียนตามโครงสร้างรายวิชา',
    isContinuation,
    explicitPlanNum,
  };
}

/**
 * แปลงรายการเลขสัปดาห์เป็นป้าย เช่น [2, 3] -> "สัปดาห์ที่ 2-3", [1] -> "สัปดาห์ที่ 1"
 */
function formatWeekLabel(weeks: number[], rawLabels: string[]): string {
  const uniqueNums = Array.from(new Set(weeks.filter(n => !Number.isNaN(n) && n > 0))).sort((a, b) => a - b);
  if (uniqueNums.length === 1) {
    return `สัปดาห์ที่ ${uniqueNums[0]}`;
  }
  if (uniqueNums.length > 1) {
    const min = uniqueNums[0];
    const max = uniqueNums[uniqueNums.length - 1];
    const isContiguous = uniqueNums.length === max - min + 1;
    if (isContiguous) {
      return `สัปดาห์ที่ ${min}-${max}`;
    }
    return `สัปดาห์ที่ ${uniqueNums.join(', ')}`;
  }
  const cleanRaw = Array.from(new Set(rawLabels.map(r => r.replace(/^สัปดาห์ที่\s*/, '').trim()).filter(Boolean)));
  return cleanRaw.length ? `สัปดาห์ที่ ${cleanRaw.join('-')}` : 'สัปดาห์ที่ 1';
}

/**
 * ดึงรหัสตัวชี้วัดและเติมคำอธิบายมาตรฐานการเรียนรู้จากฐานข้อมูล curriculum.json หรือส่วนหัวเอกสาร
 */
function buildStandardsAndIndicators(
  rawIndicators: string,
  docIndicatorMap: Map<string, string>,
  docStandardsMap: Map<string, string>,
  curriculum: CurriculumData | null
): { standards: string; indicators: string } {
  const raw = (rawIndicators || '').trim();
  if (!raw || raw === '-' || /^ไม่มี/.test(raw)) {
    return { standards: '-', indicators: '-' };
  }

  // ดึงรหัสตัวชี้วัดทั้งหมด เช่น "ว 4.2 ม.2/1", "ท 1.1 ป.1/2", "ค 1.1 ม.1/1"
  const codeRegex = /([ก-ฮ]{1,3}\s*\d+\.\d+\s*(?:ม\.|ป\.|อ\.)\s*\d+(?:\s*-\s*\d+)?\/\d+|มฐ\.?\s*\d+(?:\.\d+)?)/g;
  const matchedCodes = raw.match(codeRegex) || [];

  const indicatorLines: string[] = [];
  const standardLines: string[] = [];
  const seenStd = new Set<string>();
  const seenInd = new Set<string>();

  const findIndicatorTextInCurriculum = (indCode: string): string => {
    const normCode = indCode.replace(/\s+/g, '').toLowerCase();
    for (const [k, v] of docIndicatorMap.entries()) {
      if (k.replace(/\s+/g, '').toLowerCase() === normCode) return v;
    }
    if (!curriculum?.standards) return '';
    const stdMatch = indCode.match(/([ก-ฮ]{1,3}\s*\d+\.\d+)/);
    if (!stdMatch) return '';
    const std = findStandardByCode(stdMatch[1], curriculum);
    if (!std?.gradeLevels) return '';
    for (const inds of Object.values(std.gradeLevels)) {
      for (const item of inds) {
        if (item.code.replace(/\s+/g, '').toLowerCase() === normCode) {
          return `${item.code}: ${item.text}`;
        }
      }
    }
    return '';
  };

  if (matchedCodes.length > 0) {
    for (const rawCode of matchedCodes) {
      const cleanCode = rawCode.replace(/\s+/g, ' ').trim();
      const normKey = cleanCode.replace(/\s+/g, '').toLowerCase();
      if (!seenInd.has(normKey)) {
        seenInd.add(normKey);
        const fullInd = findIndicatorTextInCurriculum(cleanCode);
        indicatorLines.push(fullInd || cleanCode);
      }

      const stdPrefixMatch = cleanCode.match(/([ก-ฮ]{1,3}\s*\d+\.\d+)/);
      if (stdPrefixMatch) {
        const stdCode = stdPrefixMatch[1].replace(/\s+/g, ' ').trim();
        const stdKey = stdCode.replace(/\s+/g, '').toLowerCase();
        if (!seenStd.has(stdKey)) {
          seenStd.add(stdKey);
          const fromDoc = docStandardsMap.get(stdKey);
          if (fromDoc) {
            standardLines.push(fromDoc);
          } else {
            const stdObj = findStandardByCode(stdCode, curriculum || undefined);
            if (stdObj) {
              const cClean = stdObj.code.replace(/^มาตรฐาน\s*/, '').trim();
              standardLines.push(`${cClean}: ${stdObj.title}`);
            } else {
              standardLines.push(enrichStandardsString(stdCode, curriculum || undefined));
            }
          }
        }
      }
    }
  } else {
    const rawLines = raw
      .split(/\r?\n|[,;]/)
      .map(l => l.trim())
      .filter(Boolean);
    for (const line of rawLines) {
      const norm = line.toLowerCase();
      if (!seenInd.has(norm)) {
        seenInd.add(norm);
        indicatorLines.push(line);
      }
      const stdMatch = line.match(/([ก-ฮ]{1,3}\s*\d+\.\d+)/);
      if (stdMatch) {
        const stdCode = stdMatch[1];
        const stdKey = stdCode.replace(/\s+/g, '').toLowerCase();
        if (!seenStd.has(stdKey)) {
          seenStd.add(stdKey);
          const stdObj = findStandardByCode(stdCode, curriculum || undefined);
          if (stdObj) {
            const cClean = stdObj.code.replace(/^มาตรฐาน\s*/, '').trim();
            standardLines.push(`${cClean}: ${stdObj.title}`);
          }
        }
      }
    }
  }

  return {
    standards: standardLines.length > 0 ? standardLines.join('\n') : '-',
    indicators: indicatorLines.length > 0 ? indicatorLines.join('\n') : raw,
  };
}

/**
 * ทำความสะอาดค่าชื่อรายวิชา ให้เหลือเฉพาะชื่อรายวิชาจริง (ตัดคำว่า รหัสวิชา, ชั้น, ภาคเรียน, จำนวน, ผู้สอน ฯลฯ ออก)
 */
export function cleanExtractedCourseName(raw: string): string {
  let s = (raw || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // ตัดส่วนท้ายทันทีเมื่อเจอหัวข้อถัดไป แม้จะไม่มีช่องว่างคั่น (กรณีเซลล์ตารางติดกัน)
  s = s.replace(
    /\s*(?:รหัสวิชา|รหัส\s*[ก-ฮA-Za-z]\s*\d|ระดับชั้น|ชั้น\s*(?:มัธยม|ประถม|อนุบาล|ม\.|ป\.|อ\.)|กลุ่มสาระ(?:การเรียนรู้)?|ภาคเรียน(?:ที่)?|ปีการศึกษา|จำนวน\s*\d|\d+(?:\.\d+)?\s*(?:หน่วยกิต|ชั่วโมง|ชม\.)|เวลาเรียน|หน่วยกิต|ครูผู้สอน|ผู้สอน|โรงเรียน|สถานศึกษา|คำอธิบายรายวิชา|โครงสร้างรายวิชา|มาตรฐานการเรียนรู้|ตัวชี้วัด)[\s\S]*$/i,
    ''
  );
  // ตัดคำนำหน้าซ้ำ เช่น "รายวิชา", "ชื่อรายวิชา", ":"
  s = s.replace(/^(?:ชื่อ)?รายวิชา\s*[:：\-]?\s*/i, '').replace(/^[:：\-–—\s]+|[:：\-–—\s]+$/g, '').trim();
  if (!s || /^[\.…\-_]+$/.test(s)) return '';
  // กันหลุดจับประโยคยาวในคำอธิบายรายวิชา
  if (s.length > 120 || /^(?:ศึกษา|ฝึกทักษะ|เพื่อให้|นักเรียนสามารถ|ผู้เรียนสามารถ)/.test(s)) return '';
  return s;
}

/**
 * ทำความสะอาดชื่อผู้สอน ให้เหลือเฉพาะชื่อผู้สอนจริง (ตัดคำว่า จำนวน, หน่วยกิต, ตำแหน่ง, ภาคเรียน ฯลฯ ออก)
 */
export function cleanExtractedTeacherName(raw: string): string {
  let s = (raw || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // ตัดส่วนท้ายทันทีเมื่อเจอหัวข้อถัดไป แม้ไม่มีช่องว่างคั่น
  s = s.replace(
    /\s*(?:จำนวน\s*\d|จำนวน\s*ชั่วโมง|จำนวน\s*หน่วยกิต|\d+(?:\.\d+)?\s*(?:หน่วยกิต|ชั่วโมง|ชม\.)|หน่วยกิต|ชั่วโมง|เวลาเรียน|ตำแหน่ง|กลุ่มสาระ(?:การเรียนรู้)?|รายวิชา|รหัสวิชา|ภาคเรียน(?:ที่)?|ปีการศึกษา|ระดับชั้น|ชั้น\s*(?:มัธยม|ประถม|อนุบาล|ม\.|ป\.|อ\.)|โรงเรียน|สถานศึกษา|วันที่|ลงชื่อ|หน่วยที่|สัปดาห์ที่|ตาราง)[\s\S]*$/i,
    ''
  );
  // ตัดคำนำหน้าซ้ำ เช่น "ผู้สอน", "ครูผู้สอน", "ชื่อผู้สอน", ":"
  s = s.replace(/^(?:ชื่อ)?(?:ครู)?ผู้สอน\s*[:：\-]?\s*/i, '').replace(/^[:：\-–—\s]+|[:：\-–—\s]+$/g, '').trim();
  if (!s || /^[\.…\-_]+$/.test(s)) return '';
  // กันหลุดจับประโยคกิจกรรมการสอน เช่น "ผู้สอนอธิบาย..." / "ผู้สอนสาธิต..."
  if (
    s.length > 80 ||
    /^(?:อธิบาย|สาธิต|นำเข้า|จัดกิจกรรม|ชี้แจง|ประเมิน|ตรวจสอบ|สรุป|ตั้งคำถาม|มอบหมาย|และผู้เรียน|ให้ผู้เรียน|ให้นักเรียน)/.test(s)
  ) {
    return '';
  }
  return s;
}

/**
 * แยกบรรทัดข้อความจากส่วนหัวเอกสาร โดยแยกแต่ละเซลล์ตาราง (td/th) และแต่ละย่อหน้าออกจากกันเสมอ
 * และสามารถตัดตารางแผนรายสัปดาห์ (excludeTable) ออกเพื่อไม่ให้ข้อความกิจกรรมปนเข้าส่วนหัว
 */
function extractDocumentStructuredLines(
  root: Element | null | undefined,
  excludeTable?: HTMLTableElement | null
): string[] {
  if (!root) return [];
  const tempAttr = 'data-bs-exclude-table';
  if (excludeTable) excludeTable.setAttribute(tempAttr, '1');
  const clone = root.cloneNode(true) as HTMLElement;
  if (excludeTable) excludeTable.removeAttribute(tempAttr);

  clone.querySelectorAll(`[${tempAttr}="1"]`).forEach(el => el.remove());
  clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  clone.querySelectorAll('p, div, li, tr, td, th, h1, h2, h3, h4, h5, h6').forEach(block => {
    block.append('\n');
  });
  return (clone.textContent || '')
    .replace(/\u00A0/g, ' ')
    .split(/\r?\n/)
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * ดึงค่าที่อยู่ติดกับคำว่า label ในตารางกรณีวางแยกคอลัมน์ เช่น <td>รายวิชา</td><td>วิทยาการคำนวณ 2</td>
 */
function findAdjacentCellValue(
  doc: Document,
  labelPattern: RegExp,
  excludeTable?: HTMLTableElement | null
): string {
  const tables = Array.from(doc.querySelectorAll('table')).filter(t => t !== excludeTable);
  for (const tbl of tables) {
    const rows = Array.from(tbl.querySelectorAll('tr'));
    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map(c =>
        (c.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim()
      );
      for (let i = 0; i < cells.length - 1; i++) {
        if (labelPattern.test(cells[i])) {
          const nextVal = cells[i + 1];
          if (nextVal && !/^[\.…\-_]+$/.test(nextVal)) {
            return nextVal;
          }
        }
      }
    }
  }
  return '';
}

/**
 * ดึงข้อมูลส่วนหัวรายวิชาและรายการตัวชี้วัดจากย่อหน้า/ตารางส่วนต้นของเอกสาร
 */
function extractHeaderMetadataFromDom(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): {
  subjectGroup: string;
  courseCode: string;
  courseName: string;
  grade: string;
  totalHours: string;
  semester: string;
  academicYear: string;
  teacherName: string;
  docIndicatorMap: Map<string, string>;
  docStandardsMap: Map<string, string>;
} {
  const structuredLines = extractDocumentStructuredLines(doc.body, excludeTable);
  const normalizedText = structuredLines.join('\n');

  let subjectGroup = '';
  let courseCode = '';
  let courseName = '';
  let grade = '';
  let totalHours = '';
  let semester = '';
  let academicYear = '';
  let teacherName = '';

  const docIndicatorMap = new Map<string, string>();
  const docStandardsMap = new Map<string, string>();

  for (const line of structuredLines) {
    // ตรวจจับตัวชี้วัดฉบับเต็มในส่วนที่ 1 เช่น "ว 4.2 ม.2/1 ออกแบบอัลกอริทึม..."
    const indFullMatch = line.match(/^([ก-ฮ]{1,3}\s*\d+\.\d+\s*(?:ม\.|ป\.|อ\.)\s*\d+(?:\s*-\s*\d+)?\/\d+)\s*[:：\-]?\s*(.+)$/);
    if (indFullMatch && indFullMatch[2].trim().length > 4) {
      const code = indFullMatch[1].replace(/\s+/g, ' ').trim();
      const desc = indFullMatch[2].trim();
      docIndicatorMap.set(code, `${code}: ${desc}`);
    }

    // ตรวจจับมาตรฐานฉบับเต็ม
    const stdFullMatch = line.match(/^(?:มาตรฐาน\s*)?([ก-ฮ]{1,3}\s*\d+\.\d+)\s*[:：\-]?\s*(เข้าใจ.+|ใช้.+|ตระหนัก.+|มี.+|ปฏิบัติ.+|รู้.+|เห็นคุณค่า.+)$/);
    if (stdFullMatch) {
      const code = stdFullMatch[1].replace(/\s+/g, ' ').trim();
      const key = code.replace(/\s+/g, '').toLowerCase();
      docStandardsMap.set(key, `${code}: ${stdFullMatch[2].trim()}`);
    }
  }

  // 1. กลุ่มสาระการเรียนรู้
  for (const line of structuredLines) {
    const sgMatch = line.match(
      /กลุ่มสาระการเรียนรู้\s*[:：]?\s*([^\n\r\t]+?)(?=\s*(?:รายวิชา|ชื่อรายวิชา|รหัสวิชา|ระดับชั้น|ชั้น\s*(?:มัธยม|ประถม|อนุบาล|ม\.|ป\.|อ\.)|ภาคเรียน|ปีการศึกษา|จำนวน|$))/
    );
    if (sgMatch && sgMatch[1].trim()) {
      subjectGroup = sgMatch[1].trim();
      break;
    }
  }
  if (!subjectGroup) {
    const sgKnown = normalizedText.match(
      /กลุ่มสาระการเรียนรู้\s*[:：]?\s*(ภาษาไทย|คณิตศาสตร์|วิทยาศาสตร์และเทคโนโลยี|วิทยาศาสตร์|สังคมศึกษา\s*ศาสนา\s*และวัฒนธรรม|สังคมศึกษาฯ?|สุขศึกษาและพลศึกษา|ศิลปะ|การงานอาชีพ|ภาษาต่างประเทศ(?:\s*\([^\)]+\))?|ปฐมวัย)/
    );
    if (sgKnown) subjectGroup = sgKnown[1].trim();
  }

  // 2. ชื่อรายวิชา — ดึงเฉพาะข้อความหลังคำว่า "รายวิชา" เท่านั้น (ไม่หลงจับ "คำอธิบายรายวิชา" / "โครงสร้างรายวิชา" / "จุดประสงค์รายวิชา")
  for (const line of structuredLines) {
    // ข้ามหัวข้อที่ไม่ใช่ฟิลด์ชื่อรายวิชา
    if (/^(?:คำอธิบายรายวิชา|โครงสร้างรายวิชา|จุดประสงค์รายวิชา)$/.test(line)) continue;
    // จับเฉพาะคำว่า "รายวิชา" ที่ไม่ได้ต่อท้ายคำว่า คำอธิบาย/โครงสร้าง/จุดประสงค์/ใน/ของ/ประจำ
    const cnMatch = line.match(
      /(?:^|[\s:：]|(?<!คำอธิบาย|โครงสร้าง|จุดประสงค์|ใน|ของ|ประจำ))(?:ชื่อ)?รายวิชา\s*[:：]?\s*(.+)$/
    );
    if (cnMatch) {
      // ป้องกันกรณีคำก่อนหน้าเป็น คำอธิบายรายวิชา / โครงสร้างรายวิชา ที่ติดข้อความต่อท้าย
      const beforeMatch = line.slice(0, cnMatch.index ?? 0);
      if (/(?:คำอธิบาย|โครงสร้าง|จุดประสงค์)\s*$/.test(beforeMatch)) continue;

      const cleaned = cleanExtractedCourseName(cnMatch[1]);
      if (cleaned) {
        courseName = cleaned;
        break;
      }
    }
  }
  if (!courseName) {
    const adjCourse = findAdjacentCellValue(doc, /^(?:ชื่อ)?รายวิชา\s*[:：]?$/, excludeTable);
    if (adjCourse) courseName = cleanExtractedCourseName(adjCourse);
  }

  // 3. รหัสวิชา
  const codeMatch = normalizedText.match(/รหัสวิชา\s*[:：]?\s*([ก-ฮA-Za-z]{1,4}\s*\d{4,6})/);
  if (codeMatch) {
    courseCode = codeMatch[1].replace(/\s+/g, '').trim();
  }

  // 4. ระดับชั้น
  const gradeMatch = normalizedText.match(/ชั้น\s*[:：]?\s*((?:มัธยมศึกษาปีที่|ประถมศึกษาปีที่|อนุบาลปีที่|อนุบาล|ม\.|ป\.|อ\.)\s*\d+(?:\/\d+)?)/);
  if (gradeMatch) {
    grade = gradeMatch[1].trim();
  }

  // 5. จำนวนชั่วโมงรวม
  const hoursMatch = normalizedText.match(/จำนวน\s*(\d+)\s*ชั่วโมง/);
  if (hoursMatch) {
    totalHours = hoursMatch[1].trim();
  }

  // 6. ภาคเรียน & ปีการศึกษา
  const semMatch = normalizedText.match(/ภาคเรียนที่\s*[:：]?\s*(\d+|ตลอดปีการศึกษา)/);
  if (semMatch) {
    semester = semMatch[1].trim();
  }
  const yearMatch = normalizedText.match(/ปีการศึกษา\s*[:：]?\s*(\d{4})/);
  if (yearMatch) {
    academicYear = yearMatch[1].trim();
  }

  // 7. ชื่อผู้สอน — ดึงเฉพาะข้อความหลังคำว่า "ผู้สอน" เท่านั้น (แยกตามบรรทัด/เซลล์และตัดคำต่อท้ายอย่าง จำนวน/หน่วยกิต/ตำแหน่ง ออกหมด)
  for (const line of structuredLines) {
    const teacherMatch = line.match(/(?:^|[\s:：])(?:ชื่อ)?(?:ครู)?ผู้สอน\s*[:：]?\s*(.+)$/);
    if (teacherMatch) {
      const cleaned = cleanExtractedTeacherName(teacherMatch[1]);
      if (cleaned) {
        teacherName = cleaned;
        break;
      }
    }
  }
  if (!teacherName) {
    const adjTeacher = findAdjacentCellValue(doc, /^(?:ชื่อ)?(?:ครู)?ผู้สอน\s*[:：]?$/, excludeTable);
    if (adjTeacher) teacherName = cleanExtractedTeacherName(adjTeacher);
  }

  return {
    subjectGroup,
    courseCode,
    courseName,
    grade,
    totalHours,
    semester,
    academicYear,
    teacherName,
    docIndicatorMap,
    docStandardsMap,
  };
}

export interface UnitCatalogItem {
  unitNumber: number | null;
  unitName: string;
  coreConcept: string;
  indicators: string;
  unitHours: string; // ตัวเลขเท่านั้น เช่น "2", "7" หรือ "" หากไม่มีค่า
}

export interface UnitCatalogExtractionResult {
  tier: 'eduplan-standard' | 'general-fallback' | 'none';
  units: UnitCatalogItem[];
}

const NON_UNIT_ROW_REGEX =
  /^(?:ปฐมนิเทศ|การเข้าชั้นเรียน|จิตพิสัย|สอบกลางภาค|สอบปลายภาค|การสอบกลางภาค|การสอบปลายภาค|วัดผลกลางภาค|วัดผลปลายภาค|วัดผลสัมฤทธิ์(?:กลาง|ปลาย)ภาค|รวม|รวมทั้งหมด|รวมทั้งสิ้น|รวมเวลาเรียน|คะแนนรวม)/i;

const SPECIAL_NON_UNIT_PLAN_REGEX =
  /ปฐมนิเทศ|สอบกลางภาค|สอบปลายภาค|วัดผลกลางภาค|วัดผลปลายภาค|วัดผลสัมฤทธิ์(?:ทางการเรียน)?(?:กลาง|ปลาย)ภาค|ทบทวนก่อนสอบ/i;

const THAI_UNIT_STOPWORDS = new Set([
  'การ', 'ความ', 'และ', 'หรือ', 'ของ', 'ใน', 'ที่', 'ได้', 'อย่าง', 'ด้วย', 'ให้', 'เป็น', 'มี',
  'กับ', 'จาก', 'บน', 'สู่', 'เพื่อ', 'ตาม', 'โดย', 'ทาง', 'เรื่อง', 'หน่วย', 'หน่วยที่',
  'หน่วยการเรียนรู้', 'แผน', 'แผนการจัดการเรียนรู้', 'เรียนรู้', 'การเรียนรู้', 'นักเรียน',
  'ผู้เรียน', 'สามารถ', 'ถูกต้อง', 'เหมาะสม', 'กิจกรรม', 'ศึกษา', 'ค้นคว้า', 'ทำความเข้าใจ',
  'ฝึก', 'ปฏิบัติ', 'ปฏิบัติการ', 'วิเคราะห์', 'สรุป', 'องค์ความรู้', 'นำเสนอ', 'ประเมินผล',
  'เบื้องต้น', 'พื้นฐาน', 'ทั่วไป', 'สำคัญ', 'หลัก', 'ตอนที่', 'ต่อ', 'สัปดาห์', 'ชั่วโมง',
  'ชม', 'รายวิชา', 'วิชา', 'ชั้น', 'ระดับ', 'ภาคเรียน',
]);

/**
 * ตรวจสอบว่าเป็นแผนพิเศษที่ไม่อยู่ในหน่วยการเรียนรู้ (เช่น ปฐมนิเทศ, สอบกลางภาค, สอบปลายภาค) หรือไม่
 */
export function isSpecialNonUnitPlan(rawUnit = '', topic = '', bannerTitle = ''): boolean {
  const combined = `${rawUnit} ${topic} ${bannerTitle}`.replace(/\s+/g, ' ').trim();
  if (!combined) return false;
  return SPECIAL_NON_UNIT_PLAN_REGEX.test(combined);
}

/**
 * ทำความสะอาดค่าจำนวนชั่วโมงต่อหน่วยการเรียนรู้ (คืนตัวเลขสั้น เช่น "6" หรือ "......" หากไม่พบ)
 */
export function normalizeUnitHoursValue(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/จำนวน/g, '')
    .replace(/ชั่วโมง|ชม\.?/gi, '')
    .trim();
  if (!s || /^[\s.…\-_–—]+$/.test(s)) return '......';
  const numMatch = s.match(/\d+(?:\.\d+)?/);
  if (!numMatch) return '......';
  const n = parseFloat(numMatch[0]);
  if (!Number.isFinite(n) || n <= 0) return '......';
  return numMatch[0];
}

function extractCleanNumericHours(raw: unknown): string {
  const norm = normalizeUnitHoursValue(raw);
  return norm === '......' ? '' : norm;
}

function cleanUnitNameTitle(raw: string): string {
  let s = (raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s
    .replace(/^(?:ชื่อ)?หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d*\s*(?:เรื่อง\s*)?[:：\-]?\s*/i, '')
    .replace(/\(\s*ต่อ\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

/**
 * จัดรูปแบบชื่อหน่วยมาตรฐานสำหรับเก็บใน plan.unit เช่น "1 กฎหมายดิจิทัลและความเป็นพลเมืองดิจิทัล"
 * เพื่อไม่ให้เกิดคำซ้ำเมื่อนำไปวางหลังคำว่า "หน่วยการเรียนรู้ที่ ..." ในส่วนหัวแผน
 */
export function formatCanonicalUnitLabel(item: Pick<UnitCatalogItem, 'unitNumber' | 'unitName'>): string {
  const cleanName = cleanUnitNameTitle(item.unitName) || item.unitName.trim();
  if (item.unitNumber !== null && Number.isFinite(item.unitNumber) && item.unitNumber > 0) {
    return cleanName ? `${item.unitNumber} ${cleanName}` : String(item.unitNumber);
  }
  return cleanName || 'หน่วยการเรียนรู้';
}

function normalizeUnitMatchKey(raw: string): string {
  return (raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/แผน(?:การจัดการเรียนรู้|จัดการเรียนรู้)?(?:ที่)?\s*\d+\s*[:：\-]?\s*/gi, '')
    .replace(/^(?:ชื่อ)?หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d*\s*(?:เรื่อง\s*)?[:：\-]?\s*/i, '')
    .replace(/^เรื่อง\s*[:：\-]?\s*/i, '')
    .replace(/\(\s*ต่อ\s*\)/g, '')
    .replace(/[\s:：\-–—/|•.,()\[\]'"“”]+/g, '')
    .toLowerCase()
    .trim();
}

/**
 * สกัดเลขหน่วยเฉพาะกรณีระบุคำว่า "หน่วย" ชัดเจน (ไม่สับสนกับ "แผนที่ X" หรือ "สัปดาห์ที่ X")
 */
function extractExplicitUnitNumber(raw: string): number | null {
  const s = (raw || '').replace(/\u00A0/g, ' ').trim();
  const m = s.match(/หน่วย(?:การเรียนรู้)?(?:ที่)?\s*(\d+)/i);
  if (m) return parseInt(m[1], 10);
  return null;
}

/**
 * สกัดเลขหน่วยจากเซลล์ตาราง "หน่วยที่" (รองรับทั้งตัวเลขล้วน "1" และ "หน่วยที่ 1")
 */
function extractUnitNumberFromCell(raw: string): number | null {
  const explicit = extractExplicitUnitNumber(raw);
  if (explicit !== null) return explicit;
  const s = (raw || '').replace(/\u00A0/g, ' ').trim();
  const m = s.match(/^(\d+)(?:\s|$|\.|\))/);
  if (m) return parseInt(m[1], 10);
  return null;
}

function tokenizeKeywords(text: string): Set<string> {
  const cleaned = (text || '')
    .replace(/\u00A0/g, ' ')
    .replace(/แผน(?:การจัดการเรียนรู้|จัดการเรียนรู้)?(?:ที่)?\s*\d+/gi, ' ')
    .replace(/หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d*/gi, ' ')
    .toLowerCase()
    .trim();

  const tokens = new Set<string>();
  if (!cleaned) return tokens;

  const IntlAny = typeof Intl !== 'undefined' ? (Intl as any) : null;
  if (IntlAny && typeof IntlAny.Segmenter === 'function') {
    try {
      const segmenter = new IntlAny.Segmenter('th', { granularity: 'word' });
      for (const seg of segmenter.segment(cleaned)) {
        if (!seg.isWordLike) continue;
        const w = String(seg.segment || '').trim();
        if (w.length < 2 || /^\d+$/.test(w) || THAI_UNIT_STOPWORDS.has(w)) continue;
        tokens.add(w);
      }
      if (tokens.size > 0) return tokens;
    } catch {
      // fallback below
    }
  }

  for (const part of cleaned.split(/[\s:：\-–—/|•.,()\[\]'"“”]+/)) {
    const w = part.trim();
    if (w.length < 2 || /^\d+$/.test(w) || THAI_UNIT_STOPWORDS.has(w)) continue;
    tokens.add(w);
  }
  return tokens;
}

function extractCharNgrams(normalizedNoSpace: string, n = 4): Set<string> {
  const out = new Set<string>();
  if (!normalizedNoSpace || normalizedNoSpace.length < n) return out;
  for (let i = 0; i <= normalizedNoSpace.length - n; i++) {
    out.add(normalizedNoSpace.slice(i, i + n));
  }
  return out;
}

function extractIndicatorCodeSet(raw: string): Set<string> {
  const matches = (raw || '').match(/[ก-ฮ]{1,3}\s*\d+\.\d+\s*(?:ม\.|ป\.|อ\.)\s*\d+(?:\s*-\s*\d+)?\/\d+/g) || [];
  return new Set(matches.map(m => m.replace(/\s+/g, '').toLowerCase()));
}

function isNonUnitCatalogRow(cellEls: Element[], rowAllText: string, numRaw: string, nameRaw: string): boolean {
  const maxColspan = Math.max(1, ...cellEls.map(c => parseInt(c.getAttribute('colspan') || '1', 10)));
  if (maxColspan >= 4) return true;
  if (NON_UNIT_ROW_REGEX.test(rowAllText)) return true;
  if (numRaw && NON_UNIT_ROW_REGEX.test(numRaw)) return true;
  if (nameRaw && NON_UNIT_ROW_REGEX.test(nameRaw)) return true;
  if (/การเข้าชั้นเรียน|จิตพิสัย/.test(rowAllText)) return true;
  return false;
}

/**
 * ลำดับที่ 1 (Primary): สกัด UnitCatalog จากตารางมาตรฐานของเว็บ EDUPLAN ("โครงการจัดการเรียนรู้ระยะยาว")
 * หัวตาราง 6 คอลัมน์: หน่วยที่ | ชื่อหน่วยการเรียนรู้ | สาระสำคัญ / สาระการเรียนรู้ | มาตรฐาน / ตัวชี้วัด | เวลา (ชม.) | คะแนน
 */
function extractEduplanStandardUnitCatalog(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): UnitCatalogItem[] {
  const tables = Array.from(doc.querySelectorAll('table')).filter(t => t !== excludeTable);

  for (const tbl of tables) {
    const rows = Array.from(tbl.querySelectorAll('tr'));
    if (rows.length < 2) continue;

    let headerRowIdx = -1;
    let unitNumColIdx = -1;
    let unitNameColIdx = -1;
    let conceptColIdx = -1;
    let indColIdx = -1;
    let hoursColIdx = -1;

    for (let rIdx = 0; rIdx < Math.min(3, rows.length); rIdx++) {
      const cells = Array.from(rows[rIdx].querySelectorAll('th, td')).map(c =>
        (c.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 4) continue;

      let fNum = -1;
      let fName = -1;
      let fConcept = -1;
      let fInd = -1;
      let fHours = -1;

      cells.forEach((txt, cIdx) => {
        const compact = txt.replace(/\s+/g, '');
        if (fNum === -1 && /^หน่วยที่$/i.test(compact)) {
          fNum = cIdx;
        } else if (fName === -1 && /ชื่อหน่วยการเรียนรู้/i.test(txt)) {
          fName = cIdx;
        } else if (fConcept === -1 && /สาระสำคัญ|สาระการเรียนรู้/i.test(txt)) {
          fConcept = cIdx;
        } else if (fInd === -1 && /มาตรฐาน|ตัวชี้วัด/i.test(txt)) {
          fInd = cIdx;
        } else if (fHours === -1 && /เวลา\s*\(\s*ชม\.?\s*\)/i.test(txt)) {
          fHours = cIdx;
        }
      });

      if (fNum !== -1 && fName !== -1 && fHours !== -1 && fNum !== fName) {
        headerRowIdx = rIdx;
        unitNumColIdx = fNum;
        unitNameColIdx = fName;
        conceptColIdx = fConcept;
        indColIdx = fInd;
        hoursColIdx = fHours;
        break;
      }
    }

    if (headerRowIdx === -1) continue;

    const units: UnitCatalogItem[] = [];
    const seenNums = new Set<number>();

    for (let rIdx = headerRowIdx + 1; rIdx < rows.length; rIdx++) {
      const cellEls = Array.from(rows[rIdx].querySelectorAll('th, td'));
      if (cellEls.length === 0) continue;

      const rowAllText = cellEls.map(c => extractCellText(c)).join(' ').replace(/\s+/g, ' ').trim();
      const numRaw = cellEls[unitNumColIdx] ? extractCellText(cellEls[unitNumColIdx]).replace(/\s+/g, ' ').trim() : '';
      const nameRaw = cellEls[unitNameColIdx] ? extractCellText(cellEls[unitNameColIdx]).replace(/\s+/g, ' ').trim() : '';

      if (
        isNonUnitCatalogRow(cellEls, rowAllText, numRaw, nameRaw) ||
        cellEls.length <= Math.max(unitNumColIdx, unitNameColIdx, hoursColIdx)
      ) {
        continue;
      }

      const unitNumber = extractUnitNumberFromCell(numRaw) ?? extractExplicitUnitNumber(nameRaw);
      const unitName = cleanUnitNameTitle(nameRaw) || nameRaw;
      if (unitNumber === null || !unitName || /^[\s.…\-_]+$/.test(unitName)) continue;

      const conceptRaw = conceptColIdx !== -1 && cellEls[conceptColIdx] ? extractCellText(cellEls[conceptColIdx]).trim() : '';
      const indRaw = indColIdx !== -1 && cellEls[indColIdx] ? extractCellText(cellEls[indColIdx]).trim() : '';
      const hoursRaw = cellEls[hoursColIdx] ? extractCellText(cellEls[hoursColIdx]).trim() : '';
      const unitHours = extractCleanNumericHours(hoursRaw);

      if (!seenNums.has(unitNumber)) {
        seenNums.add(unitNumber);
        units.push({
          unitNumber,
          unitName,
          coreConcept: conceptRaw,
          indicators: indRaw,
          unitHours,
        });
      }
    }

    if (units.length > 0) {
      return units;
    }
  }

  return [];
}

/**
 * ลำดับที่ 2A (Secondary / General Fallback — DOM Table Scan):
 * สกัด UnitCatalog จากตารางโครงสร้างรายวิชาทั่วไปที่มีหัวคอลัมน์สื่อถึงหน่วยและเวลา
 */
function extractGeneralTableUnitCatalog(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): UnitCatalogItem[] {
  const tables = Array.from(doc.querySelectorAll('table')).filter(t => t !== excludeTable);

  for (const tbl of tables) {
    const rows = Array.from(tbl.querySelectorAll('tr'));
    if (rows.length < 2) continue;

    let headerRowIdx = -1;
    let unitNumColIdx = -1;
    let unitNameColIdx = -1;
    let conceptColIdx = -1;
    let indColIdx = -1;
    let hoursColIdx = -1;

    for (let rIdx = 0; rIdx < Math.min(3, rows.length); rIdx++) {
      const cells = Array.from(rows[rIdx].querySelectorAll('th, td')).map(c =>
        (c.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 2) continue;

      let fNum = -1;
      let fName = -1;
      let fConcept = -1;
      let fInd = -1;
      let fHours = -1;

      cells.forEach((txt, cIdx) => {
        const compact = txt.replace(/\s+/g, '');
        if (
          fHours === -1 &&
          /ชั่วโมงต่อหน่วย|จำนวนชั่วโมงต่อหน่วย|เวลา\s*\(\s*ชม\.?\s*\)|เวลาเรียน\s*\(?\s*ชม\.?\s*\)?|เวลา\s*\(\s*ชั่วโมง\s*\)|เวลาเรียน\s*\(\s*ชั่วโมง\s*\)|จำนวน\s*\(?\s*(?:ชั่วโมง|ชม\.?)\s*\)?|เวลา\s*\/\s*ชม\.?/i.test(txt)
        ) {
          fHours = cIdx;
        } else if (fName === -1 && /ชื่อหน่วย(?:การเรียนรู้)?|หน่วยการเรียนรู้|ชื่อหน่วย/i.test(txt)) {
          fName = cIdx;
        } else if (fNum === -1 && /^(?:หน่วย(?:ที่)?|ลำดับ(?:ที่)?|ที่)$/i.test(compact)) {
          fNum = cIdx;
        } else if (fConcept === -1 && /สาระสำคัญ|สาระการเรียนรู้|ขอบข่ายเนื้อหา|หัวข้อ/i.test(txt)) {
          fConcept = cIdx;
        } else if (fInd === -1 && /มาตรฐาน|ตัวชี้วัด|ผลการเรียนรู้/i.test(txt)) {
          fInd = cIdx;
        }
      });

      const hasUnitColumn =
        fName !== -1 || (fNum !== -1 && /หน่วย/i.test(cells[fNum] || ''));
      if (fHours !== -1 && hasUnitColumn) {
        headerRowIdx = rIdx;
        unitNumColIdx = fNum;
        unitNameColIdx = fName;
        conceptColIdx = fConcept;
        indColIdx = fInd;
        hoursColIdx = fHours;
        break;
      }
    }

    if (headerRowIdx === -1) continue;

    const units: UnitCatalogItem[] = [];
    const seenKeys = new Set<string>();

    for (let rIdx = headerRowIdx + 1; rIdx < rows.length; rIdx++) {
      const cellEls = Array.from(rows[rIdx].querySelectorAll('th, td'));
      if (cellEls.length === 0) continue;

      const maxNeededIdx = Math.max(unitNumColIdx, unitNameColIdx, hoursColIdx);
      const rowAllText = cellEls.map(c => extractCellText(c)).join(' ').replace(/\s+/g, ' ').trim();
      const numRaw = unitNumColIdx !== -1 && cellEls[unitNumColIdx] ? extractCellText(cellEls[unitNumColIdx]).replace(/\s+/g, ' ').trim() : '';
      const nameRaw = unitNameColIdx !== -1 && cellEls[unitNameColIdx] ? extractCellText(cellEls[unitNameColIdx]).replace(/\s+/g, ' ').trim() : '';

      if (isNonUnitCatalogRow(cellEls, rowAllText, numRaw, nameRaw) || cellEls.length <= maxNeededIdx) {
        continue;
      }

      const unitNumber =
        (unitNumColIdx !== -1 ? extractUnitNumberFromCell(numRaw) : null) ??
        extractExplicitUnitNumber(nameRaw);
      const cleanName = cleanUnitNameTitle(nameRaw || numRaw);
      if (!cleanName || /^[\s.…\-_]+$/.test(cleanName)) continue;

      const conceptRaw = conceptColIdx !== -1 && cellEls[conceptColIdx] ? extractCellText(cellEls[conceptColIdx]).trim() : '';
      const indRaw = indColIdx !== -1 && cellEls[indColIdx] ? extractCellText(cellEls[indColIdx]).trim() : '';
      const hoursRaw = cellEls[hoursColIdx] ? extractCellText(cellEls[hoursColIdx]).trim() : '';
      const unitHours = extractCleanNumericHours(hoursRaw);

      const dedupKey = `${unitNumber ?? 'x'}::${normalizeUnitMatchKey(cleanName)}`;
      if (!seenKeys.has(dedupKey)) {
        seenKeys.add(dedupKey);
        units.push({
          unitNumber,
          unitName: cleanName,
          coreConcept: conceptRaw,
          indicators: indRaw,
          unitHours,
        });
      }
    }

    if (units.length > 0) {
      return units;
    }
  }

  return [];
}

/**
 * ลำดับที่ 2B (Secondary / General Fallback — Structured Text & Key-Value Keyword Scan):
 * สแกนข้อความหรือตาราง Key-Value ที่มีคำสำคัญ ชื่อหน่วยการเรียนรู้ / หน่วยที่ และ ชั่วโมงต่อหน่วย / เวลา (ชม.)
 */
function extractGeneralTextUnitCatalog(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): UnitCatalogItem[] {
  const lines = extractDocumentStructuredLines(doc.body, excludeTable);
  const units: UnitCatalogItem[] = [];
  const seenKeys = new Set<string>();

  const EXPLICIT_UNIT_HOURS_REGEX =
    /(?:จำนวนชั่วโมงต่อหน่วย(?:การเรียนรู้)?|ชั่วโมงต่อหน่วย(?:การเรียนรู้)?|เวลาเรียน\s*\(?\s*(?:ชั่วโมง|ชม\.?)\s*\)?|เวลา\s*\(\s*(?:ชั่วโมง|ชม\.?)\s*\))\s*[:：\-]?\s*(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?)?/i;

  const INLINE_UNIT_HOURS_REGEX =
    /(?:(?:จำนวนชั่วโมงต่อหน่วย(?:การเรียนรู้)?|ชั่วโมงต่อหน่วย(?:การเรียนรู้)?|เวลาเรียน\s*\(?\s*(?:ชั่วโมง|ชม\.?)\s*\)?|เวลา\s*\(?\s*(?:ชั่วโมง|ชม\.?)\s*\)?|จำนวน|เวลา)\s*[:：\-]?\s*(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?)|\(\s*(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?)\s*\))/i;

  const pushUnit = (unitNumber: number | null, rawName: string, hoursRaw: string) => {
    const strippedName = rawName
      .replace(EXPLICIT_UNIT_HOURS_REGEX, '')
      .replace(INLINE_UNIT_HOURS_REGEX, '')
      .replace(/[\s\-–—:|]+$/g, '')
      .trim();
    const cleanName = cleanUnitNameTitle(strippedName) || strippedName;
    if (!cleanName || cleanName.length < 2 || NON_UNIT_ROW_REGEX.test(cleanName)) return;
    const unitHours = extractCleanNumericHours(hoursRaw);
    const dedupKey = `${unitNumber ?? 'x'}::${normalizeUnitMatchKey(cleanName)}`;
    if (!seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      units.push({
        unitNumber,
        unitName: cleanName,
        coreConcept: '',
        indicators: '',
        unitHours,
      });
    }
  };

  // 1) ตรวจหาคู่ Key-Value ในตารางทั่วไป (เช่น <td>ชื่อหน่วยการเรียนรู้</td><td>...</td> + <td>ชั่วโมงต่อหน่วย</td><td>6</td>)
  const kvUnitName = findAdjacentCellValue(doc, /^(?:ชื่อ)?หน่วย(?:การเรียนรู้)?\s*[:：]?$/i, excludeTable);
  const kvUnitHours = findAdjacentCellValue(
    doc,
    /^(?:จำนวน)?ชั่วโมงต่อหน่วย(?:การเรียนรู้)?\s*[:：]?$|^เวลา(?:เรียน)?\s*\(\s*(?:ชั่วโมง|ชม\.?)\s*\)\s*[:：]?$/i,
    excludeTable
  );
  if (kvUnitName) {
    pushUnit(extractExplicitUnitNumber(kvUnitName), kvUnitName, kvUnitHours);
  }

  // 2) สแกนบรรทัดข้อความแบบมีโครงสร้าง
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (NON_UNIT_ROW_REGEX.test(line)) continue;

    let matchedUnitNum: number | null = null;
    let matchedNameRaw = '';

    const labeledMatch = line.match(/^(?:ชื่อหน่วยการเรียนรู้|ชื่อหน่วย)(?:\s*[:：\-]\s*|\s+)(.+)$/i);
    const numberedMatch = !labeledMatch
      ? line.match(/^หน่วย(?:การเรียนรู้)?(?:ที่)?\s*(\d+)\s*(?:เรื่อง\s*)?[:：\-]?\s*(.+)$/i)
      : null;

    if (labeledMatch) {
      matchedNameRaw = labeledMatch[1].trim();
      matchedUnitNum = extractExplicitUnitNumber(matchedNameRaw);
    } else if (numberedMatch) {
      matchedUnitNum = parseInt(numberedMatch[1], 10);
      matchedNameRaw = numberedMatch[2].trim();
    } else {
      continue;
    }

    // หาชั่วโมงในบรรทัดเดียวกันก่อน
    let foundHours = '';
    const explicitInline = line.match(EXPLICIT_UNIT_HOURS_REGEX);
    if (explicitInline?.[1]) {
      foundHours = explicitInline[1];
    } else {
      const softInline = line.match(INLINE_UNIT_HOURS_REGEX);
      if (softInline) {
        foundHours = softInline[1] || softInline[2] || '';
      }
    }

    // หากไม่พบในบรรทัดเดียวกัน ให้ตรวจบรรทัดถัดไป 1-2 บรรทัดเฉพาะที่มีคำสำคัญชั่วโมงต่อหน่วยชัดเจน
    if (!foundHours) {
      for (let look = 1; look <= 2 && i + look < lines.length; look++) {
        const nextLine = lines[i + look];
        if (/^(?:ชื่อหน่วย|หน่วย(?:การเรียนรู้)?(?:ที่)?\s*\d+)/i.test(nextLine)) break;
        const mNext = nextLine.match(EXPLICIT_UNIT_HOURS_REGEX);
        if (mNext?.[1]) {
          foundHours = mNext[1];
          break;
        }
      }
    }

    // เก็บเฉพาะรายการที่มีชั่วโมงต่อหน่วยชัดเจน หรือมีชื่อหน่วยชัดเจน
    if (foundHours || matchedUnitNum !== null || labeledMatch) {
      pushUnit(matchedUnitNum, matchedNameRaw, foundHours);
    }
  }

  return units;
}

/**
 * ระบบสกัด UnitCatalog แบบ 2 ลำดับความสำคัญ (Two-Tier Priority):
 * ลำดับที่ 1: ตารางมาตรฐานของเว็บ EDUPLAN ("โครงการจัดการเรียนรู้ระยะยาว")
 * ลำดับที่ 2: ตารางทั่วไปหรือข้อความที่มีคำสำคัญ ชื่อหน่วยการเรียนรู้ / ชั่วโมงต่อหน่วย / เวลา (ชม.)
 */
export function extractUnitCatalogFromDom(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): UnitCatalogExtractionResult {
  const eduplanUnits = extractEduplanStandardUnitCatalog(doc, excludeTable);
  if (eduplanUnits.length > 0) {
    return { tier: 'eduplan-standard', units: eduplanUnits };
  }

  const generalTableUnits = extractGeneralTableUnitCatalog(doc, excludeTable);
  if (generalTableUnits.length > 0) {
    return { tier: 'general-fallback', units: generalTableUnits };
  }

  const generalTextUnits = extractGeneralTextUnitCatalog(doc, excludeTable);
  if (generalTextUnits.length > 0) {
    return { tier: 'general-fallback', units: generalTextUnits };
  }

  return { tier: 'none', units: [] };
}

/**
 * Helper คงความเข้ากันได้ย้อนหลัง: แปลง UnitCatalog เป็น Map ของชั่วโมงต่อหน่วย
 */
export function extractUnitHoursMapFromDom(
  doc: Document,
  excludeTable?: HTMLTableElement | null
): { byNumber: Map<number, string>; byTitle: Map<string, string> } {
  const byNumber = new Map<number, string>();
  const byTitle = new Map<string, string>();
  const { units } = extractUnitCatalogFromDom(doc, excludeTable);

  for (const u of units) {
    if (!u.unitHours) continue;
    if (u.unitNumber !== null && !byNumber.has(u.unitNumber)) {
      byNumber.set(u.unitNumber, u.unitHours);
    }
    const normTitle = normalizeUnitMatchKey(u.unitName);
    if (normTitle && !byTitle.has(normTitle)) {
      byTitle.set(normTitle, u.unitHours);
    }
  }

  return { byNumber, byTitle };
}

export interface PlanUnitMatchInput {
  rawUnitCell?: string;
  explicitUnit?: string;
  bannerTitle?: string;
  sectionBannerTitle?: string;
  topic?: string;
  keyConcepts?: string;
  indicators?: string;
}

/**
 * Smart Matching 3 ระดับสำหรับจับคู่แต่ละแผนเข้ากับ UnitCatalog:
 * 1) ตรงกับเลขหน่วยที่ระบุชัดเจน ("หน่วยที่ X" / "หน่วยการเรียนรู้ที่ X")
 * 2) ตรงกับ unitName แบบตรงตัวหรือเป็น Substring ซึ่งกันและกัน
 * 3) เทียบความคล้ายคลึงของคำสำคัญ (Keyword Overlap) ระหว่างชื่อแผน/เรื่องกับ unitName และสาระสำคัญของหน่วย
 * (+ กรณีแผนพิเศษ ปฐมนิเทศ/สอบกลางภาค/สอบปลายภาค จะคืน null และ unitHours = "......" เสมอ)
 */
export function matchPlanToUnitCatalog(
  planInput: PlanUnitMatchInput,
  catalog: UnitCatalogItem[]
): { unit: UnitCatalogItem | null; unitLabel: string; unitHours: string; matchedBy: string } {
  const rawUnitCell = (planInput.rawUnitCell || '').trim();
  const explicitUnit = (planInput.explicitUnit || '').trim();
  const bannerTitle = (planInput.bannerTitle || '').trim();
  const sectionBannerTitle = (planInput.sectionBannerTitle || '').trim();
  const topic = (planInput.topic || '').trim();
  const keyConcepts = (planInput.keyConcepts || '').trim();
  const indicators = (planInput.indicators || '').trim();

  // แผนพิเศษ (ปฐมนิเทศ / สอบกลางภาค / สอบปลายภาค) ห้ามจับคู่กับหน่วยและใช้ unitHours = "......" เสมอ
  if (isSpecialNonUnitPlan(explicitUnit || rawUnitCell, topic, bannerTitle)) {
    return {
      unit: null,
      unitLabel: explicitUnit || topic || 'กิจกรรมพิเศษ',
      unitHours: '......',
      matchedBy: 'special-non-unit',
    };
  }

  if (!catalog || catalog.length === 0) {
    return {
      unit: null,
      unitLabel: explicitUnit || rawUnitCell || 'หน่วยการเรียนรู้',
      unitHours: '......',
      matchedBy: 'empty-catalog',
    };
  }

  const formatMatch = (item: UnitCatalogItem, matchedBy: string) => ({
    unit: item,
    unitLabel: formatCanonicalUnitLabel(item),
    unitHours: item.unitHours ? item.unitHours : '......',
    matchedBy,
  });

  // Helper: ตรวจลำดับ 1 (เลขหน่วย) และลำดับ 2 (unitName exact / substring) บนชุดข้อความเป้าหมาย
  const matchExactOrSubstring = (texts: string[], tagPrefix: string) => {
    const validTexts = texts.map(t => t.trim()).filter(Boolean);

    // ระดับที่ 1: ตรงกับเลขหน่วย ("หน่วยที่ X" / "หน่วยการเรียนรู้ที่ X")
    for (const txt of validTexts) {
      const explicitNum = extractExplicitUnitNumber(txt);
      if (explicitNum !== null) {
        const hit = catalog.find(u => u.unitNumber === explicitNum);
        if (hit) return formatMatch(hit, `${tagPrefix}unit-number`);
      }
    }

    // ระดับที่ 2: ตรงกับ unitName แบบตรงตัว หรือ Substring ซึ่งกันและกัน
    let bestSub: { item: UnitCatalogItem; score: number } | null = null;
    for (const txt of validTexts) {
      const normCand = normalizeUnitMatchKey(txt);
      if (!normCand || normCand.length < 3) continue;

      for (const u of catalog) {
        const normUnit = normalizeUnitMatchKey(u.unitName);
        if (!normUnit || normUnit.length < 3) continue;

        if (normCand === normUnit) {
          return formatMatch(u, `${tagPrefix}exact-name`);
        }

        if (normUnit.length >= 4 && normCand.includes(normUnit)) {
          const score = normUnit.length * 2 + normUnit.length / Math.max(normCand.length, 1);
          if (!bestSub || score > bestSub.score) bestSub = { item: u, score };
        } else if (normCand.length >= 4 && normUnit.includes(normCand)) {
          const score = normCand.length * 1.5 + normCand.length / Math.max(normUnit.length, 1);
          if (!bestSub || score > bestSub.score) bestSub = { item: u, score };
        }
      }
    }

    if (bestSub) {
      return formatMatch(bestSub.item, `${tagPrefix}substring-name`);
    }
    return null;
  };

  // ทดสอบข้อความหลักของแผนเองก่อน (rawUnitCell, explicitUnit, bannerTitle, topic)
  const directHit = matchExactOrSubstring([explicitUnit, rawUnitCell, bannerTitle, topic], '');
  if (directHit) return directHit;

  // ระดับที่ 3: เทียบความคล้ายคลึงของคำสำคัญ (Keyword Overlap + 4-gram) กับ unitName และ coreConcept
  const planSignalText = `${rawUnitCell} ${bannerTitle} ${topic} ${keyConcepts}`;
  const planTokens = tokenizeKeywords(planSignalText);
  const planNormNoSpace = normalizeUnitMatchKey(`${rawUnitCell} ${bannerTitle} ${topic} ${keyConcepts}`);
  const planNgrams = extractCharNgrams(planNormNoSpace, 4);
  const planIndCodes = extractIndicatorCodeSet(indicators);

  let bestKw: { item: UnitCatalogItem; score: number } | null = null;

  for (const u of catalog) {
    const nameTokens = tokenizeKeywords(u.unitName);
    const conceptTokens = tokenizeKeywords(u.coreConcept);
    let score = 0;

    for (const tk of planTokens) {
      if (nameTokens.has(tk)) {
        score += 2.5 + Math.min(tk.length, 10) * 0.1;
      } else if (conceptTokens.has(tk)) {
        score += 1.0 + Math.min(tk.length, 10) * 0.05;
      }
    }

    // เสริมด้วย 4-gram ของชื่อหน่วย (รองรับกรณีคำประสมไทยที่แบ่งคำต่างกันเล็กน้อย)
    const unitNorm = normalizeUnitMatchKey(u.unitName);
    const unitNgrams = extractCharNgrams(unitNorm, 4);
    if (unitNgrams.size > 0 && planNgrams.size > 0) {
      let ngramHits = 0;
      for (const ng of unitNgrams) {
        if (planNgrams.has(ng)) ngramHits++;
      }
      const ratio = ngramHits / unitNgrams.size;
      if (ratio >= 0.25) {
        score += ratio * 4.0;
      }
    }

    // ตัวช่วย Tie-breaker จากรหัสตัวชี้วัด (เฉพาะเมื่อมีคะแนนข้อความร่วมด้วย หรือเป็นหน่วยเดียวที่มีตัวชี้วัดนั้น)
    if (planIndCodes.size > 0 && u.indicators) {
      const unitIndCodes = extractIndicatorCodeSet(u.indicators);
      let sharedInd = 0;
      for (const code of planIndCodes) {
        if (unitIndCodes.has(code)) sharedInd++;
      }
      if (sharedInd > 0 && score > 0) {
        score += Math.min(sharedInd, 2) * 0.6;
      }
    }

    if (score >= 2.5 && (!bestKw || score > bestKw.score)) {
      bestKw = { item: u, score };
    }
  }

  if (bestKw) {
    return formatMatch(bestKw.item, 'keyword-overlap');
  }

  // Fallback เสริมสำหรับแถวสัปดาห์ต่อเนื่องภายใต้แถวคั่นกลุ่มแผน (planGroupTitle) เดียวกันในตาราง EDUPLAN
  if (sectionBannerTitle && !isSpecialNonUnitPlan('', '', sectionBannerTitle)) {
    const sectionHit = matchExactOrSubstring([sectionBannerTitle], 'section-banner-');
    if (sectionHit) return sectionHit;
  }

  // Fallback กรณีไฟล์มีหน่วยเดียวใน UnitCatalog (เช่น เอกสาร 1 หน่วยที่ระบุ ชื่อหน่วยการเรียนรู้ + ชั่วโมงต่อหน่วย ไว้ด้านบน)
  if (catalog.length === 1) {
    return formatMatch(catalog[0], 'single-unit-doc');
  }

  return {
    unit: null,
    unitLabel: explicitUnit || rawUnitCell || 'หน่วยการเรียนรู้',
    unitHours: '......',
    matchedBy: 'unmatched',
  };
}

/**
 * ชั้นที่ 1: ตัวแกะฟอร์แมตมาตรฐานของเว็บ (Zero-Token DOM Parser)
 * ตรวจจับตารางแผนการจัดการเรียนรู้รายสัปดาห์ (8 คอลัมน์) และยุบรวมแผน (ต่อ)
 */
export function tryParseStandardTemplateDom(
  html: string,
  fileName: string,
  curriculum: CurriculumData | null
): CourseStructureBatchJob | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  if (tables.length === 0) return null;

  // ค้นหาตาราง 8 คอลัมน์ของแผนรายสัปดาห์
  let targetTable: HTMLTableElement | null = null;
  for (const tbl of tables) {
    const firstRows = Array.from(tbl.querySelectorAll('tr')).slice(0, 3);
    for (const tr of firstRows) {
      const cells = Array.from(tr.querySelectorAll('th, td')).map(c => (c.textContent || '').replace(/\s+/g, ' ').trim());
      if (cells.length >= 7) {
        const joined = cells.join(' | ');
        const hasWeek = /สัปดาห์/.test(joined);
        const hasInd = /ตัวชี้วัด|มาตรฐาน/.test(joined);
        const hasUnit = /หน่วย|เรื่อง/.test(joined);
        const hasObj = /จุดประสงค์/.test(joined);
        const hasMethod = /วิธีจัดการเรียนรู้|กิจกรรมการเรียนรู้|วิธีสอน/.test(joined);
        if (hasWeek && hasInd && hasUnit && (hasObj || hasMethod)) {
          targetTable = tbl;
          break;
        }
      }
    }
    if (targetTable) break;
  }

  if (!targetTable) return null;

  const meta = extractHeaderMetadataFromDom(doc, targetTable);
  const unitCatalogResult = extractUnitCatalogFromDom(doc, targetTable);
  const savedDefaults = getSavedHeaderDefaults();

  interface AccumulatorPlan {
    planNumber: number;
    weeks: number[];
    rawWeekLabels: string[];
    unit: string;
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

  const planMap = new Map<number, AccumulatorPlan>();
  const planOrder: number[] = [];

  let activePlanNumber: number | null = null;
  let activeBannerTitle = '';
  let lastSectionBannerTitle = '';
  let lastKnownUnit = '';
  let autoPlanSeq = 0;

  const rows = Array.from(targetTable.querySelectorAll('tr'));
  for (const tr of rows) {
    const cells = Array.from(tr.querySelectorAll('th, td'));
    if (cells.length === 0) continue;

    const firstCellText = extractCellText(cells[0]);
    // ข้ามแถวหัวตาราง
    if (cells.length >= 7 && /^สัปดาห์ที่$/i.test(firstCellText.replace(/\s+/g, ''))) {
      continue;
    }

    // ตรวจจับแถวคั่นชื่อแผน (colspan เต็มแถว หรือมี 1 เซลล์ หรือขึ้นต้นด้วย "แผนการจัดการเรียนรู้ที่ X")
    const colspan = parseInt(cells[0].getAttribute('colspan') || '1', 10);
    const isBannerRow =
      cells.length === 1 ||
      colspan >= 6 ||
      (cells.length <= 2 && /แผน(?:การจัดการเรียนรู้)?ที่\s*\d+/i.test(firstCellText));

    if (isBannerRow) {
      const bannerText = cells.map(c => extractCellText(c)).join(' ').trim();
      const numMatch = bannerText.match(/แผน(?:การจัดการเรียนรู้)?ที่\s*(\d+)/i);
      if (numMatch) {
        activePlanNumber = parseInt(numMatch[1], 10);
      }
      activeBannerTitle = bannerText;
      lastSectionBannerTitle = bannerText;
      lastKnownUnit = ''; // รีเซ็ตหน่วยเดิมเมื่อขึ้นกลุ่มแผนใหม่เพื่อไม่ให้ปนข้ามหน่วย
      continue;
    }

    if (cells.length < 6) continue;

    const weekCell = extractCellText(cells[0]).trim();
    const indCell = extractCellText(cells[1]).trim();
    const unitTopicCell = extractCellText(cells[2]).trim();
    const objCell = extractCellText(cells[3]).trim();
    const conceptCell = extractCellText(cells[4]).trim();
    const methodCell = extractCellText(cells[5]).trim();
    const mediaCell = cells[6] ? extractCellText(cells[6]).trim() : '';
    const evalCell = cells[7] ? extractCellText(cells[7]).trim() : '';

    // ข้ามแถวว่างเปล่า
    if (!weekCell && !unitTopicCell && !conceptCell) continue;

    // สกัดเลขสัปดาห์ (เช่น "2", "2-3", "สัปดาห์ที่ 4")
    const weekNums = (weekCell.match(/\d+/g) || []).map(n => parseInt(n, 10)).filter(n => !Number.isNaN(n));
    const weekCountInRow =
      weekNums.length >= 2 && weekNums[weekNums.length - 1] >= weekNums[0]
        ? weekNums[weekNums.length - 1] - weekNums[0] + 1
        : 1;

    const parsedUnitTopic = splitUnitAndTopic(unitTopicCell, activeBannerTitle, lastKnownUnit);
    if (parsedUnitTopic.explicitUnit) {
      lastKnownUnit = parsedUnitTopic.explicitUnit;
    }

    let resolvedPlanNum: number;
    if (parsedUnitTopic.explicitPlanNum !== null) {
      resolvedPlanNum = parsedUnitTopic.explicitPlanNum;
    } else if (activePlanNumber !== null) {
      resolvedPlanNum = activePlanNumber;
    } else if (parsedUnitTopic.isContinuation && planOrder.length > 0) {
      resolvedPlanNum = planOrder[planOrder.length - 1];
    } else {
      autoPlanSeq = Math.max(autoPlanSeq + 1, (planOrder[planOrder.length - 1] || 0) + 1);
      resolvedPlanNum = autoPlanSeq;
    }

    // หากชื่อเรื่องมีคำว่า (ต่อ) แต่เลขแผนดันรันใหม่ ให้ยุบรวมเข้ากับแผนก่อนหน้า
    if (parsedUnitTopic.isContinuation && !planMap.has(resolvedPlanNum) && planOrder.length > 0) {
      resolvedPlanNum = planOrder[planOrder.length - 1];
    }

    const kpa = splitKpaObjectives(objCell);

    const existing = planMap.get(resolvedPlanNum);
    if (existing) {
      // ยุบรวมเข้ากับแผนหมายเลขเดียวกัน
      existing.weeks.push(...weekNums);
      if (weekCell) existing.rawWeekLabels.push(weekCell);
      existing.hours += weekCountInRow;
      if (!existing.explicitUnit && parsedUnitTopic.explicitUnit) {
        existing.explicitUnit = parsedUnitTopic.explicitUnit;
        existing.unit = parsedUnitTopic.explicitUnit;
      } else if (!existing.unit && parsedUnitTopic.unit) {
        existing.unit = parsedUnitTopic.unit;
      }
      if (unitTopicCell && !existing.rawUnitCells.includes(unitTopicCell)) {
        existing.rawUnitCells.push(unitTopicCell);
      }
      if (!existing.bannerTitle && activeBannerTitle) {
        existing.bannerTitle = activeBannerTitle;
      }
      if (parsedUnitTopic.topic && !existing.topics.includes(parsedUnitTopic.topic)) {
        existing.topics.push(parsedUnitTopic.topic);
      }
      existing.indicatorsRaw = mergeUniqueMultiline(existing.indicatorsRaw, indCell);
      existing.k_objective = mergeUniqueMultiline(existing.k_objective, kpa.k);
      existing.p_objective = mergeUniqueMultiline(existing.p_objective, kpa.p);
      existing.a_objective = mergeUniqueMultiline(existing.a_objective, kpa.a);
      existing.key_concepts = mergeUniqueMultiline(existing.key_concepts, conceptCell);
      existing.teaching_method = mergeUniqueMultiline(existing.teaching_method, methodCell);
      existing.media_resources = mergeUniqueMultiline(existing.media_resources, mediaCell);
      existing.evaluation_method = mergeUniqueMultiline(existing.evaluation_method, evalCell);
    } else {
      planOrder.push(resolvedPlanNum);
      planMap.set(resolvedPlanNum, {
        planNumber: resolvedPlanNum,
        weeks: [...weekNums],
        rawWeekLabels: weekCell ? [weekCell] : [],
        unit: parsedUnitTopic.unit,
        explicitUnit: parsedUnitTopic.explicitUnit,
        rawUnitCells: unitTopicCell ? [unitTopicCell] : [],
        bannerTitle: activeBannerTitle,
        sectionBannerTitle: lastSectionBannerTitle,
        topics: parsedUnitTopic.topic ? [parsedUnitTopic.topic] : [],
        hours: weekCountInRow,
        indicatorsRaw: indCell,
        k_objective: kpa.k,
        p_objective: kpa.p,
        a_objective: kpa.a,
        key_concepts: conceptCell,
        teaching_method: methodCell,
        media_resources: mediaCell,
        evaluation_method: evalCell,
      });
    }

    // รีเซ็ต banner เฉพาะเมื่อแถวนี้ใช้ไปแล้ว (ถ้าแถวถัดไปไม่มี banner แต่เป็น (ต่อ) จะยังเกาะแผนล่าสุดได้)
    activePlanNumber = null;
    activeBannerTitle = '';
  }

  if (planOrder.length === 0) return null;

  // คำนวณตัวคูณชั่วโมงต่อสัปดาห์หากชั่วโมงรวมของรายวิชามากกว่าจำนวนสัปดาห์รวม (เช่น 40 ชม. / 20 สัปดาห์ = 2 ชม./สัปดาห์)
  const totalWeekUnits = Array.from(planMap.values()).reduce((sum, p) => sum + p.hours, 0);
  const parsedTotalCourseHours = parseInt(meta.totalHours, 10);
  const hoursMultiplier =
    !Number.isNaN(parsedTotalCourseHours) &&
    totalWeekUnits > 0 &&
    parsedTotalCourseHours > totalWeekUnits &&
    parsedTotalCourseHours % totalWeekUnits === 0
      ? parsedTotalCourseHours / totalWeekUnits
      : 1;

  const plans: ExtractedPlanItem[] = planOrder.map((num, idx) => {
    const acc = planMap.get(num)!;
    const { standards, indicators } = buildStandardsAndIndicators(
      acc.indicatorsRaw,
      meta.docIndicatorMap,
      meta.docStandardsMap,
      curriculum
    );

    const combinedTopic = acc.topics.join(' / ').trim() || `แผนการจัดการเรียนรู้ที่ ${idx + 1}`;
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
      unitCatalogResult.units
    );

    const resolvedUnit = matched.unit
      ? matched.unitLabel
      : acc.unit || 'หน่วยการเรียนรู้';
    const resolvedUnitHours = matched.unitHours;

    return {
      id: makeId(`plan_${idx + 1}`),
      planNumber: idx + 1,
      weekLabel: formatWeekLabel(acc.weeks, acc.rawWeekLabels),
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

  return {
    jobId: makeId('batch_job'),
    fileName,
    subjectGroup: meta.subjectGroup || 'วิทยาศาสตร์และเทคโนโลยี',
    courseCode: meta.courseCode || '',
    courseName: meta.courseName || fileName.replace(/\.docx$/i, ''),
    grade: meta.grade || 'ม.2',
    totalHours: meta.totalHours || String(plans.reduce((s, p) => s + p.hours, 0)),
    semester: meta.semester || savedDefaults.semester,
    academicYear: meta.academicYear || savedDefaults.academicYear,
    teacherName: meta.teacherName || savedDefaults.teacherName,
    teacherPosition: savedDefaults.teacherPosition,
    schoolName: savedDefaults.schoolName,
    teachingDate: '………………………………',
    parseSource: 'template-match',
    plans,
  };
}

/**
 * แปลง HTML จาก Mammoth เป็นข้อความ/ตาราง Markdown ที่กระชับสูงสุดสำหรับ AI Fallback
 */
function compactHtmlToMarkdownForAi(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const chunks: string[] = [];

  const children = Array.from(doc.body.children);
  for (const el of children) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      for (const tr of rows) {
        const cells = Array.from(tr.querySelectorAll('th, td')).map(c =>
          extractCellLines(c).join(' ').replace(/\|/g, '/').trim()
        );
        if (cells.some(Boolean)) {
          chunks.push(`| ${cells.join(' | ')} |`);
        }
      }
      chunks.push('');
    } else {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) chunks.push(text);
    }
  }

  return chunks.join('\n').slice(0, 45000);
}

/**
 * ชั้นที่ 2: ตัววิเคราะห์สำรองด้วย AI (AI Smart Extractor Fallback — Fast Mode Only)
 */
async function parseWithAiFallback(
  html: string,
  fileName: string,
  curriculum: CurriculumData | null,
  onStatus?: (msg: string) => void
): Promise<CourseStructureBatchJob> {
  onStatus?.('กำลังใช้ AI โหมดด่วนวิเคราะห์โครงสร้างรายวิชาจากไฟล์ของคุณ...');

  const compactText = compactHtmlToMarkdownForAi(html);
  const savedDefaults = getSavedHeaderDefaults();

  // สกัด UnitCatalog จาก DOM (Tier 1 -> Tier 2) เก็บไว้เสริมความแม่นยำหลัง AI สกัดเสร็จ
  const domParser = new DOMParser();
  const docForCatalog = domParser.parseFromString(html, 'text/html');
  const domUnitCatalog = extractUnitCatalogFromDom(docForCatalog).units;

  const systemInstruction = `คุณคือผู้เชี่ยวชาญวิเคราะห์โครงสร้างรายวิชาและกำหนดการสอนของครูไทย
หน้าที่ของคุณคือสกัดข้อมูลรายวิชาและแยกแยะรายการ "แผนการจัดการเรียนรู้" ทุกแผนออกจากเอกสารโครงสร้างรายวิชาที่ได้รับ
หากแผนใดต่อเนื่องหลายสัปดาห์หรือมีคำว่า "(ต่อ)" ให้ยุบรวมเป็นแผนเดียวกันและบวกจำนวนชั่วโมงเข้าด้วยกัน
สำหรับฟิลด์ "unit" และ "unitHours" ของแต่ละแผน:
- ให้ตรวจสอบหา "ชื่อหน่วยการเรียนรู้" (unit) และ "ชั่วโมงต่อหน่วย" (unitHours) จากตารางโครงสร้างรายวิชา/ตารางหน่วยการเรียนรู้ หรือข้อความที่มีคำว่า "ชื่อหน่วยการเรียนรู้", "หน่วยการเรียนรู้", "ชั่วโมงต่อหน่วย", "เวลา (ชม.)", "เวลาเรียน (ชม.)", "จำนวนชั่วโมงต่อหน่วย", "เวลา (ชั่วโมง)"
- รูปแบบ "unit" ให้ระบุเป็น "[เลขหน่วย] [ชื่อหน่วยการเรียนรู้]" (เช่น "1 กฎหมายดิจิทัลและความเป็นพลเมืองดิจิทัล") หรือชื่อหน่วยเต็มโดยไม่ซ้ำคำว่า "หน่วยการเรียนรู้ที่"
- รูปแบบ "unitHours" ให้ส่งเฉพาะตัวเลข (เช่น "2", "7") เท่านั้น หากไม่พบจำนวนชั่วโมงต่อหน่วยในเอกสาร หรือเป็นแผนพิเศษที่ไม่อยู่ในหน่วยการเรียนรู้ (เช่น ปฐมนิเทศ, สอบกลางภาค, สอบปลายภาค) ให้ส่งค่าว่าง "" กลับมาเท่านั้น (ห้ามเดาตัวเลขเอง)
สำหรับฟิลด์ k_objective, p_objective, a_objective ต้องจัดรูปแบบให้เป็นไปตาม STRICT_KPA_RULES อย่างเคร่งครัด 100%
ตอบกลับเป็น JSON Object เท่านั้น ห้ามมีข้อความอื่นนอก JSON

${STRICT_KPA_RULES}`;

  const prompt = `วิเคราะห์โครงสร้างรายวิชาต่อไปนี้และสกัดข้อมูลออกมาเป็น JSON ตามโครงสร้างนี้:
{
  "subjectGroup": "กลุ่มสาระการเรียนรู้ (เช่น วิทยาศาสตร์และเทคโนโลยี)",
  "courseCode": "รหัสวิชา (เช่น ว22101)",
  "courseName": "ชื่อรายวิชาเท่านั้น (ดึงจากคำว่า รายวิชา เท่านั้น ห้ามติดรหัสวิชา กลุ่มสาระ ระดับชั้น หรือข้อความอื่น)",
  "grade": "ระดับชั้น (เช่น ป.4 หรือ ม.2)",
  "totalHours": "จำนวนชั่วโมงรวม (ตัวเลข)",
  "semester": "ภาคเรียน (เช่น 1 หรือ 2)",
  "academicYear": "ปีการศึกษา พ.ศ. (เช่น 2569)",
  "teacherName": "ชื่อผู้สอนเท่านั้น (ดึงจากคำว่า ผู้สอน เท่านั้น ห้ามติดจำนวนหน่วยกิต ตำแหน่ง หรือข้อความอื่น ถ้าไม่มีให้เว้นว่าง)",
  "plans": [
    {
      "planNumber": 1,
      "weekLabel": "สัปดาห์ที่ 1 หรือ สัปดาห์ที่ 2-3",
      "unit": "ชื่อหน่วยการเรียนรู้ (เช่น 1 กฎหมายดิจิทัลและความเป็นพลเมืองดิจิทัล ดึงจากตารางโครงสร้างหน่วยหรือข้อความที่มีคำว่า ชื่อหน่วยการเรียนรู้ / หน่วยที่)",
      "unitHours": "จำนวนชั่วโมงต่อหน่วยการเรียนรู้ (ตัวเลขเท่านั้น เช่น 2 หรือ 7 ดึงจากคอลัมน์ เวลา (ชม.) / ชั่วโมงต่อหน่วย / เวลาเรียน (ชม.) หากไม่พบหรือเป็น ปฐมนิเทศ/สอบกลางภาค/สอบปลายภาค ให้ส่งค่าว่าง \"\")",
      "topic": "ชื่อแผน / เรื่อง",
      "hours": 1,
      "standards": "มาตรฐานการเรียนรู้ (เช่น ว 4.2)",
      "indicators": "ตัวชี้วัด (เช่น ว 4.2 ม.2/1)",
      "k_objective": "จุดประสงค์ด้านความรู้ (K) ขึ้นต้นด้วย 'นักเรียน...' และห้ามใช้คำว่า 'และ' เด็ดขาด",
      "p_objective": "จุดประสงค์ด้านทักษะกระบวนการ (P) ขึ้นต้นด้วย 'นักเรียน...' และห้ามใช้คำว่า 'และ' เด็ดขาด",
      "a_objective": "จุดประสงค์ด้านคุณลักษณะอันพึงประสงค์ (A) ขึ้นต้นด้วย 'นักเรียน...' หากมีหลายข้อให้แยกข้อ 1., 2. ห้ามใช้คำว่า 'และ' เด็ดขาด",
      "key_concepts": "หัวข้อ / สาระสำคัญ",
      "teaching_method": "วิธีจัดการเรียนรู้ (เช่น Active Learning, GPAS 5 Steps, 5E)",
      "media_resources": "สื่อ / แหล่งเรียนรู้",
      "evaluation_method": "วิธีการวัดและประเมินผล"
    }
  ]
}

${STRICT_KPA_RULES}

ข้อมูลจากไฟล์เอกสาร (${fileName}):
${compactText}`;

  const result = await callGeminiByokFastOnly(prompt, systemInstruction, 8192, 'application/json');
  const cleanJson = sanitizeJsonString(result.text);
  const parsed = JSON.parse(cleanJson);

  const rawPlans: any[] = Array.isArray(parsed?.plans) ? parsed.plans : [];
  if (rawPlans.length === 0) {
    throw new Error('ไม่พบรายการแผนการจัดการเรียนรู้ในไฟล์ที่อัปโหลด กรุณาตรวจสอบไฟล์โครงสร้างรายวิชา');
  }

  const emptyMap = new Map<string, string>();
  const plans: ExtractedPlanItem[] = rawPlans.map((p, idx) => {
    const rawInd = String(p.indicators || '').trim();
    const rawStd = String(p.standards || '').trim();
    const enriched = buildStandardsAndIndicators(rawInd || rawStd, emptyMap, emptyMap, curriculum);
    const stdFinal =
      enriched.standards && enriched.standards !== '-'
        ? enriched.standards
        : rawStd
          ? enrichStandardsString(rawStd, curriculum || undefined)
          : '-';

    let kObj = String(p.k_objective || '').trim();
    let pObj = String(p.p_objective || '').trim();
    let aObj = String(p.a_objective || '').trim();
    if ((!pObj || pObj === '-') && (!aObj || aObj === '-') && kObj && kObj !== '-') {
      const split = splitKpaObjectives(kObj);
      if (split.p || split.a) {
        kObj = split.k;
        pObj = split.p;
        aObj = split.a;
      }
    }

    const aiUnit = String(p.unit || '').trim();
    const aiTopic = String(p.topic || `แผนการจัดการเรียนรู้ที่ ${idx + 1}`).trim();
    const aiConcepts = String(p.key_concepts || '-').trim();
    let finalUnit = aiUnit || 'หน่วยการเรียนรู้';
    let finalUnitHours = isSpecialNonUnitPlan(aiUnit, aiTopic, '')
      ? '......'
      : normalizeUnitHoursValue(p.unitHours);

    if (!isSpecialNonUnitPlan(aiUnit, aiTopic, '') && domUnitCatalog.length > 0) {
      const domMatch = matchPlanToUnitCatalog(
        {
          rawUnitCell: aiUnit,
          explicitUnit: extractExplicitUnitNumber(aiUnit) !== null ? aiUnit : '',
          topic: aiTopic,
          keyConcepts: aiConcepts,
          indicators: rawInd,
        },
        domUnitCatalog
      );
      if (domMatch.unit) {
        finalUnit = domMatch.unitLabel;
        if (domMatch.unitHours !== '......') {
          finalUnitHours = domMatch.unitHours;
        }
      }
    }

    return {
      id: makeId(`ai_plan_${idx + 1}`),
      planNumber: Number(p.planNumber) || idx + 1,
      weekLabel: String(p.weekLabel || `สัปดาห์ที่ ${idx + 1}`).trim(),
      unit: finalUnit,
      unitHours: finalUnitHours,
      topic: aiTopic,
      hours: Math.max(1, Number(p.hours) || 1),
      standards: stdFinal,
      indicators: enriched.indicators !== '-' ? enriched.indicators : rawInd || '-',
      k_objective: kObj || '-',
      p_objective: pObj || '-',
      a_objective: aObj || '-',
      key_concepts: aiConcepts,
      teaching_method: String(p.teaching_method || 'Active Learning').trim(),
      media_resources: String(p.media_resources || '-').trim(),
      evaluation_method: String(p.evaluation_method || '-').trim(),
      selected: true,
      status: 'idle',
    };
  });

  return {
    jobId: makeId('batch_job'),
    fileName,
    subjectGroup: String(parsed.subjectGroup || 'วิทยาศาสตร์และเทคโนโลยี').trim(),
    courseCode: String(parsed.courseCode || '').trim(),
    courseName: cleanExtractedCourseName(String(parsed.courseName || '')) || fileName.replace(/\.docx$/i, ''),
    grade: String(parsed.grade || 'ม.2').trim(),
    totalHours: String(parsed.totalHours || plans.reduce((s, p) => s + p.hours, 0)).trim(),
    semester: String(parsed.semester || savedDefaults.semester).trim(),
    academicYear: String(parsed.academicYear || savedDefaults.academicYear).trim(),
    teacherName: cleanExtractedTeacherName(String(parsed.teacherName || '')) || savedDefaults.teacherName,
    teacherPosition: savedDefaults.teacherPosition,
    schoolName: savedDefaults.schoolName,
    teachingDate: '………………………………',
    parseSource: 'ai-fallback',
    plans,
  };
}

/**
 * ฟังก์ชันหลักสำหรับวิเคราะห์ไฟล์โครงสร้างรายวิชา (.docx) แบบ 2 ชั้น
 */
export async function parseCourseStructureDocx(
  file: File,
  onStatus?: (msg: string) => void
): Promise<CourseStructureBatchJob> {
  const MAX_DOCX_BYTES = 15 * 1024 * 1024;
  if (file.size > MAX_DOCX_BYTES) {
    throw new Error('ไฟล์มีขนาดใหญ่เกินไป (รองรับไฟล์ .docx ขนาดไม่เกิน 15 MB)');
  }
  onStatus?.('กำลังอ่านโครงสร้างตารางจากไฟล์ Word (.docx)...');
  const arrayBuffer = await file.arrayBuffer();

  // แปลง .docx เป็น HTML ด้วย mammoth (Lazy-load เฉพาะตอนอัปโหลดไฟล์) โดยตัดรูปภาพออกทั้งหมด
  const { default: mammoth } = await import('mammoth');
  const mammothRes = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
    }
  );

  let curriculum: CurriculumData | null = null;
  try {
    curriculum = await loadCurriculum();
  } catch {
    // ignore if curriculum fails to load
  }

  // ชั้นที่ 1: Zero-Token DOM Parser
  const domParsed = tryParseStandardTemplateDom(mammothRes.value, file.name, curriculum);
  if (domParsed && domParsed.plans.length > 0) {
    return domParsed;
  }

  // ชั้นที่ 2: AI Smart Extractor Fallback (BYOK Fast Mode Only)
  return await parseWithAiFallback(mammothRes.value, file.name, curriculum, onStatus);
}

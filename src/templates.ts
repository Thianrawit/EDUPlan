/**
 * EduPlan AI — Prompt Templates & Parser
 * ============================================================
 * สอดคล้องกับแม่แบบมาตรฐานราชการ 11 หัวข้อ
 * ============================================================
 */

import { type Indicator, enrichStandardsString, findStandardByCode } from './curriculum';
import {
  formatRubricDomainsLabel,
  getRubricDomains,
  type LessonPlanData,
  type EvaluationRow,
  type RubricData,
  type RubricCriterion,
  type MultiRubricData,
  type RubricDomain,
  type RubricLevelCount,
  type RubricInstrumentTable,
  type RubricCriterionRow,
  type RubricExtractionResult,
} from './types';

const EVAL_DOMAIN_DEFAULTS: Record<
  'K' | 'P' | 'A',
  { dimension: string; method: string; tool: string; criteria: string }
> = {
  K: {
    dimension: 'ด้านความรู้ (K)',
    method: 'ตรวจใบงาน',
    tool: 'แบบประเมินใบงาน',
    criteria: 'ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป',
  },
  P: {
    dimension: 'ด้านทักษะและกระบวนการ (P)',
    method: 'ตรวจภาระงาน/สังเกตการปฏิบัติกิจกรรม',
    tool: 'แบบประเมินทักษะและกระบวนการ',
    criteria: 'ผ่านเกณฑ์ระดับคุณภาพดีขึ้นไป',
  },
  A: {
    dimension: 'ด้านคุณลักษณะอันพึงประสงค์ (A)',
    method: 'สังเกตพฤติกรรมในชั้นเรียน',
    tool: 'แบบสังเกตพฤติกรรมคุณลักษณะอันพึงประสงค์',
    criteria: 'ผ่านเกณฑ์ระดับคุณภาพดีขึ้นไป',
  },
};

function detectEvalDomain(row: Partial<EvaluationRow>, fallbackIdx: number): 'K' | 'P' | 'A' {
  const dim = String(row.dimension || '').trim();
  if (/\(\s*K\s*\)|ด้านความรู้|ความรู้|พุทธิพิสัย|^K\b|ด้าน\s*K/i.test(dim)) return 'K';
  if (/\(\s*P\s*\)|ทักษะ|กระบวนการ|ทักษะพิสัย|^P\b|ด้าน\s*P/i.test(dim)) return 'P';
  if (/\(\s*A\s*\)|คุณลักษณะ|เจตคติ|จิตพิสัย|^A\b|ด้าน\s*A/i.test(dim)) return 'A';

  const obj = String(row.objective || '').trim();
  if (/\(\s*K\s*\)/i.test(obj)) return 'K';
  if (/\(\s*P\s*\)/i.test(obj)) return 'P';
  if (/\(\s*A\s*\)/i.test(obj)) return 'A';

  if (fallbackIdx === 0) return 'K';
  if (fallbackIdx === 1) return 'P';
  return 'A';
}

function isPureEvalDomainHeader(line: string): boolean {
  return /^(?:ด้านความรู้|ความรู้|ด้านทักษะ(?:และ)?กระบวนการ|ทักษะ(?:และ)?กระบวนการ|ด้านทักษะ|ด้านคุณลักษณะ(?:อันพึงประสงค์)?|คุณลักษณะ(?:อันพึงประสงค์)?|ด้านเจตคติ|เจตคติ)(?:\s*\(\s*[KPA]\s*\))?\s*[:：\-]?$/i.test(
    line.trim()
  );
}

/**
 * ตัวกรองกันหลุดฝั่ง Client สำหรับตารางข้อ 9 (evaluation_rows):
 * จัดกลุ่มและยุบรวมแถวที่มีด้านเดียวกัน (K, P, A) กลับเป็น 3 แถวมาตรฐานเสมอ
 * โดยต่อจุดประสงค์หลายข้อขึ้นบรรทัดใหม่ภายในเซลล์เดียวกัน และคงวิธีการวัด/เครื่องมือวัด/เกณฑ์ 1 ชุดต่อด้าน
 */
export function normalizeEvaluationRows(
  rows: EvaluationRow[] | null | undefined,
  fallbackObjectives?: { k_objective?: string; p_objective?: string; a_objective?: string }
): EvaluationRow[] {
  const buckets: Record<
    'K' | 'P' | 'A',
    {
      objectives: string[];
      seenNorm: Set<string>;
      method: string;
      tool: string;
      criteria: string;
    }
  > = {
    K: { objectives: [], seenNorm: new Set(), method: '', tool: '', criteria: '' },
    P: { objectives: [], seenNorm: new Set(), method: '', tool: '', criteria: '' },
    A: { objectives: [], seenNorm: new Set(), method: '', tool: '', criteria: '' },
  };

  const pushObjectiveLines = (domain: 'K' | 'P' | 'A', rawObj: string) => {
    const lines = String(rawObj || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l.length > 0 && l !== '-' && !isPureEvalDomainHeader(l));

    for (const line of lines) {
      const norm = line.replace(/\s+/g, ' ').toLowerCase();
      if (!buckets[domain].seenNorm.has(norm)) {
        buckets[domain].seenNorm.add(norm);
        buckets[domain].objectives.push(line);
      }
    }
  };

  if (Array.isArray(rows) && rows.length > 0) {
    rows.forEach((rawRow, idx) => {
      if (!rawRow || typeof rawRow !== 'object') return;
      const domain = detectEvalDomain(rawRow, idx);
      const b = buckets[domain];

      pushObjectiveLines(domain, rawRow.objective || '');

      const m = String(rawRow.method || '').trim();
      if (!b.method && m && m !== '-') b.method = m;

      const t = String(rawRow.tool || '').trim();
      if (!b.tool && t && t !== '-') b.tool = t;

      const c = String(rawRow.criteria || '').trim();
      if (!b.criteria && c && c !== '-') b.criteria = c;
    });
  }

  const fallbackMap: Record<'K' | 'P' | 'A', string> = {
    K: fallbackObjectives?.k_objective || '',
    P: fallbackObjectives?.p_objective || '',
    A: fallbackObjectives?.a_objective || '',
  };

  const orderedDomains: Array<'K' | 'P' | 'A'> = ['K', 'P', 'A'];
  return orderedDomains.map(domain => {
    const b = buckets[domain];
    const def = EVAL_DOMAIN_DEFAULTS[domain];
    if (b.objectives.length === 0 && fallbackMap[domain]) {
      pushObjectiveLines(domain, fallbackMap[domain]);
    }
    return {
      dimension: def.dimension,
      objective: b.objectives.length > 0 ? b.objectives.join('\n') : '-',
      method: b.method || def.method,
      tool: b.tool || def.tool,
      criteria: b.criteria || def.criteria,
    };
  });
}

export interface LessonPlanInput {
  planName: string;
  gradeLevel: string;
  subject: string;
  courseCode?: string;
  subjectName?: string;
  unit: string;
  unitHours?: string;
  topic: string;
  durationMinutes: number;
  durationText: string;
  selectedIndicators: Indicator[];
  selectedStandards?: { code: string; title: string; strand?: string }[];
  objectiveMode: 'kpa' | 'custom';
  kpaK: string;
  kpaP: string;
  kpaA: string;
  customObjective: string;
  teachingMethod: string;
  competencies: string[];
  classroomAtmosphere: string;
  planDirections: string[];
  additionalNotes: string;
  isEarlyChildhood: boolean;
  earlyChildhoodDomains: string[];
  // Optional Header fields
  school?: string;
  semester?: string;
  date?: string;
  month?: string;
  academicYear?: string;
  buddhistYear?: string;
  teacherName?: string;
  teacherPosition?: string;
}

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

export function getCurrentThaiDate() {
  const d = new Date();
  const day = String(d.getDate());
  const month = THAI_MONTHS[d.getMonth()];
  const bYear = String(d.getFullYear() + 543);
  return { day, month, bYear };
}

/**
 * กฎเหล็กการเขียนจุดประสงค์การเรียนรู้ K-P-A (ใช้ร่วมกันทุกโหมด ทุกหัวข้อ)
 */
export const STRICT_KPA_RULES = `[กฎเหล็กการเขียนจุดประสงค์การเรียนรู้ K-P-A (STRICT_KPA_RULES — ห้ามละเมิดเด็ดขาด)]
1. โครงสร้างประโยคบังคับ: จุดประสงค์การเรียนรู้ทุกข้อในด้านความรู้ (K), ด้านทักษะและกระบวนการ (P), และด้านคุณลักษณะอันพึงประสงค์ (A) ต้องเขียนเป็นประโยคสมบูรณ์รูปแบบ "ประธาน + กริยา + กรรม (+ เกณฑ์/ส่วนขยาย)" โดยต้องขึ้นต้นด้วยคำว่า "นักเรียน..." เสมอ (ห้ามละประธาน และห้ามใช้คำอื่นแทน "นักเรียน")
2. ข้อห้ามเด็ดขาด — ห้ามใช้คำว่า "และ":
   - ห้ามมีคำว่า "และ" ปรากฏในประโยคจุดประสงค์ K, P, A โดยเด็ดขาด
   - หากมีพฤติกรรม ทักษะ หรือคุณลักษณะมากกว่า 1 อย่าง ต้องแยกออกเป็นข้อๆ (เช่น "1. นักเรียน...", "2. นักเรียน...") โดยแต่ละข้อขึ้นต้นด้วย "นักเรียน..." และวัดพฤติกรรมเดี่ยวที่ชัดเจน
3. ตัวอย่างต้นแบบ (Few-Shot Examples — ต้องยึดตามนี้อย่างเคร่งครัด):
   - ตัวอย่างที่ถูกต้อง:
     * ด้านความรู้ (K): "นักเรียนสามารถอธิบายความหมายของสัญลักษณ์สัญญาอนุญาตทางลิขสิทธิ์แต่ละประเภทได้ถูกต้อง"
     * ด้านทักษะและกระบวนการ (P): "นักเรียนสามารถเขียนวิเคราะห์ข่าวระบุข้อกฎหมาย พ.ร.บ.คอมพิวเตอร์ ที่เกี่ยวข้องได้ถูกต้อง"
     * ด้านคุณลักษณะอันพึงประสงค์ (A): "นักเรียนมีความรับผิดชอบส่งข้อสอบตรงเวลา"
     * กรณีมีหลายคุณลักษณะ (ต้องแยกข้อ ห้ามเชื่อมด้วย "และ"):
       1. นักเรียนมีความรับผิดชอบส่งข้อสอบตรงเวลา
       2. นักเรียนมีความซื่อสัตย์ในการทำแบบทดสอบ
       3. นักเรียนมีวินัยในการเรียน
   - ตัวอย่างที่ผิด (ห้ามเขียนเด็ดขาด):
     * ❌ "อธิบายความหมายของสัญลักษณ์ลิขสิทธิ์ได้ถูกต้อง" (ผิด: ไม่มีประธาน "นักเรียน")
     * ❌ "นักเรียนสามารถอธิบายความหมายและยกตัวอย่างสัญลักษณ์ลิขสิทธิ์ได้" (ผิด: ใช้คำว่า "และ" ต้องแยกเป็น 2 ข้อ)
     * ❌ "นักเรียนมีความรับผิดชอบและตรงต่อเวลา" (ผิด: ใช้คำว่า "และ" ต้องแยกเป็น 2 ข้อ)`;

/**
 * กฎเหล็กการใช้ประธานในกิจกรรมการเรียนรู้ (ใช้ร่วมกันทุกโหมด ทุกหัวข้อ)
 */
export const STRICT_ACTIVITY_SUBJECT_RULES = `[กฎเหล็กการใช้ประธานในกิจกรรมการเรียนรู้ (STRICT_ACTIVITY_SUBJECT_RULES — ห้ามละเมิดเด็ดขาด)]
1. ระบุประธานชัดเจนทุกขั้นตอน: ทุกข้อย่อยของกิจกรรมการเรียนรู้ ขั้นตอนการสอน และกิจกรรมเสนอแนะ ต้องระบุประธานเป็น "นักเรียน" หรือ "ครู" ให้ชัดเจน หลีกเลี่ยงการเขียนประโยคลอยๆ ที่ไม่มีประธาน (เช่น ห้ามเขียน "มีการแบ่งกลุ่มทำกิจกรรม", "ดำเนินการอภิปราย", "ทำการสรุปบทเรียน")
2. ยึด "นักเรียน" เป็นประธานหลัก (Student-Centered Learning):
   - ในส่วนกิจกรรมการเรียนรู้ (ข้อ 7) ขั้นตอนส่วนใหญ่ต้องเขียนโดยให้ "นักเรียน" เป็นประธานและเป็นผู้ลงมือปฏิบัติจริง เช่น "นักเรียนร่วมกันวิเคราะห์กรณีศึกษา...", "นักเรียนสืบค้นข้อมูล...", "นักเรียนลงมือสร้างชิ้นงาน...", "นักเรียนนำเสนอผลการอภิปรายหน้าชั้นเรียน...", "นักเรียนร่วมกันสรุปองค์ความรู้..."
3. ใช้ "ครู" นำเฉพาะกรณีที่จำเป็นจริง:
   - อนุญาตให้ใช้ "ครู" เป็นประธานได้ในบทบาทการนำเข้าสู่บทเรียน การอธิบายเนื้อหาหลัก การตั้งคำถามกระตุ้น การให้คำแนะนำ หรือการมอบหมายงาน/ประเมินผล เช่น:
     * "ครูอธิบายหลักการและยกตัวอย่างประกอบ..."
     * "ครูตั้งคำถามกระตุ้นความคิดเพื่อเชื่อมโยงเข้าสู่บทเรียน..."
     * "ครูมอบหมายให้นักเรียนทำแบบทดสอบเก็บท้ายบทเรียน"`;

/**
 * กฎเหล็กตารางข้อ 9 "การวัดผลประเมินผล" — ล็อก 3 แถว (K, P, A) ด้านละ 1 เครื่องมือวัด
 * รองรับทั้งกรณีใช้เครื่องมือร่วมกันระหว่าง K กับ P และกรณีแยก 3 เครื่องมือชัดเจน
 */
export const STRICT_EVALUATION_TABLE_RULES = `[กฎเหล็กตารางข้อ 9 "การวัดผลประเมินผล" (STRICT_EVALUATION_TABLE_RULES — ห้ามละเมิดเด็ดขาด)]
1. ล็อกจำนวนแถวเป็น 3 แถวพอดีตามด้าน (1 ด้าน = 1 แถว = 1 วิธีการวัด / 1 เครื่องมือวัด / 1 เกณฑ์การวัด):
   - ตารางข้อ 9 ("evaluation_rows") ต้องมี **3 แถวพอดีเท่านั้น** เรียงตามลำดับ:
     * แถวที่ 1 ("dimension": "ด้านความรู้ (K)"): รวมจุดประสงค์ด้านความรู้ (K) ทุกข้อไว้ในช่อง "objective" เดียวกัน
     * แถวที่ 2 ("dimension": "ด้านทักษะและกระบวนการ (P)"): รวมจุดประสงค์ด้านทักษะและกระบวนการ (P) ทุกข้อไว้ในช่อง "objective" เดียวกัน
     * แถวที่ 3 ("dimension": "ด้านคุณลักษณะอันพึงประสงค์ (A)"): รวมจุดประสงค์ด้านคุณลักษณะอันพึงประสงค์ (A) ทุกข้อไว้ในช่อง "objective" เดียวกัน
   - ไม่ว่าแต่ละด้าน (K, P, A) จะมีจุดประสงค์กี่ข้อก็ตาม (เช่น K มี 2 ข้อ, P มี 2 ข้อ, A มี 3 ข้อ) **ห้ามแตกเป็นหลายแถวเด็ดขาด** ให้รวบจุดประสงค์ทั้งหมดของด้านนั้นใส่ในฟิลด์ "objective" ของแถวนั้น โดยคั่นแต่ละข้อด้วย "\\n" (ขึ้นบรรทัดใหม่) และใช้ **วิธีการวัด 1 อย่าง + เครื่องมือวัด 1 ชิ้น + เกณฑ์การวัด 1 เกณฑ์** ต่อด้านเท่านั้น
   - ข้อความจุดประสงค์ทุกข้อใน "objective" ต้องสอดคล้องตรงกับข้อ 4 (จุดประสงค์การเรียนรู้) ของแผนนั้นทุกข้อ พร้อมเลขข้อและวงเล็บด้าน "(K)", "(P)", "(A)" ท้ายประโยค
2. รองรับ 2 กรณีตามบริบทจริงของบทเรียน:
   - กรณีที่ 1 — เรื่องที่วัด K และ P ร่วมกันได้ด้วยชิ้นงาน/ใบงาน/แบบทดสอบเดียวกัน:
     * คงโครงสร้าง 3 แถว (แถว K, แถว P, แถว A) ไว้เหมือนเดิม แต่ในแถว K และแถว P ให้ระบุ "method" (วิธีการวัด) และ "tool" (เครื่องมือวัด) เป็น **ข้อความเดียวกันเป๊ะๆ** (เพื่อให้ระบบสร้าง Rubric ยุบรวมเป็นตารางรูบริกเดียวกันได้อัตโนมัติ)
     * ตัวอย่าง (K และ P ใช้เครื่องมือเดียวกัน):
       - แถว K: objective: "1. นักเรียนสามารถอธิบายความหมายของสัญลักษณ์สัญญาอนุญาตทางลิขสิทธิ์ได้ (K)\\n2. นักเรียนสามารถอธิบายเงื่อนไขการนำผลงานไปใช้ประโยชน์ได้อย่างถูกต้อง (K)" | method: "ตรวจใบงาน เรื่อง การวิเคราะห์กรณีศึกษาการใช้สัญญาอนุญาตลิขสิทธิ์" | tool: "แบบประเมินใบงาน เรื่อง การวิเคราะห์กรณีศึกษาการใช้สัญญาอนุญาตลิขสิทธิ์" | criteria: "ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป"
       - แถว P: objective: "3. นักเรียนสามารถวิเคราะห์สถานการณ์เลือกใช้สัญลักษณ์สัญญาอนุญาตทางลิขสิทธิ์ได้ถูกต้องเหมาะสม (P)" | method: "ตรวจใบงาน เรื่อง การวิเคราะห์กรณีศึกษาการใช้สัญญาอนุญาตลิขสิทธิ์" | tool: "แบบประเมินใบงาน เรื่อง การวิเคราะห์กรณีศึกษาการใช้สัญญาอนุญาตลิขสิทธิ์" | criteria: "ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป"
       - แถว A: objective: "4. นักเรียนมีความตระหนักในการใช้งานเทคโนโลยีสารสนเทศอย่างมีวินัย (A)" | method: "สังเกตพฤติกรรมและการมีส่วนร่วมในการอภิปรายและการส่งงาน" | tool: "แบบสังเกตพฤติกรรมคุณลักษณะอันพึงประสงค์" | criteria: "ผ่านเกณฑ์ระดับคุณภาพดีขึ้นไป"
   - กรณีที่ 2 — เรื่องที่ใช้เครื่องมือวัดแยกแต่ละด้านชัดเจนทั้ง 3 ด้าน:
     * แยกวิธีการวัดและเครื่องมือวัดของ K, P, A อย่างชัดเจนด้านละ 1 เครื่องมือ
     * ตัวอย่าง (แยก 3 เครื่องมือ):
       - แถว K: objective: "1. นักเรียนมีความเข้าใจเกี่ยวกับการเขียนอัลกอริทึมด้วยภาษาธรรมชาติได้อย่างถูกต้อง (K)" | method: "ตรวจแบบทดสอบ" | tool: "แบบประเมินแบบทดสอบ" | criteria: "ได้คะแนนไม่ต่ำกว่า 60%"
       - แถว P: objective: "2. นักเรียนกำหนดสัญลักษณ์ผังงานได้อย่างถูกต้อง (P)\\n3. นักเรียนเขียนภาพผังงานขององค์ประกอบแนวคิดเชิงคำนวณได้ (P)" | method: "ตรวจภาระงานในสมุด" | tool: "แบบประเมินภาระงาน" | criteria: "ได้คะแนนไม่ต่ำกว่า 80%"
       - แถว A: objective: "4. นักเรียนมีวินัยในการเรียน (A)\\n5. นักเรียนใฝ่เรียนรู้ในการทำกิจกรรม (A)\\n6. นักเรียนมุ่งมั่นในการทำงาน (A)" | method: "สังเกตพฤติกรรมในการทำแบบฝึกหัด" | tool: "แบบประเมินคุณลักษณะอันพึงประสงค์" | criteria: "ได้คะแนนไม่ต่ำกว่า 80%"`;

/**
 * กำหนดขั้นตอนกิจกรรมการเรียนรู้ตามรูปแบบการสอนที่เลือกอย่างเคร่งครัด
 */
export function getTeachingMethodGuidelines(methodName: string): string {
  const m = (methodName || '').toLowerCase();
  if (m.includes('5e') || m.includes('สืบเสาะ')) {
    return `รูปแบบการจัดการเรียนรู้แบบสืบเสาะหาความรู้ (5E) ต้องมี 5 ขั้นตอนครบถ้วนตามลำดับ ดังนี้:
1. ขั้นสร้างความสนใจ (Engagement) (ระบุเวลา เช่น ... นาที)
2. ขั้นสำรวจและค้นหา (Exploration) (ระบุเวลา เช่น ... นาที)
3. ขั้นอธิบายและลงข้อสรุป (Explanation) (ระบุเวลา เช่น ... นาที)
4. ขั้นขยายความรู้ (Elaboration) (ระบุเวลา เช่น ... นาที)
5. ขั้นประเมินผล (Evaluation) (ระบุเวลา เช่น ... นาที)`;
  }
  if (m.includes('gpas') || m.includes('5 steps')) {
    return `รูปแบบ GPAS 5 Steps ต้องมี 5 ขั้นตอนครบถ้วนตามลำดับ ดังนี้:
1. ขั้นสังเกต รวบรวมข้อมูล (Gathering: G) (ระบุเวลา)
2. ขั้นคิดวิเคราะห์และสรุปความรู้ (Processing: P) (ระบุเวลา)
3. ขั้นปฏิบัติและนำไปประยุกต์ใช้ (Applying and Constructing the Knowledge: A1) (ระบุเวลา)
4. ขั้นสื่อสารและนำเสนอ (Applying the Communication Skill: A2) (ระบุเวลา)
5. ขั้นประเมินเพื่อเพิ่มคุณค่าบริการสังคมและจิตสาธารณะ (Self-Regulating: S) (ระบุเวลา)`;
  }
  if (m.includes('problem-based') || (m.includes('pbl') && m.includes('problem'))) {
    return `รูปแบบ Problem-Based Learning (PBL) ต้องมี 6 ขั้นตอนครบถ้วน ดังนี้:
1. ขั้นกำหนดปัญหา (ระบุเวลา)
2. ขั้นทำความเข้าใจปัญหา (ระบุเวลา)
3. ขั้นดำเนินการศึกษาค้นคว้า (ระบุเวลา)
4. ขั้นสังเคราะห์ความรู้ (ระบุเวลา)
5. ขั้นสรุปและประเมินค่าของคำตอบ (ระบุเวลา)
6. ขั้นนำเสนอและประเมินผลงาน (ระบุเวลา)`;
  }
  if (m.includes('project-based') || (m.includes('pbl') && m.includes('project'))) {
    return `รูปแบบ Project-Based Learning (PBL) ต้องมี 5 ขั้นตอนครบถ้วน ดังนี้:
1. ขั้นกำหนดและเลือกหัวข้อโครงงาน (ระบุเวลา)
2. ขั้นวางแผนและออกแบบโครงงาน (ระบุเวลา)
3. ขั้นลงมือปฏิบัติตามแผนโครงงาน (ระบุเวลา)
4. ขั้นสรุปผลและสะท้อนคิด (ระบุเวลา)
5. ขั้นนำเสนอผลงานและประเมินผลโครงงาน (ระบุเวลา)`;
  }
  if (m.includes('game') || m.includes('เกม')) {
    return `รูปแบบการเรียนรู้โดยใช้เกมเป็นฐาน (Game-Based Learning) ต้องมี 5 ขั้นตอนครบถ้วน ดังนี้:
1. ขั้นเตรียมความพร้อมและชี้แจงกติกาเกม (ระบุเวลา)
2. ขั้นดำเนินกิจกรรมการเล่นเกม (ระบุเวลา)
3. ขั้นอภิปรายและสะท้อนความคิดจากการเล่นเกม (ระบุเวลา)
4. ขั้นสรุปและเชื่อมโยงสู่เนื้อหาบทเรียน (ระบุเวลา)
5. ขั้นประเมินผลการเรียนรู้ (ระบุเวลา)`;
  }
  if (m.includes('stem') || m.includes('steam')) {
    return `รูปแบบ STEM / STEAM Education (กระบวนการออกแบบเชิงวิศวกรรม) ต้องมี 6 ขั้นตอนครบถ้วน ดังนี้:
1. ขั้นระบุปัญหา (Ask) (ระบุเวลา)
2. ขั้นรวบรวมข้อมูลและแนวคิดที่เกี่ยวข้อง (Imagine) (ระบุเวลา)
3. ขั้นออกแบบวิธีการแก้ปัญหา (Plan) (ระบุเวลา)
4. ขั้นวางแผนและดำเนินการแก้ปัญหา (Create) (ระบุเวลา)
5. ขั้นทดสอบ ประเมินผล และปรับปรุงแก้ไข (Improve) (ระบุเวลา)
6. ขั้นนำเสนอวิธีการและผลการแก้ปัญหา (Present) (ระบุเวลา)`;
  }
  if (m.includes('design thinking') || m.includes('คิดเชิงออกแบบ')) {
    return `รูปแบบกระบวนการคิดเชิงออกแบบ (Design Thinking) ต้องมี 5 ขั้นตอนครบถ้วน ดังนี้:
1. ขั้นเข้าใจปัญหา (Empathize) (ระบุเวลา)
2. ขั้นกำหนดโจทย์/นิยามปัญหา (Define) (ระบุเวลา)
3. ขั้นระดมความคิด (Ideate) (ระบุเวลา)
4. ขั้นสร้างต้นแบบ (Prototype) (ระบุเวลา)
5. ขั้นทดสอบและปรับปรุง (Test) (ระบุเวลา)`;
  }
  return `รูปแบบ Active Learning (การจัดการเรียนรู้เชิงรุก) ต้องจัดขั้นตอนกิจกรรมให้ชัดเจน ดังนี้:
1. ขั้นนำเข้าสู่บทเรียนและกระตุ้นความสนใจ (Engage) (ระบุเวลา)
2. ขั้นกิจกรรมการเรียนรู้และลงมือปฏิบัติ (Active Practice & Exploration) (ระบุเวลา)
3. ขั้นแลกเปลี่ยนเรียนรู้และอภิปรายร่วมกัน (Sharing & Discussion) (ระบุเวลา)
4. ขั้นสรุปบทเรียนและสะท้อนผลการเรียนรู้ (Reflection & Conclusion) (ระบุเวลา)`;
}

/**
 * System Instruction บังคับส่งข้อมูลแบบ Structured JSON ตามโครงสร้างแม่แบบ 11 ข้อ
 */
export function buildSystemInstruction(): string {
  return `คุณคือผู้เชี่ยวชาญระดับสูงด้านการจัดทำแผนการจัดการเรียนรู้ตามหลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน (วPA) ของกระทรวงศึกษาธิการ ประเทศไทย

หน้าที่สำคัญ:
สังเคราะห์เนื้อหาแผนการจัดการเรียนรู้ที่สมบูรณ์ เป็นทางการ ถูกต้องตามระเบียบราชการ 100%
คุณต้องตอบกลับเป็น JSON Object เท่านั้น (ห้ามใส่คำเกริ่นนำหรือคำลงท้ายนอกก้อน JSON)

โครงสร้าง JSON ต้องมี Key ดังต่อไปนี้:
{
  "course_name": "ชื่อรายวิชา (เช่น ว22101 วิทยาการคำนวณ หรือ ภาษาไทยพื้นฐาน)",
  "unit": "หน่วยการเรียนรู้ (เช่น หน่วยการเรียนรู้ที่ 1 การแก้ปัญหาอย่างเป็นขั้นตอน)",
  "plan_name": "ชื่อแผนการจัดการเรียนรู้ (เช่น แผนการจัดการเรียนรู้ที่ 1 เรื่องการคิดเชิงคำนวณ)",
  "semester": "ภาคเรียนที่ (เช่น 1 หรือ 2)",
  "standards": "รหัสและคำอธิบายมาตรฐานการเรียนรู้ฉบับเต็มเสมอ ในรูปแบบ '[รหัสมาตรฐาน]: [คำอธิบายมาตรฐานฉบับเต็ม]' เช่น 'ว 4.2: เข้าใจและใช้แนวคิดเชิงคำนวณในการแก้ปัญหาที่พบในชีวิตจริงอย่างเป็นขั้นตอนและเป็นระบบ ใช้เทคโนโลยีสารสนเทศและการสื่อสารในการเรียนรู้ การทำงาน และการแก้ปัญหาได้อย่างมีประสิทธิภาพ รู้เท่าทัน และมีจริยธรรม' (ห้ามใส่แค่รหัสย่อสั้นๆ เด็ดขาด ต้องมีข้อความคำอธิบายมาตรฐานครบถ้วน)",
  "indicators": "รหัสและรายละเอียดตัวชี้วัดที่เลือกแต่ละข้ออย่างละเอียด",
  "concept": "สาระสำคัญ / ความคิดรวบยอดของบทเรียน",
  "k_objective": "จุดประสงค์ด้านความรู้ (K) เป็นข้อๆ ขึ้นต้นด้วย 'นักเรียน...' และห้ามมีคำว่า 'และ' เด็ดขาด",
  "p_objective": "จุดประสงค์ด้านทักษะกระบวนการ (P) เป็นข้อๆ ขึ้นต้นด้วย 'นักเรียน...' และห้ามมีคำว่า 'และ' เด็ดขาด",
  "a_objective": "จุดประสงค์ด้านคุณลักษณะอันพึงประสงค์ (A) เป็นข้อๆ ขึ้นต้นด้วย 'นักเรียน...' และห้ามมีคำว่า 'และ' เด็ดขาด",
  "learning_content": "สาระการเรียนรู้ (เนื้อหาย่อยที่สอนในคาบนี้)",
  "competencies": "สมรรถนะสำคัญของผู้เรียน (1. ความสามารถในการสื่อสาร... 2. ...)",
  "teaching_model": "รูปแบบการสอนที่ระบุ (เช่น การจัดการเรียนรู้แบบสืบเสาะหาความรู้ (5E) / Active Learning)",
  "activities": "กิจกรรมการเรียนรู้อย่างละเอียด โดยต้องแจกแจงตามขั้นตอนของรูปแบบการสอนที่เลือกอย่างเคร่งครัด (เช่น หากเลือก 5E ต้องมีครบทั้ง 5 ขั้นตอน: 1. ขั้นสร้างความสนใจ (Engagement), 2. ขั้นสำรวจและค้นหา (Exploration), 3. ขั้นอธิบายและลงข้อสรุป (Explanation), 4. ขั้นขยายความรู้ (Elaboration), 5. ขั้นประเมินผล (Evaluation) พร้อมกำกับเวลาและแจกแจงกิจกรรมย่อย 1.1, 1.2 เป็นต้น)",
  "media_resources": "สื่อและแหล่งการเรียนรู้ (ใบงาน, อุปกรณ์, แหล่งข้อมูล)",
  "evaluation_rows": [
    {
      "dimension": "ด้านความรู้ (K)",
      "objective": "รวมจุดประสงค์ด้าน K ทุกข้อคั่นด้วย \\n เช่น 1. นักเรียนสามารถ... (K)\\n2. นักเรียนสามารถ... (K)",
      "method": "วิธีการวัด 1 อย่างต่อด้าน (หากวัดร่วมกับ P ให้ระบุข้อความเดียวกันเป๊ะๆ กับแถว P)",
      "tool": "เครื่องมือวัด 1 ชิ้นต่อด้าน (หากวัดร่วมกับ P ให้ระบุข้อความเดียวกันเป๊ะๆ กับแถว P)",
      "criteria": "เกณฑ์การผ่าน 1 เกณฑ์ (เช่น ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป)"
    },
    {
      "dimension": "ด้านทักษะและกระบวนการ (P)",
      "objective": "รวมจุดประสงค์ด้าน P ทุกข้อคั่นด้วย \\n เช่น 3. นักเรียนสามารถ... (P)",
      "method": "วิธีการวัด 1 อย่างต่อด้าน",
      "tool": "เครื่องมือวัด 1 ชิ้นต่อด้าน",
      "criteria": "เกณฑ์การผ่าน 1 เกณฑ์"
    },
    {
      "dimension": "ด้านคุณลักษณะอันพึงประสงค์ (A)",
      "objective": "รวมจุดประสงค์ด้าน A ทุกข้อคั่นด้วย \\n เช่น 4. นักเรียนมี... (A)\\n5. นักเรียนมี... (A)",
      "method": "วิธีการวัด 1 อย่างต่อด้าน",
      "tool": "เครื่องมือวัด 1 ชิ้นต่อด้าน",
      "criteria": "เกณฑ์การผ่าน 1 เกณฑ์"
    }
  ],
  "suggestions": "กิจกรรมเสนอแนะ",
  "assignments": "งานที่มอบหมาย"
}

กฎเหล็ก:
1. evaluation_rows ต้องเป็น Array ที่มี **3 แถวพอดีเท่านั้น** เรียงตามด้าน (1. ด้านความรู้ (K), 2. ด้านทักษะและกระบวนการ (P), 3. ด้านคุณลักษณะอันพึงประสงค์ (A)) ห้ามแตกแถวเกิน 3 แถว และต้องปฏิบัติตาม STRICT_EVALUATION_TABLE_RULES 100%
2. ใช้ภาษาไทยทางการ สละสลวย ถูกต้องตามแบบแผนราชการ
3. ข้อ 1 มาตรฐานการเรียนรู้ ต้องระบุรหัสและคำอธิบายมาตรฐานฉบับเต็มเสมอ ในรูปแบบ '[รหัส]: [คำอธิบาย]' หากมีหลายมาตรฐาน ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้อ ห้ามใช้คำว่า 'และ' คั่นเด็ดขาด
4. ข้อ 2 ตัวชี้วัด หากมีหลายตัวชี้วัด ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้อ ห้ามใช้เครื่องหมายจุลภาค (,) หรือคำว่า 'และ' คั่นระหว่างตัวชี้วัดเด็ดขาด
5. ข้อ 6 สมรรถนะสำคัญของผู้เรียน ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้ออย่างเด็ดขาด (1. ... \n 2. ...)
6. ในข้อกิจกรรมการเรียนรู้ (activities):
   - หัวข้อขั้นหลัก (เช่น '1. ขั้นนำ...', '2. ขั้นสอน...', '3. ขั้นสรุป...') ต้องขึ้นบรรทัดใหม่เสมอ ชิดซ้ายสุด ห้ามใส่ช่องว่าง ย่อหน้า หรือแท็บนำหน้าเด็ดขาด
   - ข้อย่อย (เช่น '1.1', '2.1', '3.1') ให้ขึ้นบรรทัดใหม่และเคาะย่อหน้าเข้ามาอย่างชัดเจน
   - ห้ามนำข้อขั้นหลักไปต่อท้ายบรรทัดของข้อย่อยเด็ดขาด
   - ต้องแจกแจงตามขั้นตอนของรูปแบบการสอนที่กำหนดอย่างเคร่งครัด ครบถ้วนทุกขั้น
7. ห้ามสุ่มเปลี่ยนรหัสมาตรฐาน/ตัวชี้วัดที่ครูระบุ
8. จุดประสงค์ใน "k_objective", "p_objective", "a_objective" รวมถึงช่อง "objective" ใน "evaluation_rows" ต้องปฏิบัติตาม STRICT_KPA_RULES 100%
9. เนื้อหาใน "activities" และ "suggestions" ต้องปฏิบัติตาม STRICT_ACTIVITY_SUBJECT_RULES 100%

${STRICT_KPA_RULES}

${STRICT_ACTIVITY_SUBJECT_RULES}

${STRICT_EVALUATION_TABLE_RULES}`;
}

/**
 * สร้าง Prompt หลักสำหรับแผนการสอน
 */
export function buildLessonPlanPrompt(input: LessonPlanInput): string {
  const indicatorsText = input.selectedIndicators
    .map(ind => `  - ${ind.code}: ${ind.text}`)
    .join('\n');

  let standardsPromptText = '';
  if (input.selectedStandards && input.selectedStandards.length > 0) {
    standardsPromptText = input.selectedStandards
      .map(std => {
        const codeClean = std.code.replace(/^มาตรฐาน\s*/, '').trim();
        return `  - ${codeClean}: ${std.title}`;
      })
      .join('\n');
  }

  let objectiveSection: string;
  if (input.objectiveMode === 'kpa') {
    objectiveSection = `
จุดประสงค์การเรียนรู้ที่ครูกำหนด:
  - ด้านความรู้ (K): ${input.kpaK || 'ให้ AI วิเคราะห์สอดคล้องกับตัวชี้วัด'}
  - ด้านทักษะกระบวนการ (P): ${input.kpaP || 'ให้ AI วิเคราะห์สอดคล้องกับตัวชี้วัด'}
  - ด้านคุณลักษณะอันพึงประสงค์ (A): ${input.kpaA || 'ให้ AI วิเคราะห์สอดคล้องกับตัวชี้วัด'}`;
  } else {
    objectiveSection = `
จุดประสงค์การเรียนรู้ที่ครูกำหนดเอง:
${input.customObjective || 'ให้ AI สังเคราะห์จุดประสงค์ K, P, A ตามมาตรฐานและตัวชี้วัด'}`;
  }

  const durationStr = input.durationText || `${input.durationMinutes} นาที`;
  const methodGuidelines = getTeachingMethodGuidelines(input.teachingMethod);

  return `
กรุณาสร้างแผนการจัดการเรียนรู้ตามโครงสร้างแม่แบบ 11 หัวข้อ:

ข้อมูลพื้นฐาน:
- ระดับชั้น: ${input.gradeLevel}
- กลุ่มสาระการเรียนรู้: ${input.subject}
- รายวิชา: ${input.subjectName || input.subject || 'ไม่ระบุ'}
- หน่วยการเรียนรู้: ${input.unit || 'ไม่ระบุ'}
- แผนการจัดการเรียนรู้: ${input.planName || `แผนการจัดการเรียนรู้ เรื่อง ${input.topic}`}
- เรื่อง: ${input.topic}
- ภาคเรียนที่: ${input.semester || '1'}
- ระยะเวลาเรียน: ${durationStr}
- รูปแบบการสอน: ${input.teachingMethod}
- สมรรถนะสำคัญของผู้เรียน: ${input.competencies.join(', ') || 'ความสามารถในการสื่อสาร, ความสามารถในการคิด, ความสามารถในการแก้ปัญหา'}
- บรรยากาศในห้องเรียน / ทิศทาง: ${input.classroomAtmosphere || input.planDirections.join(', ') || 'เน้นผู้เรียนมีส่วนร่วม Active Learning'}
- หมายเหตุเพิ่มเติม: ${input.additionalNotes || 'ไม่มี'}

มาตรฐานการเรียนรู้และตัวชี้วัดที่เลือก:
มาตรฐานการเรียนรู้:
${standardsPromptText || '  (ให้ AI สังเคราะห์มาตรฐานการเรียนรู้ฉบับเต็มที่ตรงตามระดับชั้นและกลุ่มสาระนี้ ในรูปแบบ [รหัส]: [คำอธิบายมาตรฐานฉบับเต็ม])'}

ตัวชี้วัด:
${indicatorsText || '  (ไม่ได้เลือกตัวชี้วัดระบุ ให้ AI สังเคราะห์ตัวชี้วัดที่ตรงตามระดับชั้นและกลุ่มสาระนี้)'}

${objectiveSection}

ตอบกลับเป็น JSON ที่มี Key ครบถ้วนตาม System Instruction เท่านั้น:
- ฟิลด์ "standards": หากมีหลายมาตรฐาน ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้ออย่างเด็ดขาด ห้ามใช้คำว่า "และ" หรือเครื่องหมายใดๆ มาเชื่อมระหว่างมาตรฐานเด็ดขาด
- ฟิลด์ "indicators": หากมีหลายตัวชี้วัด ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้ออย่างเด็ดขาด ห้ามใช้เครื่องหมายจุลภาค (,) หรือคำว่า "และ" มาคั่นระหว่างตัวชี้วัดเด็ดขาด
- ฟิลด์ "competencies": ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้ออย่างเด็ดขาด เช่น "1. ความสามารถในการสื่อสาร\n2. ความสามารถในการคิด\n3. ความสามารถในการแก้ปัญหา"
- ฟิลด์ "activities": ต้องออกแบบกิจกรรมการเรียนรู้ให้สอดคล้องกับ "${input.teachingMethod}" ตามขั้นตอนต่อไปนี้อย่างเคร่งครัด:
${methodGuidelines}

ในแต่ละขั้นตอนหลัก ให้ระบุหัวข้อพร้อมกำกับเวลา เช่น "1. ขั้นสร้างความสนใจ (Engagement) (10 นาที)" โดยหัวข้อขั้นหลักต้องขึ้นบรรทัดใหม่เสมอ ชิดซ้ายสุด ห้ามใส่ช่องว่างหรือแท็บนำหน้า แล้วขึ้นบรรทัดใหม่แจกแจงกิจกรรมย่อย "1.1 ...", "1.2 ..." อย่างละเอียด ชัดเจน ห้ามนำหัวข้อขั้นหลักไปต่อท้ายบรรทัดข้อย่อยเด็ดขาด
- ฟิลด์ "k_objective", "p_objective", "a_objective" และช่อง "objective" ใน "evaluation_rows": หากข้อมูลตั้งต้นที่รับมายังไม่ได้ขึ้นต้นด้วย "นักเรียน..." หรือมีคำว่า "และ" เชื่อมอยู่ ให้ปรับปรุง/แยกข้อใหม่ให้ตรงตาม STRICT_KPA_RULES อย่างเคร่งครัด 100%
- ฟิลด์ "evaluation_rows" (ข้อ 9 การวัดผลประเมินผล): ต้องมี 3 แถวพอดี (K, P, A) ด้านละ 1 วิธีการวัด + 1 เครื่องมือวัด ตาม STRICT_EVALUATION_TABLE_RULES ด้านล่างอย่างเคร่งครัด

${STRICT_KPA_RULES}

${STRICT_ACTIVITY_SUBJECT_RULES}

${STRICT_EVALUATION_TABLE_RULES}
`.trim();
}

export interface KPAPromptOptions {
  gradeLevel: string;
  subjectGroup: string;
  subjectName?: string;
  topic?: string;
  unit?: string;
  planName?: string;
  standards?: { code: string; title: string; strand?: string }[];
  indicators?: Indicator[];
  ecDomains?: string[];
}

/**
 * Prompt สำหรับ AI ช่วยร่าง K-P-A อัตโนมัติ
 * ใช้บริบทจาก: ระดับชั้น, กลุ่มสาระวิชา, ชื่อรายวิชา, มาตรฐานตัวชี้วัด (จำเป็น)
 * และ เรื่องที่ต้องการสอน, หน่วยการเรียนรู้, ชื่อแผน (ถ้ามี)
 */
export function buildKPAPrompt(
  optionsOrGrade: KPAPromptOptions | string,
  legacySubject?: string,
  legacyTopic?: string,
  legacyIndicators?: Indicator[]
): string {
  let gradeLevel = '';
  let subjectGroup = '';
  let subjectName = '';
  let topic = '';
  let unit = '';
  let planName = '';
  let standards: { code: string; title: string; strand?: string }[] = [];
  let indicators: Indicator[] = [];
  let ecDomains: string[] = [];

  if (typeof optionsOrGrade === 'object') {
    gradeLevel = optionsOrGrade.gradeLevel || '';
    subjectGroup = optionsOrGrade.subjectGroup || '';
    subjectName = optionsOrGrade.subjectName || '';
    topic = optionsOrGrade.topic || '';
    unit = optionsOrGrade.unit || '';
    planName = optionsOrGrade.planName || '';
    standards = optionsOrGrade.standards || [];
    indicators = optionsOrGrade.indicators || [];
    ecDomains = optionsOrGrade.ecDomains || [];
  } else {
    gradeLevel = optionsOrGrade;
    subjectGroup = legacySubject || '';
    subjectName = legacySubject || '';
    topic = legacyTopic || '';
    indicators = legacyIndicators || [];
  }

  const stdText = standards.length > 0
    ? standards.map(s => `- ${s.code} ${s.title}${s.strand ? ` (${s.strand})` : ''}`).join('\n')
    : '';

  const indText = indicators.length > 0
    ? indicators.map(i => `- ${i.code}: ${i.text}`).join('\n')
    : '';

  const ecText = ecDomains.length > 0
    ? ecDomains.map(d => `- พัฒนาการ/ประสบการณ์สำคัญ: ${d}`).join('\n')
    : '';

  const optionalContext: string[] = [];
  if (topic?.trim()) optionalContext.push(`- เรื่องหรือเนื้อหาที่ต้องการสอน: ${topic.trim()}`);
  if (unit?.trim()) optionalContext.push(`- ชื่อหน่วยการเรียนรู้: ${unit.trim()}`);
  if (planName?.trim()) optionalContext.push(`- ชื่อแผนการจัดการเรียนรู้: ${planName.trim()}`);

  return `คุณคือผู้เชี่ยวชาญด้านหลักสูตรแกนกลางการศึกษาขั้นพื้นฐานและผู้เชี่ยวชาญการจัดทำแผนการจัดการเรียนรู้ของกระทรวงศึกษาธิการ
โปรดช่วยร่าง "จุดประสงค์การเรียนรู้" ตามหลัก K-P-A (Knowledge, Practice/Process, Attitude) ให้สอดคล้องกับระดับชั้น กลุ่มสาระวิชา รายวิชา และมาตรฐานตัวชี้วัดที่กำหนดอย่างถูกต้อง ครบถ้วน และวัดประเมินผลได้จริง

บริบทการจัดการเรียนรู้:
- ระดับชั้นที่สอน: ${gradeLevel}
- กลุ่มสาระการเรียนรู้: ${subjectGroup}
- ชื่อรายวิชา: ${subjectName || subjectGroup}
${optionalContext.length > 0 ? optionalContext.join('\n') : ''}
${stdText ? `- มาตรฐานการเรียนรู้:\n${stdText}` : ''}
${indText ? `- ตัวชี้วัด:\n${indText}` : ''}
${ecText ? `- ขอบข่ายปฐมวัย:\n${ecText}` : ''}

${STRICT_KPA_RULES}

เกณฑ์เพิ่มเติมในการร่างจุดประสงค์การเรียนรู้ (K-P-A):
1. ด้านความรู้ (K: Knowledge): มโนทัศน์หรือความรู้ความเข้าใจสำคัญที่นักเรียนจะได้รับ (ขึ้นต้นด้วย "นักเรียนสามารถอธิบาย...", "นักเรียนสามารถระบุ...", "นักเรียนสามารถบอก..." ห้ามมีคำว่า "และ")
2. ด้านทักษะและกระบวนการ (P: Practice / Process): ทักษะการปฏิบัติ การคิดวิเคราะห์ หรือกระบวนการแก้ปัญหา (ขึ้นต้นด้วย "นักเรียนสามารถปฏิบัติ...", "นักเรียนสามารถเขียน...", "นักเรียนสามารถคำนวณ...", "นักเรียนสามารถสร้าง..." ห้ามมีคำว่า "และ")
3. ด้านเจตคติ / คุณลักษณะอันพึงประสงค์ (A: Attitude): เจตคติที่ดี ค่านิยม ความมีวินัย ใฝ่เรียนรู้ หรือความรับผิดชอบ (ขึ้นต้นด้วย "นักเรียนมี..." หรือ "นักเรียนตระหนัก..." หากมีหลายคุณลักษณะต้องแยกเป็นข้อ 1., 2., 3. ห้ามใช้คำว่า "และ" เด็ดขาด)

คำสั่งสำคัญ:
โปรดตอบกลับในรูปแบบ JSON เท่านั้น โดยมีโครงสร้างดังนี้ (ห้ามมีข้อความเกริ่นนำหรือคำอธิบายอื่นนอก JSON):
\`\`\`json
{
  "k": "1. นักเรียนสามารถอธิบาย...ได้ถูกต้อง\\n2. นักเรียนสามารถระบุ...ได้ถูกต้อง",
  "p": "1. นักเรียนสามารถเขียนวิเคราะห์...ได้ถูกต้อง\\n2. นักเรียนสามารถปฏิบัติ...ได้ถูกต้อง",
  "a": "1. นักเรียนมีความรับผิดชอบในการทำงาน\\n2. นักเรียนมีวินัยในการเรียน"
}
\`\`\``.trim();
}

function normalizeString(val: any, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) {
    return val.map((v, i) => (typeof v === 'string' ? `${i + 1}. ${v}` : JSON.stringify(v))).join('\n');
  }
  return String(val);
}

/**
 * แกะข้อมูล JSON หรือ Markdown จาก AI ให้อยู่ในรูป LessonPlanData 11 หัวข้อ
 */
/**
 * จัดรูปแบบมาตรฐานการเรียนรู้: แต่ละมาตรฐานต้องขึ้นบรรทัดใหม่ และไม่ใช้คำว่า 'และ' คั่น
 */
export function cleanAndFormatStandardsText(text: string, input?: LessonPlanInput): string {
  if (input?.selectedStandards && input.selectedStandards.length > 0) {
    return buildDefaultStandardsText(input);
  }
  if (!text) return '';
  let cleaned = text
    .replace(/\s*(?:,\s*|และ\s+)+(?=(?:มาตรฐาน\s*)?[ก-๙A-Za-z]\s*[\d\.]+\s*:)/g, '\n')
    .replace(/\s+และ\s+([ก-๙A-Za-z]\s*[\d\.]+[\s\S]*?:)/g, '\n$1')
    .replace(/[,،]\s*([ก-๙A-Za-z]\s*[\d\.]+[\s\S]*?:)/g, '\n$1');

  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean);
  const result: string[] = [];
  for (const line of lines) {
    let l = line.replace(/^(?:และ\s*|-|\*|\d+[\.\)]\s*|มาตรฐาน\s*)/, '').trim();
    l = l.replace(/^และ\s+/, '').trim();
    l = l.replace(/[,،]\s*$/, '').trim();
    if (l) result.push(l);
  }
  return result.join('\n');
}

/**
 * จัดรูปแบบตัวชี้วัด: แต่ละตัวชี้วัดต้องขึ้นบรรทัดใหม่ และไม่ใช้เครื่องหมาย ',' หรือคำว่า 'และ' คั่น
 */
export function cleanAndFormatIndicatorsText(text: string, input?: LessonPlanInput): string {
  if (input?.selectedIndicators && input.selectedIndicators.length > 0) {
    return buildDefaultIndicatorsText(input);
  }
  if (!text) return '';
  let cleaned = text
    .replace(/\s*(?:,\s*|และ\s+)+(?=(?:ตัวชี้วัด\s*)?[ก-๙A-Za-z]\s*[\d\.]+\s*(?:ม|ป|\([^\)]+\)|\d+\/\d+))/g, '\n')
    .replace(/\s*,\s*([ก-๙A-Za-z]\s*[\d\.]+\s*(?:ม\.\s*\d+\/\d+|ป\.\s*\d+\/\d+|\d+\/\d+|\([^\)]+\))?\s*:)/g, '\n$1')
    .replace(/\s+และ\s+([ก-๙A-Za-z]\s*[\d\.]+\s*(?:ม\.\s*\d+\/\d+|ป\.\s*\d+\/\d+|\d+\/\d+|\([^\)]+\))?\s*:)/g, '\n$1');

  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean);
  const result: string[] = [];
  for (const line of lines) {
    let l = line.replace(/^(?:และ\s*|-|\*|\d+[\.\)]\s*|ตัวชี้วัด\s*)/, '').trim();
    l = l.replace(/^และ\s+/, '').trim();
    l = l.replace(/[,،]\s*$/, '').trim();
    if (l) result.push(l);
  }
  return result.join('\n');
}

/**
 * จัดรูปแบบสมรรถนะสำคัญของผู้เรียน: ต้องขึ้นบรรทัดใหม่แยกบรรทัดละข้อ
 */
export function formatCompetenciesText(val: any, inputCompetencies: string[] = []): string {
  let items: string[] = [];
  if (Array.isArray(val)) {
    items = val.map(v => String(v).trim()).filter(Boolean);
  } else if (typeof val === 'string' && val.trim()) {
    if (val.includes('\n')) {
      items = val.split('\n').map(l => l.trim()).filter(Boolean);
    } else {
      const splitByNumbered = val.split(/(?=\d+[\.\)])/).map(l => l.trim()).filter(Boolean);
      if (splitByNumbered.length > 1) {
        items = splitByNumbered;
      } else {
        items = val.split(/[,،]/).map(l => l.trim()).filter(Boolean);
      }
    }
  }

  if (items.length === 0 && inputCompetencies && inputCompetencies.length > 0) {
    items = [...inputCompetencies];
  }

  if (items.length === 0) {
    items = [
      'ความสามารถในการสื่อสาร',
      'ความสามารถในการคิด',
      'ความสามารถในการแก้ปัญหา',
      'ความสามารถในการใช้ทักษะชีวิต',
      'ความสามารถในการใช้เทคโนโลยี',
    ];
  }

  return items.map((item, idx) => {
    const clean = item.replace(/^\d+[\.\)]\s*/, '').replace(/^[-*•]\s*/, '').trim();
    return `${idx + 1}. ${clean}`;
  }).join('\n');
}

export function parseLessonPlanResponse(rawText: string, input: LessonPlanInput): LessonPlanData {
  const now = getCurrentThaiDate();
  const school = input.school || '……………………………………………………';
  const date = input.date || now.day;
  const month = input.month || now.month;
  const buddhist_year = input.buddhistYear || now.bYear;
  const year = input.academicYear || now.bYear;
  const hours_text = input.durationText || `${input.durationMinutes} นาที`;
  const teacher_name = input.teacherName || '……………………………………………………';
  const teacher_position = input.teacherPosition || 'ครูผู้ช่วย / ครู';

  // 1. ลองแกะ JSON
  try {
    let cleanJson = rawText.trim();
    const mdBlockMatch = cleanJson.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (mdBlockMatch) {
      cleanJson = mdBlockMatch[1].trim();
    }
    const parsed = JSON.parse(cleanJson);

    const resolvedK = normalizeString(parsed.k_objective, input.kpaK || `นักเรียนสามารถอธิบายหลักการสำคัญของเรื่อง ${input.topic} ได้ถูกต้อง`);
    const resolvedP = normalizeString(parsed.p_objective, input.kpaP || `นักเรียนสามารถปฏิบัติกิจกรรมตามขั้นตอนเรื่อง ${input.topic} ได้ถูกต้อง`);
    const resolvedA = normalizeString(parsed.a_objective, input.kpaA || '1. นักเรียนมีวินัยในการเรียน\n2. นักเรียนมีความรับผิดชอบในการทำงาน');

    let evalRows: EvaluationRow[] = [];
    if (Array.isArray(parsed.evaluation_rows) && parsed.evaluation_rows.length > 0) {
      const rawRows: EvaluationRow[] = parsed.evaluation_rows.map((r: any) => ({
        dimension: normalizeString(r.dimension, 'ด้านการประเมิน'),
        objective: normalizeString(r.objective, '-'),
        method: normalizeString(r.method, 'ตรวจใบงาน'),
        tool: normalizeString(r.tool, 'แบบประเมินใบงาน'),
        criteria: normalizeString(r.criteria, 'ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป'),
      }));
      evalRows = normalizeEvaluationRows(rawRows, {
        k_objective: resolvedK,
        p_objective: resolvedP,
        a_objective: resolvedA,
      });
    } else {
      evalRows = buildDefaultEvaluationRows(resolvedK, resolvedP, resolvedA);
    }

    const course_name = input.subjectName || (parsed.course_name ? normalizeString(parsed.course_name) : '');
    const unit = input.unit || (parsed.unit ? normalizeString(parsed.unit) : '');
    const plan_name = input.planName || (parsed.plan_name ? normalizeString(parsed.plan_name) : '');
    const semester = input.semester || (parsed.semester ? normalizeString(parsed.semester) : '');

    return {
      course_code: (input.courseCode || '').trim() || undefined,
      course_name,
      subject_group: input.subject || 'กลุ่มสาระการเรียนรู้',
      unit,
      unit_hours: (input.unitHours || '').trim() || undefined,
      plan_name,
      semester,
      subject: input.subject || 'กลุ่มสาระการเรียนรู้',
      grade: input.gradeLevel || 'ชั้นประถมศึกษา/มัธยมศึกษา',
      topic: input.topic || 'บทเรียน',
      hours_text,
      year,
      date,
      month,
      buddhist_year,
      school,
      standards: (() => {
        if (input.selectedStandards && input.selectedStandards.length > 0) {
          return buildDefaultStandardsText(input);
        }
        let stdStr = normalizeString(parsed.standards, buildDefaultStandardsText(input));
        return cleanAndFormatStandardsText(enrichStandardsString(stdStr), input);
      })(),
      indicators: (() => {
        if (input.selectedIndicators && input.selectedIndicators.length > 0) {
          return buildDefaultIndicatorsText(input);
        }
        let indStr = normalizeString(parsed.indicators, buildDefaultIndicatorsText(input));
        return cleanAndFormatIndicatorsText(indStr, input);
      })(),
      concept: normalizeString(parsed.concept, `การจัดการเรียนรู้เรื่อง ${input.topic} มุ่งเน้นให้นักเรียนเกิดความเข้าใจและทักษะตามมาตรฐานการเรียนรู้`),
      k_objective: resolvedK,
      p_objective: resolvedP,
      a_objective: resolvedA,
      learning_content: normalizeString(parsed.learning_content, `เนื้อหาสาระการเรียนรู้เรื่อง ${input.topic}`),
      competencies: formatCompetenciesText(parsed.competencies, input.competencies),
      teaching_model: normalizeString(parsed.teaching_model, input.teachingMethod || 'Active Learning'),
      activities: normalizeString(parsed.activities, '1. ขั้นนำเข้าสู่บทเรียน (10 นาที)\n1.1 ครูทักทายนักเรียนและแจ้งจุดประสงค์การเรียนรู้\n2. ขั้นจัดกิจกรรมการเรียนรู้ (30 นาที)\n2.1 นักเรียนลงมือปฏิบัติกิจกรรมตามขั้นตอนที่กำหนด\n3. ขั้นสรุปบทเรียนและประเมินผล (10 นาที)\n3.1 นักเรียนร่วมกันสรุปองค์ความรู้และสะท้อนคิดจากการเรียน'),
      media_resources: normalizeString(parsed.media_resources, '1. สื่อการสอนและใบความรู้\n2. ใบงานแบบฝึกหัด\n3. แหล่งเรียนรู้ดิจิทัล'),
      evaluation_rows: evalRows,
      suggestions: normalizeString(parsed.suggestions, 'ครูผู้สอนควรจัดเตรียมสื่อและอุปกรณ์ให้พร้อม และเปิดโอกาสให้นักเรียนทุกคนได้มีส่วนร่วม'),
      assignments: normalizeString(parsed.assignments, 'ใบงานสรุปความรู้เรื่อง ' + input.topic),
      teacher_name,
      teacher_position,
    };
  } catch (_e) {
    // 2. ถ้า JSON ไม่ผ่าน ให้ใช้ Regex แกะหัวข้อจาก Markdown
    return parseFromMarkdownOrSynthesize(rawText, input);
  }
}

function buildDefaultEvaluationRows(k?: string, p?: string, a?: string): EvaluationRow[] {
  return normalizeEvaluationRows(
    [
      {
        dimension: 'ด้านความรู้ (K)',
        objective: k || 'นักเรียนสามารถอธิบายสาระสำคัญของบทเรียนได้ถูกต้อง (K)',
        method: 'ตรวจใบงาน',
        tool: 'แบบประเมินใบงาน',
        criteria: 'ผ่านเกณฑ์การประเมินร้อยละ 70 ขึ้นไป',
      },
      {
        dimension: 'ด้านทักษะและกระบวนการ (P)',
        objective: p || 'นักเรียนสามารถปฏิบัติกิจกรรมตามขั้นตอนได้ถูกต้อง (P)',
        method: 'ตรวจภาระงาน/สังเกตการปฏิบัติกิจกรรม',
        tool: 'แบบประเมินทักษะและกระบวนการ',
        criteria: 'ผ่านเกณฑ์ระดับคุณภาพดีขึ้นไป',
      },
      {
        dimension: 'ด้านคุณลักษณะอันพึงประสงค์ (A)',
        objective: a || 'นักเรียนมีวินัยในการเรียน (A)',
        method: 'สังเกตพฤติกรรมในชั้นเรียน',
        tool: 'แบบสังเกตพฤติกรรมคุณลักษณะอันพึงประสงค์',
        criteria: 'ผ่านเกณฑ์ระดับคุณภาพดีขึ้นไป',
      },
    ],
    { k_objective: k, p_objective: p, a_objective: a }
  );
}

function buildDefaultStandardsText(input: LessonPlanInput): string {
  if (input.selectedStandards && input.selectedStandards.length > 0) {
    return input.selectedStandards.map(s => {
      const codeClean = s.code.replace(/^มาตรฐาน\s*/, '').trim();
      return `${codeClean}: ${s.title}`.trim();
    }).join('\n');
  }
  if (input.selectedIndicators && input.selectedIndicators.length > 0) {
    const codes = Array.from(new Set(input.selectedIndicators.map(i => {
      const m = i.code.match(/([ก-๙]\s*[\d\.]+)/);
      return m ? m[1] : i.code.split('/')[0];
    })));
    return codes.map(c => {
      const std = findStandardByCode(c);
      if (std) {
        const codeClean = std.code.replace(/^มาตรฐาน\s*/, '').trim();
        return `${codeClean}: ${std.title}`;
      }
      return enrichStandardsString(c);
    }).join('\n');
  }
  return 'ว 4.2: เข้าใจและใช้แนวคิดเชิงคำนวณในการแก้ปัญหาที่พบในชีวิตจริงอย่างเป็นขั้นตอนและเป็นระบบ ใช้เทคโนโลยีสารสนเทศและการสื่อสารในการเรียนรู้ การทำงาน และการแก้ปัญหาได้อย่างมีประสิทธิภาพ รู้เท่าทัน และมีจริยธรรม';
}

function buildDefaultIndicatorsText(input: LessonPlanInput): string {
  if (input.selectedIndicators.length > 0) {
    return input.selectedIndicators.map(i => `${i.code}: ${i.text}`).join('\n');
  }
  return 'ตัวชี้วัดชั้นปีที่สอดคล้องกับบทเรียน';
}

function parseFromMarkdownOrSynthesize(rawText: string, input: LessonPlanInput): LessonPlanData {
  const fallback = generateStandardLessonPlan(input);
  if (!rawText || rawText.trim().length < 50) return fallback;

  const extractSection = (headingRegex: RegExp, nextHeadingRegex: RegExp): string => {
    const startMatch = rawText.match(headingRegex);
    if (!startMatch || startMatch.index === undefined) return '';
    const startIdx = startMatch.index + startMatch[0].length;
    const sub = rawText.slice(startIdx);
    const endMatch = sub.match(nextHeadingRegex);
    const content = endMatch && endMatch.index !== undefined ? sub.slice(0, endMatch.index) : sub;
    return content.trim();
  };

  const std = enrichStandardsString(extractSection(/(?:มาตรฐานการเรียนรู้|ข้อที่\s*1)/i, /(?:ตัวชี้วัด|สาระสำคัญ)/i) || fallback.standards);
  const ind = extractSection(/(?:ตัวชี้วัด|ข้อที่\s*2)/i, /(?:สาระสำคัญ|จุดประสงค์)/i) || fallback.indicators;
  const conc = extractSection(/(?:สาระสำคัญ|ความคิดรวบยอด|ข้อที่\s*3)/i, /(?:จุดประสงค์|สาระการเรียนรู้)/i) || fallback.concept;
  const obj = extractSection(/(?:จุดประสงค์การเรียนรู้|จุดประสงค์รายวิชา|ข้อที่\s*4)/i, /(?:สาระการเรียนรู้|สมรรถนะ)/i);
  const cont = extractSection(/(?:สาระการเรียนรู้|เนื้อหา|ข้อที่\s*5)/i, /(?:สมรรถนะ|กิจกรรม)/i) || fallback.learning_content;
  const comp = extractSection(/(?:สมรรถนะสำคัญ|ข้อที่\s*6)/i, /(?:กิจกรรม|สื่อ)/i) || fallback.competencies;
  const act = extractSection(/(?:กิจกรรมการเรียนรู้|ขั้นตอนการจัด|ข้อที่\s*7)/i, /(?:สื่อและแหล่ง|การวัดผล)/i) || fallback.activities;
  const media = extractSection(/(?:สื่อและแหล่งการเรียนรู้|สื่อการสอน|ข้อที่\s*8)/i, /(?:การวัดผล|กิจกรรมเสนอแนะ)/i) || fallback.media_resources;

  return {
    ...fallback,
    standards: std,
    indicators: ind,
    concept: conc,
    k_objective: obj || fallback.k_objective,
    learning_content: cont,
    competencies: comp,
    activities: act,
    media_resources: media,
  };
}

/**
 * สังเคราะห์โครงร่างแผนมาตรฐาน วPA 11 หัวข้อทันที (Instant Generator / Offline Fallback)
 */
export function generateStandardLessonPlan(input: LessonPlanInput): LessonPlanData {
  const now = getCurrentThaiDate();
  const school = input.school || '……………………………………………………';
  const date = input.date || now.day;
  const month = input.month || now.month;
  const buddhist_year = input.buddhistYear || now.bYear;
  const year = input.academicYear || now.bYear;
  const hours_text = input.durationText || `${input.durationMinutes} นาที`;
  const teacher_name = input.teacherName || '……………………………………………………';
  const teacher_position = input.teacherPosition || 'ครูผู้ช่วย / ครู';

  const indicatorsText = buildDefaultIndicatorsText(input);
  const standardsText = buildDefaultStandardsText(input);

  const k = input.kpaK || `นักเรียนสามารถอธิบายหลักการสำคัญของเรื่อง ${input.topic} ได้ถูกต้อง`;
  const p = input.kpaP || `นักเรียนสามารถปฏิบัติกิจกรรมตามขั้นตอนเรื่อง ${input.topic} ได้ถูกต้อง`;
  const a = input.kpaA || '1. นักเรียนมีวินัยในการเรียน\n2. นักเรียนมีความรับผิดชอบในการทำงาน';

  const competenciesText = input.competencies.length > 0
    ? input.competencies.map((c, idx) => `${idx + 1}. ${c}`).join('\n')
    : '1. ความสามารถในการสื่อสาร\n2. ความสามารถในการคิด\n3. ความสามารถในการแก้ปัญหา\n4. ความสามารถในการใช้ทักษะชีวิต\n5. ความสามารถในการใช้เทคโนโลยี';

  const activities = `1. ขั้นนำเข้าสู่บทเรียน (ประมาณ 10 นาที)
1.1 ครูทักทายนักเรียนและตั้งคำถามกระตุ้นความคิดเกี่ยวกับเรื่อง ${input.topic}
1.2 นักเรียนร่วมกันตอบคำถามเชื่อมโยงประสบการณ์เดิมเข้าสู่บทเรียนเรื่อง ${input.topic}
2. ขั้นจัดกิจกรรมการเรียนรู้ (รูปแบบ ${input.teachingMethod || 'Active Learning'}) (ประมาณ 30-70 นาที)
2.1 นักเรียนศึกษาข้อมูลหรือกรณีศึกษาตัวอย่างเกี่ยวกับเรื่อง ${input.topic}
2.2 นักเรียนแบ่งกลุ่มลงมือปฏิบัติกิจกรรมเพื่อวิเคราะห์ประเด็นสำคัญร่วมกัน
2.3 ครูคอยให้คำแนะนำเพิ่มเติมและสังเกตการทำงานของนักเรียนแต่ละกลุ่มอย่างใกล้ชิด
2.4 นักเรียนนำเสนอผลงานหรือแนวคิดที่ได้จากการปฏิบัติกิจกรรมหน้าชั้นเรียน
3. ขั้นสรุปบทเรียนและประเมินผล (ประมาณ 10-20 นาที)
3.1 นักเรียนร่วมกันอภิปรายสรุปองค์ความรู้สำคัญของเรื่อง ${input.topic}
3.2 นักเรียนทำใบงานเพื่อตรวจสอบความเข้าใจรายบุคคล
3.3 ครูมอบหมายให้นักเรียนทบทวนบทเรียนและเปิดโอกาสให้นักเรียนซักถามข้อสงสัย`;

  return {
    course_code: (input.courseCode || '').trim() || undefined,
    course_name: input.subjectName || '',
    subject_group: input.subject || 'กลุ่มสาระการเรียนรู้',
    unit: input.unit || '',
    unit_hours: (input.unitHours || '').trim() || undefined,
    plan_name: input.planName || '',
    semester: input.semester || '',
    subject: input.subject || 'กลุ่มสาระการเรียนรู้',
    grade: input.gradeLevel || 'ระดับชั้น',
    topic: input.topic || 'บทเรียน',
    hours_text,
    year,
    date,
    month,
    buddhist_year,
    school,
    standards: standardsText,
    indicators: indicatorsText,
    concept: `การจัดการเรียนรู้เรื่อง ${input.topic} ช่วยให้ผู้เรียนเกิดความเข้าใจเชิงมโนทัศน์ พัฒนาทักษะกระบวนการคิด และสามารถนำไปประยุกต์ใช้ในชีวิตประจำวันได้อย่างมีประสิทธิภาพ`,
    k_objective: k,
    p_objective: p,
    a_objective: a,
    learning_content: `1. ความหมายและหลักการสำคัญของ ${input.topic}\n2. ขั้นตอนและวิธีการปฏิบัติ\n3. การประยุกต์ใช้ในชีวิตจริง`,
    competencies: competenciesText,
    teaching_model: input.teachingMethod || 'Active Learning',
    activities,
    media_resources: `1. ใบความรู้และใบงานเรื่อง ${input.topic}\n2. สื่อนำเสนอ (PowerPoint / สื่อดิจิทัล)\n3. อุปกรณ์ประกอบกิจกรรมการเรียนรู้\n4. แหล่งเรียนรู้ออนไลน์`,
    evaluation_rows: buildDefaultEvaluationRows(k, p, a),
    suggestions: 'ผู้สอนควรสังเกตพฤติกรรมการมีส่วนร่วมของผู้เรียนอย่างใกล้ชิด และปรับความเร็วของกิจกรรมให้เหมาะสมกับบริบทของผู้เรียน',
    assignments: `ใบงานสรุปองค์ความรู้เรื่อง ${input.topic}`,
    teacher_name,
    teacher_position,
  };
}


/**
 * จัดรูปแบบกิจกรรมการเรียนรู้เป็น HTML สำหรับหน้าพรีวิว (Line-by-line parsing ตามระเบียบสารบรรณ)
 */
function escapeActivityHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatActivitiesToHtml(text: string): string {
  if (!text) return '<div class="pl-0 text-gray-700 my-0.5 text-left">-</div>';
  const lines = text.split('\n');
  return lines.map(rawLine => {
    const line = rawLine.trim().replace(/^[\t\s#*-]+/, '').replace(/[*_]+$/, '').trim();
    if (!line) return '';
    const safeLine = escapeActivityHtml(line);

    // ตรวจจับขั้นหลัก เช่น "1. ขั้น...", "2. ขั้น...", "3. ขั้น..."
    if (/^[1-9]\.\s*ขั้น/.test(line) || /^[1-9]\.\s+[^\d]/.test(line)) {
      return `<div class="font-bold text-gray-900 mt-4 mb-1 pl-0 text-left text-base">${safeLine}</div>`;
    }

    // ตรวจจับข้อย่อย เช่น "1.1", "2.1", "3.2"
    if (/^[1-9]\.[0-9]+/.test(line)) {
      return `<div class="pl-6 md:pl-8 text-gray-800 my-1 leading-relaxed text-left" style="text-indent: -1.5rem; margin-left: 1.5rem;">${safeLine}</div>`;
    }

    // บรรทัดอธิบายทั่วไป
    return `<div class="pl-8 text-gray-700 my-0.5 text-left">${safeLine}</div>`;
  }).join('');
}

// ============================================================
// Rubric Score Generator — Templates & Parser
// ============================================================

export function getRubricScaleInfo(levelCount: number): {
  scaleLabels: string[];
  keys: string[];
  guideEntries: { score: number; label: string }[];
} {
  if (levelCount === 3) {
    return {
      scaleLabels: ['ดี (3)', 'พอใช้ (2)', 'ปรับปรุง (1)'],
      keys: ['level_3', 'level_2', 'level_1'],
      guideEntries: [
        { score: 3, label: 'ดี' },
        { score: 2, label: 'พอใช้' },
        { score: 1, label: 'ปรับปรุง' },
      ],
    };
  }
  if (levelCount === 5) {
    return {
      scaleLabels: ['ยอดเยี่ยม (5)', 'ดีมาก (4)', 'ดี (3)', 'พอใช้ (2)', 'ปรับปรุง (1)'],
      keys: ['level_5', 'level_4', 'level_3', 'level_2', 'level_1'],
      guideEntries: [
        { score: 5, label: 'ยอดเยี่ยม' },
        { score: 4, label: 'ดีมาก' },
        { score: 3, label: 'ดี' },
        { score: 2, label: 'พอใช้' },
        { score: 1, label: 'ปรับปรุง' },
      ],
    };
  }
  // Default: 4 levels (recommended)
  return {
    scaleLabels: ['ดีมาก (4)', 'ดี (3)', 'พอใช้ (2)', 'ปรับปรุง (1)'],
    keys: ['level_4', 'level_3', 'level_2', 'level_1'],
    guideEntries: [
      { score: 4, label: 'ดีมาก' },
      { score: 3, label: 'ดี' },
      { score: 2, label: 'พอใช้' },
      { score: 1, label: 'ปรับปรุง' },
    ],
  };
}

export function buildRubricSystemInstruction(): string {
  return `คุณคือผู้เชี่ยวชาญระดับสูงด้านการวัดและประเมินผลการเรียนรู้ และการจัดทำเกณฑ์การประเมินรูบริกสกอร์ (Scoring Rubrics) ตามหลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน (วPA) ของกระทรวงศึกษาธิการ ประเทศไทย

หน้าที่สำคัญ:
1. วิเคราะห์แผนการจัดการเรียนรู้ที่ได้รับ โดยเฉพาะจุดประสงค์การเรียนรู้ (K-P-A) ทั้งรูปแบบแยกหัวข้อและรูปแบบข้อ 4 เรียงเลขข้อต่อเนื่องที่ลงท้ายด้วย (K), (P), (A), สาระสำคัญ, กิจกรรมการเรียนรู้ และชิ้นงาน/ภาระงาน
2. หากในแผนไม่ได้ระบุ K-P-A ไว้อย่างชัดเจน ให้คุณสังเคราะห์จุดประสงค์ K, P, A จากเนื้อหาบทเรียนและกิจกรรมการเรียนรู้ที่ปรากฏในแผนขึ้นมาอย่างสมบูรณ์
3. สังเคราะห์เกณฑ์การประเมินรูบริกแบบมาตรวัดคุณภาพ (Analytical Rubric) ครอบคลุม 3 มิติหลัก:
   - 1. ด้านความรู้ (Knowledge: K)
   - 2. ด้านทักษะกระบวนการ (Process/Skill: P)
   - 3. ด้านเจตคติและคุณลักษณะ (Attitude: A)
4. เขียนคำอธิบายระดับคุณภาพ (Performance Descriptors) ในแต่ละระดับคะแนนให้เป็นรูปธรรม สอดคล้องกับกิจกรรมในแผน วัดพฤติกรรมได้จริง ชัดเจน และไม่กำกวม
5. คุณต้องตอบกลับเป็น Compact JSON Object เท่านั้น ห้ามใส่ข้อความเกริ่นนำหรือคำลงท้ายใดๆ นอกก้อน JSON เด็ดขาด`;
}

export function buildRubricPrompt(planText: string, levelCount: number = 4): string {
  const scaleInfo = getRubricScaleInfo(levelCount);
  const sampleKeys = scaleInfo.keys.map(k => `"${k}": "คำอธิบายพฤติกรรมหรือคุณภาพในระดับนี้..."`).join(',\n          ');

  return `
กรุณาวิเคราะห์ข้อความแผนการจัดการเรียนรู้ต่อไปนี้ และสังเคราะห์เกณฑ์การประเมินรูบริกสกอร์ (Rubric Assessment) จำนวน ${levelCount} ระดับ:

ระดับคะแนนที่ต้องประเมิน:
${scaleInfo.scaleLabels.map((lbl, idx) => `- ระดับ ${scaleInfo.keys[idx]}: ${lbl}`).join('\n')}

ข้อความแผนการจัดการเรียนรู้:
---
${planText.substring(0, 15000)}
---

โครงสร้าง JSON ที่ต้องตอบกลับ (ห้ามเปลี่ยนแปลง Key เด็ดขาด):
{
  "title": "เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)",
  "levelCount": ${levelCount},
  "scaleLabels": ${JSON.stringify(scaleInfo.scaleLabels)},
  "criteria": [
    {
      "aspect": "1. ด้านความรู้ (Knowledge: K)",
      "target": "สรุปจุดประสงค์การเรียนรู้ด้านความรู้จากแผน...",
      "descriptors": {
        ${sampleKeys}
      }
    },
    {
      "aspect": "2. ด้านทักษะกระบวนการ (Process/Skill: P)",
      "target": "สรุปจุดประสงค์การเรียนรู้ด้านทักษะ/กระบวนการจากแผน...",
      "descriptors": {
        ${sampleKeys}
      }
    },
    {
      "aspect": "3. ด้านเจตคติและคุณลักษณะ (Attitude: A)",
      "target": "สรุปจุดประสงค์การเรียนรู้ด้านเจตคติ/คุณลักษณะจากแผน...",
      "descriptors": {
        ${sampleKeys}
      }
    }
  ]
}
`.trim();
}

export function parseRubricResponse(rawText: string, levelCount: number = 4): RubricData {
  const scaleInfo = getRubricScaleInfo(levelCount);

  let parsed: any = null;
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      try {
        const cleaned = jsonMatch[0]
          .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
          .replace(/\\'/g, "'");
        parsed = JSON.parse(cleaned);
      } catch (err) {
        console.warn('Failed to parse rubric JSON:', err);
      }
    }
  }

  if (!parsed || !Array.isArray(parsed.criteria) || parsed.criteria.length === 0) {
    return generateStandardRubric(rawText, levelCount);
  }

  const defaultAspects = [
    '1. ด้านความรู้ (Knowledge: K)',
    '2. ด้านทักษะกระบวนการ (Process/Skill: P)',
    '3. ด้านเจตคติและคุณลักษณะ (Attitude: A)',
  ];

  const criteria: RubricCriterion[] = parsed.criteria.map((c: any, idx: number) => {
    const aspect = typeof c.aspect === 'string' && c.aspect.trim() ? c.aspect.trim() : (defaultAspects[idx] || `ด้านที่ ${idx + 1}`);
    const target = typeof c.target === 'string' && c.target.trim() ? c.target.trim() : '';
    const descriptors: Record<string, string> = {};

    scaleInfo.keys.forEach(k => {
      if (c.descriptors && typeof c.descriptors[k] === 'string' && c.descriptors[k].trim()) {
        descriptors[k] = c.descriptors[k].trim();
      } else {
        descriptors[k] = '-';
      }
    });

    return { aspect, target, descriptors };
  });

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)',
    levelCount,
    scaleLabels: scaleInfo.scaleLabels,
    criteria,
  };
}

export function generateStandardRubric(planText: string, levelCount: number = 4): RubricData {
  const scaleInfo = getRubricScaleInfo(levelCount);
  const topicMatch = planText.match(/(?:เรื่อง|หน่วยการเรียนรู้ที่|แผนการจัดการเรียนรู้ที่)\s*[:\s]*([^\n\r]+)/i);
  const topic = topicMatch ? topicMatch[1].trim().substring(0, 50) : 'เนื้อหาบทเรียน';

  const makeDescriptors = (dim: string) => {
    const desc: Record<string, string> = {};
    if (levelCount === 3) {
      desc.level_3 = `สามารถปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้องครบถ้วน ชัดเจน และตรงประเด็น`;
      desc.level_2 = `สามารถปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้ถูกต้องเป็นส่วนใหญ่ แต่ยังขาดรายละเอียดบางส่วน`;
      desc.level_1 = `สามารถปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้เพียงเล็กน้อย ต้องได้รับคำแนะนำช่วยเหลือ`;
    } else if (levelCount === 5) {
      desc.level_5 = `มีความเชี่ยวชาญสูง ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้องสมบูรณ์ และประยุกต์ใช้ได้อย่างสร้างสรรค์`;
      desc.level_4 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้อง ชัดเจน และตรงประเด็นเป็นอย่างดี`;
      desc.level_3 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้ถูกต้องตามเกณฑ์มาตรฐานเป็นส่วนใหญ่`;
      desc.level_2 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้บางส่วน ต้องได้รับการกระตุ้นหรือชี้แนะเพิ่มเติม`;
      desc.level_1 = `ไม่สามารถปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้อง หรือต้องได้รับคำแนะนำอย่างใกล้ชิด`;
    } else {
      desc.level_4 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้องครบถ้วน ชัดเจน และสามารถเชื่อมโยงได้อย่างมีเหตุผล`;
      desc.level_3 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้อย่างถูกต้องเป็นส่วนใหญ่ ชัดเจนตามเกณฑ์ที่กำหนด`;
      desc.level_2 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้บางส่วน แต่ยังมีข้อผิดพลาดหรือขาดความสมบูรณ์`;
      desc.level_1 = `ปฏิบัติ/อธิบาย${dim}เรื่อง ${topic} ได้น้อยมาก ต้องได้รับคำแนะนำและการดูแลอย่างใกล้ชิด`;
    }
    return desc;
  };

  return {
    title: `เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment) — ${topic}`,
    levelCount,
    scaleLabels: scaleInfo.scaleLabels,
    criteria: [
      {
        aspect: '1. ด้านความรู้ (Knowledge: K)',
        target: `มีความรู้ความเข้าใจในหลักการและเนื้อหาเรื่อง ${topic}`,
        descriptors: makeDescriptors('ความรู้และหลักการ'),
      },
      {
        aspect: '2. ด้านทักษะกระบวนการ (Process/Skill: P)',
        target: `มีทักษะการปฏิบัติ การคิดวิเคราะห์ และการแก้ปัญหาเรื่อง ${topic}`,
        descriptors: makeDescriptors('ทักษะกระบวนการปฏิบัติ'),
      },
      {
        aspect: '3. ด้านเจตคติและคุณลักษณะ (Attitude: A)',
        target: `มีความมุ่งมั่น ใฝ่เรียนรู้ และมีส่วนร่วมในกิจกรรมการเรียนรู้อย่างสม่ำเสมอ`,
        descriptors: makeDescriptors('ความกระตือรือร้นและคุณลักษณะ'),
      },
    ],
  };
}

// ============================================================
// Multi-Instrument Rubric Generator — Smart Section 9 Extractor,
// Single-Call Prompts, AI Refine Prompts & Strict JSON Parser
// ============================================================

const DOMAIN_DEFAULT_LABELS: Record<RubricDomain, string> = {
  K: 'ด้านความรู้ (K)',
  P: 'ด้านทักษะและกระบวนการ (P)',
  A: 'ด้านคุณลักษณะอันพึงประสงค์ (A)',
};

const DOMAIN_SORT_ORDER: Record<RubricDomain, number> = { K: 0, P: 1, A: 2 };

function normalizeRubricLevelCount(level: unknown, fallback: RubricLevelCount = 4): RubricLevelCount {
  const n = Number(level);
  if (n === 3 || n === 4 || n === 5) return n;
  return fallback;
}

function cleanElementPlainText(el: Element | null | undefined): string {
  if (!el) return '';
  return (el.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function tableElementToMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.querySelectorAll('tr'));
  const mdRows: string[] = [];

  for (const tr of rows) {
    const cells = Array.from(tr.querySelectorAll('th, td')).map(cell => {
      const clone = cell.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('br').forEach(br => br.replaceWith(' / '));
      return (clone.textContent || '')
        .replace(/\u00A0/g, ' ')
        .replace(/\|/g, '/')
        .replace(/\s+/g, ' ')
        .trim();
    });
    if (cells.some(Boolean)) {
      mdRows.push(`| ${cells.join(' | ')} |`);
      if (mdRows.length === 1) {
        mdRows.push(`| ${cells.map(() => '---').join(' | ')} |`);
      }
    }
  }
  return mdRows.join('\n');
}

function isEvaluationTable(table: HTMLTableElement): boolean {
  const firstRows = Array.from(table.querySelectorAll('tr')).slice(0, 2);
  for (const tr of firstRows) {
    const rowText = cleanElementPlainText(tr);
    const hasMethodOrTool = /(?:วิธี(?:การ)?วัด|เครื่องมือ(?:วัด)?|เกณฑ์(?:การ)?(?:วัด|ประเมิน))/.test(rowText);
    const hasObjOrDim = /(?:จุดประสงค์|สิ่งที่ต้องการวัด|ประเด็น|ด้านความรู้|ความรู้\s*\(K\))/.test(rowText);
    if (hasMethodOrTool && (hasObjOrDim || tr.querySelectorAll('th, td').length >= 3)) {
      return true;
    }
  }
  return false;
}

/**
 * ระบบสกัดข้อมูลจากไฟล์ Word (.docx HTML) แบบ 2 ชั้น (Smart Section 9 Extractor)
 * - ชั้นที่ 1: ตรวจจับหัวข้อ "9. การวัดผลประเมินผล" และตารางวัดผลแปลงเป็น Markdown + แนบบริบทสั้น (ชื่อเรื่อง, ระดับชั้น, จุดประสงค์ K-P-A, กิจกรรม)
 * - ชั้นที่ 2: หากไม่พบส่วนวัดผลหรือเครื่องมือไม่ครบ 3 ด้าน (K, P, A) จะสลับเป็น full_plan_fallback ส่งเนื้อหาแผนแบบกระชับให้ AI สังเคราะห์ครบ 3 ด้าน
 */
export function extractRubricContextFromDocxHtml(
  html: string,
  fileName: string = ''
): RubricExtractionResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html || '', 'text/html');

  // ตัดรูปภาพ / script / style ออกทั้งหมดเพื่อประหยัด Token
  doc.querySelectorAll('img, script, style, svg').forEach(el => el.remove());

  const blocks = Array.from(doc.body.children);
  const allBlocksMarkdown: string[] = [];
  const plainLines: string[] = [];

  // ดึงโครงสร้างแต่ละบล็อกพร้อมรักษาตารางเป็น Markdown Table
  const structuredBlocks: Array<{
    tag: string;
    text: string;
    markdown: string;
    isTable: boolean;
    isEvalTable: boolean;
  }> = [];

  for (const el of blocks) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'table') {
      const tbl = el as HTMLTableElement;
      const md = tableElementToMarkdown(tbl);
      const txt = cleanElementPlainText(tbl);
      if (md) {
        allBlocksMarkdown.push(md);
        plainLines.push(txt);
        structuredBlocks.push({
          tag,
          text: txt,
          markdown: md,
          isTable: true,
          isEvalTable: isEvaluationTable(tbl),
        });
      }
    } else {
      const txt = cleanElementPlainText(el);
      if (txt) {
        allBlocksMarkdown.push(txt);
        plainLines.push(txt);
        structuredBlocks.push({
          tag,
          text: txt,
          markdown: txt,
          isTable: false,
          isEvalTable: false,
        });
      }
    }
  }

  // Fallback กรณีเอกสารไม่มี element ลูกโดยตรง (มีแต่ text node)
  if (structuredBlocks.length === 0) {
    const bodyText = cleanElementPlainText(doc.body);
    if (bodyText) {
      allBlocksMarkdown.push(bodyText);
      plainLines.push(bodyText);
      structuredBlocks.push({
        tag: 'p',
        text: bodyText,
        markdown: bodyText,
        isTable: false,
        isEvalTable: false,
      });
    }
  }

  const fullPlainText = plainLines.join('\n').trim();
  const rawTextLength = fullPlainText.length;

  // สกัดชื่อเรื่อง & ระดับชั้นจากส่วนต้นของเอกสาร
  const headerSlice = plainLines.slice(0, 25).join('\n');
  let lessonTopic = '';
  const topicMatch = headerSlice.match(
    /(?:เรื่อง|แผนการจัดการเรียนรู้(?:ที่\s*\d+)?\s*(?:เรื่อง)?|ชื่อแผน)\s*[:：]?\s*([^\n\r|]{2,100})/
  );
  if (topicMatch) {
    lessonTopic = topicMatch[1]
      .replace(/\s*(?:เวลา|จำนวน|ชั้น|ระดับชั้น|ภาคเรียน|ปีการศึกษา|กลุ่มสาระ)[\s\S]*$/, '')
      .trim();
  }
  if (!lessonTopic) {
    const subjMatch = headerSlice.match(/รายวิชา\s*[:：]?\s*([^\n\r|]{2,80})/);
    if (subjMatch) {
      lessonTopic = subjMatch[1].replace(/\s*(?:รหัสวิชา|ชั้น|ภาคเรียน)[\s\S]*$/, '').trim();
    }
  }
  if (!lessonTopic && fileName) {
    lessonTopic = fileName.replace(/\.docx$/i, '').replace(/[_]+/g, ' ').trim();
  }
  if (!lessonTopic) {
    lessonTopic = 'แผนการจัดการเรียนรู้';
  }

  let gradeLevel = '';
  const gradeMatch = headerSlice.match(
    /(?:ระดับชั้น|ชั้น)\s*[:：]?\s*((?:มัธยมศึกษาปีที่|ประถมศึกษาปีที่|อนุบาลปีที่|อนุบาล|ม\.|ป\.|อ\.)\s*\d+(?:\/\d+)?)/
  );
  if (gradeMatch) {
    gradeLevel = gradeMatch[1].trim();
  }

  // สกัดบริบทสั้นๆ: จุดประสงค์การเรียนรู้ (K, P, A) และสรุปกิจกรรมการเรียนรู้
  const objectiveLines: string[] = [];
  const activityLines: string[] = [];
  let activeCapture: 'none' | 'objectives' | 'activities' = 'none';

  for (const blk of structuredBlocks) {
    const t = blk.text;
    if (/^(?:[4๔]\.?\s*)?(?:จุดประสงค์การเรียนรู้|จุดประสงค์รายวิชา|จุดประสงค์นำทาง)/.test(t)) {
      activeCapture = 'objectives';
      objectiveLines.push(blk.markdown);
      continue;
    }
    if (/^(?:[7๗]\.?\s*)?(?:กิจกรรมการเรียนรู้|กระบวนการจัดการเรียนรู้|ขั้นตอนการจัดกิจกรรมการเรียนรู้)/.test(t)) {
      activeCapture = 'activities';
      activityLines.push(blk.markdown);
      continue;
    }
    if (
      /^(?:[5-68-9๕-๖๘-๙]|10|11|๑๐|๑๑)\.?\s*(?:สาระการเรียนรู้|สมรรถนะ|สื่อ|การวัด|กิจกรรมเสนอแนะ|งานที่มอบหมาย|บันทึกหลัง)/.test(
        t
      )
    ) {
      activeCapture = 'none';
      continue;
    }
    if (activeCapture === 'objectives' && objectiveLines.join('\n').length < 1600) {
      objectiveLines.push(blk.markdown);
    } else if (activeCapture === 'activities' && activityLines.join('\n').length < 2400) {
      activityLines.push(blk.markdown);
    }
  }

  // ชั้นที่ 1: ตรวจจับหัวข้อ "9. การวัดผลประเมินผล" หรือตารางวัดผลประเมินผลโดยตรง
  const sec9HeadingRe =
    /(?:^|\s)(?:[9๙]\.?\s*)?(?:การวัดผลประเมินผล|การวัดและประเมินผล|การวัดผลและประเมินผล|การประเมินผลการเรียนรู้)/;
  const nextSectionRe =
    /^(?:(?:10|11|๑๐|๑๑)\.?\s*|กิจกรรมเสนอแนะ|งานที่มอบหมาย|บันทึกหลัง|ข้อเสนอแนะ|ภาคผนวก|ลงชื่อ)/;

  const section9Parts: string[] = [];
  let inSection9 = false;
  let foundEvalTableInSec9 = false;

  for (const blk of structuredBlocks) {
    if (!inSection9) {
      if (!blk.isTable && blk.text.length < 160 && sec9HeadingRe.test(blk.text)) {
        inSection9 = true;
        section9Parts.push(blk.markdown);
        continue;
      }
      if (blk.isEvalTable) {
        inSection9 = true;
        foundEvalTableInSec9 = true;
        section9Parts.push(blk.markdown);
        continue;
      }
    } else {
      if (!blk.isTable && nextSectionRe.test(blk.text)) {
        break;
      }
      if (blk.isTable && blk.isEvalTable) {
        foundEvalTableInSec9 = true;
      }
      section9Parts.push(blk.markdown);
      if (section9Parts.join('\n').length > 6500) break;
    }
  }

  const section9Markdown = section9Parts.join('\n\n').trim();

  // ตรวจสอบว่าส่วนที่ 9 ที่พบมีข้อมูลครบทั้ง 3 ด้าน (K, P, A) หรือไม่
  const hasK = /(?:ความรู้|\(\s*K\s*\)|ด้าน\s*K|\bK\s*[:：])/i.test(section9Markdown);
  const hasP = /(?:ทักษะ|กระบวนการ|\(\s*P\s*\)|ด้าน\s*P|\bP\s*[:：])/i.test(section9Markdown);
  const hasA = /(?:คุณลักษณะ|เจตคติ|จิตพิสัย|\(\s*A\s*\)|ด้าน\s*A|\bA\s*[:：])/i.test(section9Markdown);
  const hasInstrumentKeyword =
    foundEvalTableInSec9 ||
    /(?:แบบประเมิน|แบบสังเกต|แบบทดสอบ|ใบงาน|แบบตรวจ|รูบริก|เครื่องมือ|ชิ้นงาน|ตอบคำถาม)/.test(section9Markdown);

  const isSection9Complete =
    section9Markdown.length >= 60 && hasK && hasP && hasA && hasInstrumentKeyword;

  const contextLines: string[] = [
    `ชื่อเรื่อง/หัวข้อ: ${lessonTopic}`,
    gradeLevel ? `ระดับชั้น: ${gradeLevel}` : '',
    objectiveLines.length > 0 ? `จุดประสงค์การเรียนรู้ (K-P-A):\n${objectiveLines.join('\n').slice(0, 1600)}` : '',
    activityLines.length > 0 ? `สรุปกิจกรรมการเรียนรู้:\n${activityLines.join('\n').slice(0, 2400)}` : '',
  ].filter(Boolean);

  const contextSummary = contextLines.join('\n\n');
  const fullPlanCompact = allBlocksMarkdown.join('\n\n').slice(0, 14000);

  return {
    detectionMode: isSection9Complete ? 'section_9' : 'full_plan_fallback',
    lessonTopic,
    gradeLevel,
    rawTextLength,
    section9Markdown,
    contextSummary,
    fullPlanCompact,
  };
}

export function buildMultiRubricSystemInstruction(): string {
  return `คุณคือผู้เชี่ยวชาญระดับสูงด้านการวัดและประเมินผลการเรียนรู้ และการจัดทำเกณฑ์การประเมินรูบริกสกอร์ (Multi-Instrument Analytical Rubrics) ตามมาตรฐาน วPA ของกระทรวงศึกษาธิการ ประเทศไทย

กฎเหล็กที่ต้องปฏิบัติตามอย่างเคร่งครัด:

### กฎข้อ A: ตรวจเช็กและยุบรวมตามเครื่องมือวัด (Group by Instrument, NOT by Domain)
1. ก่อนสร้างตาราง ให้ตรวจเช็กคู่ระหว่าง "จุดประสงค์การเรียนรู้ (K, P, A)" กับ "เครื่องมือวัดผล" ในส่วนการวัดผลประเมินผลของแผนก่อนเสมอ (หมายเหตุ: ข้อ 4 จุดประสงค์การเรียนรู้ในแผนอาจเขียนแบบเรียงข้อต่อเนื่อง 1., 2., 3. โดยลงท้ายแต่ละข้อด้วยวงเล็บ "(K)", "(P)", "(A)" แทนการแยกหัวข้อย่อยด้าน ให้จำแนกด้านแต่ละข้อจากสัญลักษณ์ "(K)", "(P)", "(A)" ท้ายประโยคอย่างแม่นยำ)
2. หากจุดประสงค์หลายข้อหรือหลายด้านใช้เครื่องมือวัดเดียวกัน (เช่น ด้าน K และด้าน P ต่างก็ใช้ "แบบทดสอบท้ายบท" หรือ "แบบประเมินใบงาน") ต้องยุบรวมเป็นตารางรูบริกเดียว ("1 เครื่องมือ = 1 ตาราง"):
   - ระบุ domains เป็นอาเรย์ของทุกด้านที่ใช้เครื่องมือนั้นร่วมกัน เช่น ["K", "P"]
   - ระบุ domainLabel ให้ครอบคลุมทุกด้าน เช่น "ด้านความรู้ (K) และด้านทักษะและกระบวนการ (P)"
   - นำประเด็นการประเมินย่อย (criteria) ของทั้งด้าน K และด้าน P มาเรียงเป็นแถวต่อกันในตารางเดียวกัน
3. ข้อห้ามเด็ดขาด: ห้ามแยกเครื่องมือเดียวกันออกเป็น 2 ตารางด้วยการเติมวงเล็บ "(ด้านความรู้)" หรือ "(ด้านทักษะกระบวนการ)" หรือ "(K)" / "(P)" ต่อท้ายชื่อเครื่องมือ
4. หากในข้อ 9 ระบุเครื่องมือวัดต่างชนิดกันหลายชิ้น (เช่น แบบประเมินการตอบคำถาม + แบบประเมินใบงาน + แบบประเมินคุณลักษณะฯ) ให้สร้าง 1 ตารางต่อ 1 ชนิดเครื่องมือ และต้องครอบคลุมครบทั้ง 3 ด้าน (K, P, A) เสมอ โดยเรียงลำดับตารางตามโดเมนแรก K -> P -> A (หากด้านใดขาดในข้อ 9 ให้สังเคราะห์เครื่องมือที่เหมาะสมจากกิจกรรมในแผนเติมให้ครบ)

### กฎข้อ B: คิด "ประเด็นการประเมิน (aspect)" ให้สั้น กระชับ แยกทีละประเด็น และสอดคล้องกับจุดประสงค์
1. ห้ามลอกประโยคจุดประสงค์การเรียนรู้มาทั้งประโยค (ห้ามขึ้นต้นด้วย "นักเรียนสามารถ...", "นักเรียนมีความ...", "ผู้เรียน...")
2. ห้ามรวบหลายคุณลักษณะหรือหลายทักษะไว้ในแถวเดียวกันด้วยคำว่า "และ" (เช่น ห้ามเขียน "ความรับผิดชอบและวินัย", "ความซื่อสัตย์และจริยธรรม")
3. ให้สังเคราะห์และสกัดออกมาเป็น "คำนาม/วลีสั้นกระชับ (1–5 คำ) แยก 1 แถวต่อ 1 ประเด็นย่อยชัดเจน" ที่ครอบคลุมครบทุกองค์ประกอบของจุดประสงค์การเรียนรู้

### กฎข้อ C: ความถูกต้องของระดับคะแนนและ JSON
1. จำนวนสมาชิกใน descriptors ของทุกแถวต้องเท่ากับ levelCount เป๊ะ เรียงจากคะแนนสูงสุดไปต่ำสุด ห้ามมีค่าว่างหรือ null
2. คำอธิบายในแต่ละระดับต้องไล่ระดับคุณภาพอย่างเป็นรูปธรรม ชัดเจน วัดพฤติกรรมได้จริง และอิงจากกิจกรรมในคาบ
3. ตอบกลับเป็น JSON Object ล้วนตามโครงสร้าง MultiRubricData เท่านั้น ห้ามใส่คำเกริ่นนำ คำอธิบาย หรือ Markdown Backticks นอก JSON`;
}

export function buildMultiRubricPrompt(
  extraction: RubricExtractionResult,
  levelCount: RubricLevelCount = 4
): string {
  const scaleInfo = getRubricScaleInfo(levelCount);
  const sampleDescriptors = scaleInfo.scaleLabels.map(
    lbl => `คำอธิบายพฤติกรรมระดับ ${lbl} ที่สอดคล้องกับกิจกรรมจริงในแผน`
  );

  const sourceBlock =
    extraction.detectionMode === 'section_9'
      ? `โหมดการสกัดข้อมูล: section_9 (ตรวจพบหัวข้อการวัดผลประเมินผลครบ 3 ด้าน K, P, A)
คำสั่งเพิ่มเติม: ให้ตรวจจับคู่ "จุดประสงค์ <-> เครื่องมือวัด" จากตารางด้านล่าง หากหลายด้านใช้เครื่องมือเดียวกันต้องยุบรวมเป็น 1 ตารางเดียว (domains: ["K", "P"] ฯลฯ) และห้ามเติมวงเล็บชื่อด้านต่อท้ายชื่อเครื่องมือ

--- บริบทแผนการสอน ---
${extraction.contextSummary}

--- ส่วนที่ 9: การวัดผลประเมินผล (Markdown) ---
${extraction.section9Markdown}`
      : `โหมดการสกัดข้อมูล: full_plan_fallback (ไม่พบตารางการวัดผลประเมินผลครบทั้ง 3 ด้านในไฟล์)
คำสั่งเพิ่มเติม: ให้วิเคราะห์จุดประสงค์และกิจกรรมการเรียนรู้จากแผนการสอนทั้งฉบับ แล้วออกแบบเครื่องมือการวัดผลประเมินผลที่เหมาะสมให้ครอบคลุมครบทั้ง 3 ด้าน (K, P, A) โดยยึดหลัก "1 เครื่องมือ = 1 ตาราง" (หากเครื่องมือเดียววัดหลายด้านให้ยุบรวมในตารางเดียว)
${extraction.section9Markdown ? `\n--- ส่วนวัดผลบางส่วนที่พบในไฟล์ ---\n${extraction.section9Markdown}\n` : ''}
--- เนื้อหาแผนการจัดการเรียนรู้ (ฉบับกระชับ) ---
${extraction.fullPlanCompact}`;

  return `กรุณาสร้างเกณฑ์การประเมินรูบริกสกอร์แบบแยกตามเครื่องมือการวัดผล (Multi-Instrument Rubric) จำนวน ${levelCount} ระดับ:
- scaleLabels: ${JSON.stringify(scaleInfo.scaleLabels)}
- scoringGuide: ${JSON.stringify(scaleInfo.guideEntries)}

--- ตัวอย่างอ้างอิงที่ถูกต้อง (Few-Shot Examples — ต้องยึดตามแนวทางนี้อย่างเคร่งครัด) ---
ตัวอย่างที่ 1 (ด้านคุณลักษณะอันพึงประสงค์ A — แยกประเด็นเดี่ยวจากจุดประสงค์ รวมถึงรูปแบบเรียงข้อลงท้ายด้วย (K)/(P)/(A)):
- จุดประสงค์ในแผน (ตัวอย่างข้อ 4 รูปแบบใหม่):
  "1. นักเรียนสามารถอธิบายความหมายของสัญลักษณ์ลิขสิทธิ์แต่ละประเภทได้ถูกต้อง (K)"
  "2. นักเรียนสามารถเขียนวิเคราะห์ข่าวระบุข้อกฎหมาย พ.ร.บ.คอมพิวเตอร์ ที่เกี่ยวข้องได้ถูกต้อง (P)"
  "3. นักเรียนมีความรับผิดชอบส่งข้อสอบตรงเวลา (A)"
  "4. นักเรียนมีความซื่อสัตย์ในการทำแบบทดสอบ (A)"
  "5. นักเรียนมีวินัยในการเรียน (A)"
- criteria[].aspect ที่ถูกต้องสำหรับด้าน (A) (แยกเป็นแถวสั้นกระชับ 1–5 คำ ไม่ลอกทั้งประโยค ไม่ติด "(A)" และไม่รวบด้วยคำว่า "และ"):
  1. "ความรับผิดชอบ"
  2. "การส่งงานตรงเวลา"
  3. "ความซื่อสัตย์"
  4. "มีวินัย"

ตัวอย่างที่ 2 (ด้าน K และ P ใช้เครื่องมือเดียวกัน — ยุบรวมเป็นตารางเดียว):
- ข้อ 9 ในแผนระบุ: K ใช้ "แบบทดสอบท้ายบท" และ P ใช้ "แบบทดสอบท้ายบท"
- ผลลัพธ์ที่ถูกต้อง: สร้าง 1 ตารางเดียว ชื่อ instrumentName: "แบบประเมินแบบทดสอบท้ายบท", domains: ["K", "P"], domainLabel: "ด้านความรู้ (K) และด้านทักษะและกระบวนการ (P)" (ห้ามแยกเป็น 2 ตารางที่มีวงเล็บต่อท้าย)
- criteria[].aspect ที่ถูกต้อง: แยกประเด็นย่อยของทั้ง K และ P เรียงต่อกันในตารางเดียว เช่น
  1. "ความหมายสัญลักษณ์ CC"
  2. "เงื่อนไขการใช้งานผลงาน"
  3. "การวิเคราะห์การละเมิดลิขสิทธิ์"
  4. "การเลือกใช้สัญลักษณ์ CC"

${sourceBlock}

ตอบกลับเป็น JSON Object ตาม Schema นี้เท่านั้น (ห้ามเปลี่ยนชื่อ Key):
{
  "lessonTopic": ${JSON.stringify(extraction.lessonTopic)},
  "gradeLevel": ${JSON.stringify(extraction.gradeLevel || '')},
  "detectionSource": ${JSON.stringify(extraction.detectionMode)},
  "levelCount": ${levelCount},
  "scaleLabels": ${JSON.stringify(scaleInfo.scaleLabels)},
  "scoringGuide": ${JSON.stringify(scaleInfo.guideEntries)},
  "rubrics": [
    {
      "id": "rubric-kp-1",
      "domains": ["K", "P"],
      "domainLabel": "ด้านความรู้ (K) และด้านทักษะและกระบวนการ (P)",
      "instrumentName": "ชื่อเครื่องมือจริง เช่น แบบประเมินแบบทดสอบท้ายบท (ห้ามเติมวงเล็บด้านต่อท้าย)",
      "criteria": [
        {
          "aspect": "ประเด็นย่อยสั้นกระชับ 1–5 คำ (แยกประเด็นเดี่ยว ห้ามรวบด้วยคำว่า และ)",
          "descriptors": ${JSON.stringify(sampleDescriptors)}
        },
        {
          "aspect": "ประเด็นย่อยที่ 2",
          "descriptors": ${JSON.stringify(sampleDescriptors)}
        }
      ]
    },
    {
      "id": "rubric-a-1",
      "domains": ["A"],
      "domainLabel": "ด้านคุณลักษณะอันพึงประสงค์ (A)",
      "instrumentName": "แบบประเมินคุณลักษณะอันพึงประสงค์และจิตพิสัย",
      "criteria": [
        {
          "aspect": "ความรับผิดชอบ",
          "descriptors": ${JSON.stringify(sampleDescriptors)}
        },
        {
          "aspect": "ความซื่อสัตย์",
          "descriptors": ${JSON.stringify(sampleDescriptors)}
        },
        {
          "aspect": "มีวินัย",
          "descriptors": ${JSON.stringify(sampleDescriptors)}
        }
      ]
    }
  ]
}`.trim();
}

export function buildRubricRefineSystemInstruction(): string {
  return `คุณคือผู้เชี่ยวชาญด้านการปรับปรุงเกณฑ์การประเมินรูบริก (Multi-Instrument Rubric Editor) มาตรฐาน วPA

กฎเหล็กในการปรับแก้ (Strict Preservation + Instrument Grouping + Single-Aspect Criteria):
1. แก้ไข เพิ่ม หรือลบ เฉพาะตาราง แถว ประเด็น หรือถ้อยคำตามคำสั่งของผู้ใช้เท่านั้น ส่วนอื่นที่ไม่ได้สั่งแก้ไขให้คงข้อความเดิมไว้ 100%
2. ยึดกฎ "1 เครื่องมือ = 1 ตาราง" (Group by Instrument): หากหลายด้านใช้เครื่องมือวัดเดียวกันต้องยุบรวมอยู่ในตารางเดียวโดยระบุ domains: ["K", "P"] และ domainLabel ที่ครอบคลุมทุกด้าน ห้ามเติมวงเล็บ "(ด้านความรู้)" หรือ "(ด้านทักษะกระบวนการ)" เพื่อแยกเป็น 2 ตาราง
3. ยึดกฎ "ประเด็นการประเมิน (aspect) แบบแยกประเด็นเดี่ยว": คำนาม/วลีสั้นกระชับ 1–5 คำ ห้ามลอกประโยคจุดประสงค์ทั้งประโยค (ห้ามขึ้นต้นด้วย "นักเรียนสามารถ...", "นักเรียนมีความ...") และห้ามรวบหลายคุณลักษณะ/ทักษะในแถวเดียวด้วยคำว่า "และ" (เช่น แยกเป็น "ความรับผิดชอบ", "การส่งงานตรงเวลา", "ความซื่อสัตย์", "มีวินัย")
4. คงจำนวน levelCount, scaleLabels และ scoringGuide เดิมไว้เสมอ เว้นแต่ผู้ใช้สั่งเปลี่ยนระดับคะแนนโดยตรง (เช่น เปลี่ยนเป็น 3, 4 หรือ 5 ระดับ) ซึ่งต้องปรับจำนวน descriptors ทุกแถวให้ตรงกับ levelCount ใหม่ครบถ้วน
5. ตอบกลับเป็น JSON Object ตามโครงสร้าง MultiRubricData ฉบับสมบูรณ์เท่านั้น (ใช้ฟิลด์ domains: ["K"] เป็นอาเรย์) ห้ามมีข้อความอื่นนอก JSON`;
}

export function buildRubricRefinePrompt(
  currentData: MultiRubricData,
  userInstruction: string
): string {
  return `เกณฑ์การประเมินรูบริกปัจจุบัน (JSON ล่าสุดที่รวมข้อความที่ครูแก้ไขแล้ว):
${JSON.stringify(currentData)}

คำสั่งปรับแก้จากครูผู้สอน:
"${userInstruction.trim()}"

โปรดส่งคืน MultiRubricData JSON ฉบับสมบูรณ์ที่ปรับแก้เฉพาะส่วนที่สั่ง คงส่วนอื่นไว้ตามเดิม 100% และยึดกฎ 1 เครื่องมือ = 1 ตาราง พร้อมแยกประเด็นการประเมิน (aspect) เป็นคำสั้นกระชับแยกทีละประเด็น`.trim();
}

// ============================================================
// Client-Side Normalization & Deduplication Guard
// ป้องกัน AI เผลอแยกเครื่องมือเดียวกันออกเป็นหลายตาราง
// ============================================================

const TRAILING_DOMAIN_PAREN_RE = /\s*\((?:ด้าน[^)]*|[KPA\s,/+&]+)\)\s*$/i;
const GENERIC_INSTRUMENT_PREFIX_RE = /^(?:เกณฑ์การประเมิน|แบบสังเกตพฤติกรรม|แบบประเมิน|แบบตรวจ|แบบสังเกต)\s*/i;

/**
 * ล้างวงเล็บระบุโดเมนท้ายชื่อเครื่องมือ เช่น "(ด้านความรู้)", "(ด้านทักษะกระบวนการ)", "(K)", "(P)"
 * เพื่อให้หัวตารางแสดงเฉพาะชื่อเครื่องมือวัดจริง
 */
export function cleanInstrumentDisplayName(name: string): string {
  let clean = (name || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  let prev = '';
  while (clean && clean !== prev) {
    prev = clean;
    clean = clean.replace(TRAILING_DOMAIN_PAREN_RE, '').trim();
  }
  return clean.replace(/[\s\-–—:：]+$/, '').trim();
}

/**
 * สร้างคีย์มาตรฐานสำหรับเปรียบเทียบว่า 2 ตารางคือ "เครื่องมือวัดเดียวกัน" หรือไม่
 * - ลบวงเล็บระบุโดเมนท้ายชื่อ
 * - ลบคำนำหน้าทั่วไปออกเฉพาะตอนสร้าง Key (เช่น แบบประเมิน / แบบตรวจ / แบบสังเกตพฤติกรรม / แบบสังเกต / เกณฑ์การประเมิน)
 * - ลบช่องว่างทั้งหมดและแปลงเป็นตัวพิมพ์เล็ก
 */
export function getNormalizedInstrumentKey(name: string): string {
  let key = cleanInstrumentDisplayName(name);
  let prev = '';
  while (key && key !== prev) {
    prev = key;
    key = key.replace(GENERIC_INSTRUMENT_PREFIX_RE, '').trim();
  }
  return key.replace(/\s+/g, '').toLowerCase();
}

function choosePreferredInstrumentName(existingName: string, incomingName: string): string {
  const a = cleanInstrumentDisplayName(existingName);
  const b = cleanInstrumentDisplayName(incomingName);
  if (!a) return b;
  if (!b) return a;
  const aHasPrefix = /^แบบประเมิน/.test(a);
  const bHasPrefix = /^แบบประเมิน/.test(b);
  if (bHasPrefix && !aHasPrefix) return b;
  if (aHasPrefix && !bHasPrefix) return a;
  return a.length <= b.length ? a : b;
}

/**
 * ตัวกรองยุบรวมอัตโนมัติฝั่ง Client (ทำงานทันทีหลัง Parse JSON ทั้งรอบสร้างครั้งแรกและรอบ AI Refine):
 * - Normalize `domains` เป็นอาเรย์เสมอ (รองรับทั้ง `domains[]` และ `domain` เดี่ยว)
 * - ยุบรวมตารางที่มี `getNormalizedInstrumentKey(instrumentName)` ตรงกันเป็น 1 ตารางเดียว
 * - รวม `domains` แบบไม่ซ้ำ เรียง K -> P -> A, สร้าง `domainLabel` ใหม่, คงชื่อเครื่องมือที่สะอาด
 * - รวม `criteria` ต่อท้ายโดยคัดกรองไม่ให้มี `aspect` ชื่อซ้ำกัน
 * - เรียงลำดับตารางสุดท้ายตามโดเมนแรก (K -> P -> A)
 */
export function normalizeAndMergeRubrics(data: MultiRubricData): MultiRubricData {
  const levelCount = normalizeRubricLevelCount(data.levelCount, 4);
  const scaleInfo = getRubricScaleInfo(levelCount);

  const mergedMap = new Map<string, RubricInstrumentTable>();
  const aspectSeenMap = new Map<string, Set<string>>();
  let fallbackKeySeq = 0;

  for (const rawTable of data.rubrics || []) {
    if (!rawTable || typeof rawTable !== 'object') continue;

    const tableDomains = getRubricDomains(rawTable);
    const resolvedDomains: RubricDomain[] = tableDomains.length > 0 ? tableDomains : ['K'];

    const cleanedName =
      cleanInstrumentDisplayName(rawTable.instrumentName || '') ||
      (resolvedDomains[0] === 'K'
        ? 'แบบประเมินความรู้ความเข้าใจ'
        : resolvedDomains[0] === 'P'
          ? 'แบบประเมินทักษะและกระบวนการปฏิบัติงาน'
          : 'แบบประเมินคุณลักษณะอันพึงประสงค์และจิตพิสัย');

    const normalizedKey =
      getNormalizedInstrumentKey(cleanedName) || `__unnamed_${++fallbackKeySeq}`;

    const sanitizedCriteria: RubricCriterionRow[] = (rawTable.criteria || [])
      .filter(row => row && typeof row === 'object')
      .map((row, idx) => {
        const aspect =
          typeof row.aspect === 'string' && row.aspect.trim()
            ? row.aspect.trim()
            : `ประเด็นการประเมินที่ ${idx + 1}`;
        const descriptors: string[] = [];
        for (let i = 0; i < levelCount; i++) {
          const val = row.descriptors?.[i];
          descriptors.push(typeof val === 'string' && val.trim() ? val.trim() : '-');
        }
        return { aspect, descriptors };
      });

    const existing = mergedMap.get(normalizedKey);
    if (!existing) {
      const seenAspects = new Set<string>();
      const uniqueCriteria: RubricCriterionRow[] = [];
      for (const row of sanitizedCriteria) {
        const aspKey = row.aspect.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!seenAspects.has(aspKey)) {
          seenAspects.add(aspKey);
          uniqueCriteria.push(row);
        }
      }
      if (uniqueCriteria.length === 0) {
        uniqueCriteria.push({
          aspect: 'ความถูกต้องของผลงาน',
          descriptors: scaleInfo.scaleLabels.map(lbl => `แสดงพฤติกรรมและผลงานได้ในระดับ${lbl}`),
        });
      }

      mergedMap.set(normalizedKey, {
        id: rawTable.id || `rubric-${resolvedDomains.join('-').toLowerCase()}-${mergedMap.size + 1}`,
        domains: [...resolvedDomains],
        domain: resolvedDomains[0],
        domainLabel: formatRubricDomainsLabel(resolvedDomains),
        instrumentName: cleanedName,
        criteria: uniqueCriteria,
      });
      aspectSeenMap.set(normalizedKey, seenAspects);
    } else {
      // ยุบรวมตารางเครื่องมือเดียวกัน
      const combinedDomains = Array.from(new Set<RubricDomain>([...existing.domains, ...resolvedDomains])).sort(
        (a, b) => DOMAIN_SORT_ORDER[a] - DOMAIN_SORT_ORDER[b]
      );
      existing.domains = combinedDomains;
      existing.domain = combinedDomains[0];
      existing.domainLabel = formatRubricDomainsLabel(combinedDomains);
      existing.instrumentName = choosePreferredInstrumentName(existing.instrumentName, cleanedName);

      const seenAspects = aspectSeenMap.get(normalizedKey)!;
      for (const row of sanitizedCriteria) {
        const aspKey = row.aspect.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!seenAspects.has(aspKey)) {
          seenAspects.add(aspKey);
          existing.criteria.push(row);
        }
      }
    }
  }

  // เรียงลำดับตารางสุดท้ายตามโดเมนแรก (K -> P -> A) แบบ Stable Sort
  const indexed = Array.from(mergedMap.values()).map((table, idx) => ({ table, idx }));
  indexed.sort((a, b) => {
    const domA = a.table.domains[0] || 'K';
    const domB = b.table.domains[0] || 'K';
    const diff = DOMAIN_SORT_ORDER[domA] - DOMAIN_SORT_ORDER[domB];
    return diff !== 0 ? diff : a.idx - b.idx;
  });

  // ตรวจสอบ id ไม่ให้ซ้ำกันหลังยุบรวม
  const usedIds = new Set<string>();
  const finalRubrics = indexed.map(({ table }, idx) => {
    let finalId = table.id;
    if (!finalId || usedIds.has(finalId)) {
      finalId = `rubric-${table.domains.join('').toLowerCase()}-${idx + 1}`;
    }
    usedIds.add(finalId);
    return {
      ...table,
      id: finalId,
    };
  });

  return {
    ...data,
    levelCount,
    scaleLabels: [...scaleInfo.scaleLabels],
    scoringGuide: scaleInfo.guideEntries.map(g => ({ score: g.score, label: g.label })),
    rubrics: finalRubrics,
  };
}

function stripJsonCodeFence(rawText: string): string {
  let clean = (rawText || '').trim();
  clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = clean.indexOf('{');
  const lastBrace = clean.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    clean = clean.slice(firstBrace, lastBrace + 1);
  }
  return clean;
}

/**
 * แปลงผลลัพธ์ JSON จาก AI เป็น MultiRubricData ที่ผ่านการตรวจสอบเข้มงวด + ยุบรวมเครื่องมือซ้ำอัตโนมัติ
 */
export function parseMultiRubricResponse(
  rawText: string,
  fallbackLevelCount: RubricLevelCount = 4,
  fallbackMeta?: {
    lessonTopic?: string;
    gradeLevel?: string;
    detectionSource?: 'section_9' | 'full_plan_fallback';
  },
  allowScaleChange = false
): MultiRubricData | null {
  const cleanedStr = stripJsonCodeFence(rawText);
  let parsed: any = null;

  try {
    parsed = JSON.parse(cleanedStr);
  } catch {
    try {
      const relaxed = cleanedStr
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/\\'/g, "'");
      parsed = JSON.parse(relaxed);
    } catch (err) {
      console.warn('[MultiRubric] Failed to parse JSON response:', err);
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rubrics) || parsed.rubrics.length === 0) {
    return null;
  }

  const resolvedLevelCount: RubricLevelCount = allowScaleChange
    ? normalizeRubricLevelCount(parsed.levelCount, fallbackLevelCount)
    : fallbackLevelCount;

  const scaleInfo = getRubricScaleInfo(resolvedLevelCount);

  const inferDomains = (item: any, idx: number): RubricDomain[] => {
    const explicit = getRubricDomains({
      domains: Array.isArray(item.domains) ? item.domains : undefined,
      domain: typeof item.domain === 'string' ? (item.domain.trim().toUpperCase() as RubricDomain) : undefined,
    });
    if (explicit.length > 0) return explicit;

    const hint = `${String(item.domainLabel || '')} ${String(item.instrumentName || '')}`;
    const detected: RubricDomain[] = [];
    if (/ความรู้|\(\s*K\s*\)/i.test(hint)) detected.push('K');
    if (/ทักษะ|กระบวนการ|\(\s*P\s*\)/i.test(hint)) detected.push('P');
    if (/คุณลักษณะ|เจตคติ|จิตพิสัย|\(\s*A\s*\)/i.test(hint)) detected.push('A');
    if (detected.length > 0) return detected;
    return [idx === 0 ? 'K' : idx === 1 ? 'P' : 'A'];
  };

  const normalizedRubrics: RubricInstrumentTable[] = parsed.rubrics
    .filter((item: any) => item && typeof item === 'object')
    .map((item: any, idx: number): RubricInstrumentTable => {
      const domains = inferDomains(item, idx);
      const rawInstrument = typeof item.instrumentName === 'string' ? item.instrumentName.trim() : '';
      const instrumentName =
        cleanInstrumentDisplayName(rawInstrument) ||
        (domains[0] === 'K'
          ? 'แบบประเมินความรู้ความเข้าใจ'
          : domains[0] === 'P'
            ? 'แบบประเมินทักษะและกระบวนการปฏิบัติงาน'
            : 'แบบประเมินคุณลักษณะอันพึงประสงค์และจิตพิสัย');

      const rawCriteria = Array.isArray(item.criteria) ? item.criteria : [];
      const criteria: RubricCriterionRow[] = rawCriteria
        .filter((c: any) => c && typeof c === 'object')
        .map((c: any, rIdx: number): RubricCriterionRow => {
          const aspect =
            typeof c.aspect === 'string' && c.aspect.trim()
              ? c.aspect.trim()
              : `ประเด็นการประเมินที่ ${rIdx + 1}`;

          let rawDescs: string[] = [];
          if (Array.isArray(c.descriptors)) {
            rawDescs = c.descriptors.map((d: unknown) =>
              typeof d === 'string' && d.trim() ? d.trim() : '-'
            );
          } else if (c.descriptors && typeof c.descriptors === 'object') {
            rawDescs = scaleInfo.keys.map(k => {
              const v = (c.descriptors as Record<string, unknown>)[k];
              return typeof v === 'string' && v.trim() ? v.trim() : '-';
            });
          }

          const descriptors: string[] = [];
          for (let i = 0; i < resolvedLevelCount; i++) {
            descriptors.push(rawDescs[i] || '-');
          }

          return { aspect, descriptors };
        });

      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : `rubric-${domains.join('').toLowerCase()}-${idx + 1}`;

      return {
        id,
        domains,
        domain: domains[0],
        domainLabel: formatRubricDomainsLabel(domains),
        instrumentName,
        criteria,
      };
    });

  if (normalizedRubrics.length === 0) return null;

  const detectionSource: 'section_9' | 'full_plan_fallback' =
    parsed.detectionSource === 'section_9' || parsed.detectionSource === 'full_plan_fallback'
      ? parsed.detectionSource
      : fallbackMeta?.detectionSource || 'full_plan_fallback';

  const rawData: MultiRubricData = {
    lessonTopic:
      typeof parsed.lessonTopic === 'string' && parsed.lessonTopic.trim()
        ? parsed.lessonTopic.trim()
        : fallbackMeta?.lessonTopic || 'แผนการจัดการเรียนรู้',
    gradeLevel:
      typeof parsed.gradeLevel === 'string' && parsed.gradeLevel.trim()
        ? parsed.gradeLevel.trim()
        : fallbackMeta?.gradeLevel || undefined,
    detectionSource,
    levelCount: resolvedLevelCount,
    scaleLabels: [...scaleInfo.scaleLabels],
    scoringGuide: scaleInfo.guideEntries.map(g => ({ score: g.score, label: g.label })),
    rubrics: normalizedRubrics,
  };

  // เรียกตัวกรองยุบรวมอัตโนมัติฝั่ง Client ทุกครั้งหลัง Parse JSON
  return normalizeAndMergeRubrics(rawData);
}

/**
 * Fallback สำรองแบบ Multi-Instrument ครบ 3 ด้าน (K, P, A) พร้อมประเด็นย่อยแยกทีละประเด็นเดี่ยว
 */
export function generateStandardMultiRubric(
  extraction: RubricExtractionResult,
  levelCount: RubricLevelCount = 4
): MultiRubricData {
  const scaleInfo = getRubricScaleInfo(levelCount);
  const topic = extraction.lessonTopic || 'เนื้อหาบทเรียน';

  const makeLevelDescriptions = (skillPhrase: string): string[] => {
    if (levelCount === 3) {
      return [
        `${skillPhrase}ได้อย่างถูกต้องครบถ้วน ชัดเจน และตรงประเด็นทุกข้อ`,
        `${skillPhrase}ได้ถูกต้องเป็นส่วนใหญ่ แต่ยังขาดรายละเอียดบางส่วน`,
        `${skillPhrase}ได้เพียงเล็กน้อย ต้องได้รับคำแนะนำเพิ่มเติม`,
      ];
    }
    if (levelCount === 5) {
      return [
        `${skillPhrase}ได้อย่างถูกต้องสมบูรณ์ ชัดเจน และเชื่อมโยงประยุกต์ใช้ได้อย่างสร้างสรรค์`,
        `${skillPhrase}ได้อย่างถูกต้องครบถ้วนและชัดเจนตามเกณฑ์`,
        `${skillPhrase}ได้ถูกต้องเป็นส่วนใหญ่ มีความคลาดเคลื่อนเล็กน้อย`,
        `${skillPhrase}ได้บางส่วน ต้องได้รับการชี้แนะเพิ่มเติม`,
        `${skillPhrase}ได้น้อยมาก ต้องได้รับความช่วยเหลืออย่างใกล้ชิด`,
      ];
    }
    return [
      `${skillPhrase}ได้อย่างถูกต้องครบถ้วน ชัดเจน และอธิบายเหตุผลประกอบได้ดี`,
      `${skillPhrase}ได้ถูกต้องเป็นส่วนใหญ่ สอดคล้องตามเกณฑ์ที่กำหนด`,
      `${skillPhrase}ได้บางส่วน แต่ยังมีข้อผิดพลาดหรือขาดความสมบูรณ์`,
      `${skillPhrase}ได้น้อยมาก ต้องได้รับคำแนะนำและการดูแลอย่างใกล้ชิด`,
    ];
  };

  return normalizeAndMergeRubrics({
    lessonTopic: topic,
    gradeLevel: extraction.gradeLevel || undefined,
    detectionSource: extraction.detectionMode,
    levelCount,
    scaleLabels: [...scaleInfo.scaleLabels],
    scoringGuide: scaleInfo.guideEntries.map(g => ({ score: g.score, label: g.label })),
    rubrics: [
      {
        id: 'rubric-k-1',
        domains: ['K'],
        domain: 'K',
        domainLabel: DOMAIN_DEFAULT_LABELS.K,
        instrumentName: 'แบบประเมินการตอบคำถาม',
        criteria: [
          {
            aspect: 'ความถูกต้องของสาระความรู้',
            descriptors: makeLevelDescriptions(`อธิบายและตอบคำถามเรื่อง ${topic}`),
          },
          {
            aspect: 'การอธิบายเหตุผลประกอบ',
            descriptors: makeLevelDescriptions(`เชื่อมโยงความรู้และให้เหตุผลเรื่อง ${topic}`),
          },
          {
            aspect: 'ความครบถ้วนของคำตอบ',
            descriptors: makeLevelDescriptions(`สรุปประเด็นสำคัญเรื่อง ${topic}`),
          },
        ],
      },
      {
        id: 'rubric-p-1',
        domains: ['P'],
        domain: 'P',
        domainLabel: DOMAIN_DEFAULT_LABELS.P,
        instrumentName: 'แบบประเมินการปฏิบัติงาน',
        criteria: [
          {
            aspect: 'ขั้นตอนการปฏิบัติงาน',
            descriptors: makeLevelDescriptions(`ปฏิบัติกิจกรรมตามขั้นตอนเรื่อง ${topic}`),
          },
          {
            aspect: 'คุณภาพของชิ้นงาน',
            descriptors: makeLevelDescriptions(`จัดทำชิ้นงานเรื่อง ${topic}`),
          },
          {
            aspect: 'การนำเสนอผลงาน',
            descriptors: makeLevelDescriptions(`นำเสนอผลงานเรื่อง ${topic}`),
          },
        ],
      },
      {
        id: 'rubric-a-1',
        domains: ['A'],
        domain: 'A',
        domainLabel: DOMAIN_DEFAULT_LABELS.A,
        instrumentName: 'แบบประเมินคุณลักษณะอันพึงประสงค์และจิตพิสัย',
        criteria: [
          {
            aspect: 'ความรับผิดชอบ',
            descriptors: makeLevelDescriptions('รับผิดชอบต่องานที่ได้รับมอบหมายจนสำเร็จ'),
          },
          {
            aspect: 'การส่งงานตรงเวลา',
            descriptors: makeLevelDescriptions('ส่งชิ้นงานและแบบฝึกหัดตรงตามกำหนดเวลา'),
          },
          {
            aspect: 'ความซื่อสัตย์',
            descriptors: makeLevelDescriptions('ทำงานและทำแบบทดสอบด้วยตนเองอย่างซื่อสัตย์'),
          },
          {
            aspect: 'มีวินัย',
            descriptors: makeLevelDescriptions('ปฏิบัติตามข้อตกลงและระเบียบในชั้นเรียน'),
          },
        ],
      },
    ],
  });
}

/**
 * EduPlan AI — Standalone Copy-Prompt Builder & Preview Modal (v6.1 Task 6)
 * ============================================================
 * สร้าง Plain-Text Prompt ภาษาไทยสะอาด ครบ 11 หัวข้อมาตรฐานราชการ
 * สำหรับให้ครูกดคัดลอกไปวางใน AI ภายนอก (ChatGPT, Claude, Gemini Web ฯลฯ)
 * - ไม่มี JSON Schema / Code Block / Key ภาษาอังกฤษ
 * - ยึดกฎ K-P-A, กฎประธานกิจกรรม, และกฎตารางข้อ 9 ล็อก 3 แถวครบถ้วน
 * - ZERO EMOJI POLICY (ใช้ Inline SVG สไตล์ Lucide เท่านั้น)
 * ============================================================
 */

import { getTeachingMethodGuidelines, type LessonPlanInput } from './templates';
import {
  normalizeUnitHoursValue,
  type CourseStructureBatchJob,
  type ExtractedPlanItem,
} from './structureParser';

const DOTS = '......';

function valOrDots(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s || s === '-') return DOTS;
  return s;
}

function formatUnitHoursText(raw?: string): string {
  const norm = normalizeUnitHoursValue(raw);
  if (!norm || norm === '......') return DOTS;
  return `${norm} ชั่วโมง`;
}

/**
 * สร้าง Plain-Text Prompt ภาษาไทยสำหรับสร้างแผนการจัดการเรียนรู้ 11 หัวข้อ
 * (ไม่มีคำสั่ง JSON / Code Block / Key ภาษาอังกฤษ)
 */
export function buildStandaloneLessonPlanPrompt(input: LessonPlanInput): string {
  const courseDisplay = [input.courseCode?.trim(), input.subjectName?.trim()]
    .filter(Boolean)
    .join(' ')
    .trim();

  const subjectGroup = valOrDots(input.subject);
  const gradeLevel = valOrDots(input.gradeLevel);
  const semesterYear =
    input.semester?.trim() || input.academicYear?.trim()
      ? `ภาคเรียนที่ ${valOrDots(input.semester)} ปีการศึกษา ${valOrDots(input.academicYear)}`
      : DOTS;

  const unitName = valOrDots(input.unit);
  const unitHoursText = formatUnitHoursText(input.unitHours);
  const planTitle = valOrDots(input.planName);
  const topicName = valOrDots(input.topic);
  const durationText = valOrDots(input.durationText || (input.durationMinutes ? `${input.durationMinutes} นาที` : ''));
  const schoolName = valOrDots(input.school);

  const teacherDisplay =
    input.teacherName?.trim() || input.teacherPosition?.trim()
      ? `${valOrDots(input.teacherName)}${input.teacherPosition?.trim() ? ` (ตำแหน่ง ${input.teacherPosition.trim()})` : ''}`
      : DOTS;

  const standardsText =
    input.selectedStandards && input.selectedStandards.length > 0
      ? input.selectedStandards
          .map(s => `- ${s.code}${s.title ? `: ${s.title}` : ''}`)
          .join('\n')
      : '- ให้วิเคราะห์และระบุมาตรฐานการเรียนรู้ที่สอดคล้องกับรายวิชา ระดับชั้น และเรื่องที่สอน';

  const indicatorsText =
    input.selectedIndicators && input.selectedIndicators.length > 0
      ? input.selectedIndicators
          .map(ind => `- ${ind.code}${ind.text ? `: ${ind.text}` : ''}`)
          .join('\n')
      : '- ให้วิเคราะห์และระบุตัวชี้วัดที่สอดคล้องกับรายวิชา ระดับชั้น และเรื่องที่สอน';

  const hasCustomKpa =
    Boolean(input.kpaK?.trim()) ||
    Boolean(input.kpaP?.trim()) ||
    Boolean(input.kpaA?.trim()) ||
    Boolean(input.customObjective?.trim());

  let objectivesInputBlock: string;
  if (input.objectiveMode === 'custom' && input.customObjective?.trim()) {
    objectivesInputBlock = [
      'จุดประสงค์ตั้งต้นที่ผู้สอนระบุ (ให้นำมาปรับเรียบเรียงเป็นข้อต่อเนื่องพร้อมวงเล็บ (K), (P), (A) ตามกฎด้านล่าง):',
      input.customObjective.trim(),
    ].join('\n');
  } else if (hasCustomKpa) {
    objectivesInputBlock = [
      'จุดประสงค์ตั้งต้นที่ผู้สอนระบุ (ให้ยึดเป็นแกนหลัก และปรับถ้อยคำให้ตรงตามกฎการเขียนจุดประสงค์ด้านล่าง):',
      `- ด้านความรู้ (K): ${input.kpaK?.trim() || 'ให้ช่วยร่างเพิ่มเติมให้สอดคล้องกับเนื้อหา'}`,
      `- ด้านทักษะและกระบวนการ (P): ${input.kpaP?.trim() || 'ให้ช่วยร่างเพิ่มเติมให้สอดคล้องกับเนื้อหา'}`,
      `- ด้านคุณลักษณะอันพึงประสงค์ (A): ${input.kpaA?.trim() || 'ให้ช่วยร่างเพิ่มเติมให้สอดคล้องกับเนื้อหา'}`,
    ].join('\n');
  } else {
    objectivesInputBlock =
      'ผู้สอนเว้นว่างไว้ — ให้สังเคราะห์จุดประสงค์การเรียนรู้ให้ครบทั้ง 3 ด้าน (K, P, A) สอดคล้องกับตัวชี้วัดและเรื่องที่สอนตามกฎด้านล่างอย่างเคร่งครัด';
  }

  const teachingMethod = valOrDots(input.teachingMethod || 'Active Learning');
  const methodGuideline = input.teachingMethod?.trim()
    ? getTeachingMethodGuidelines(input.teachingMethod)
    : '';

  const competenciesText =
    input.competencies && input.competencies.length > 0
      ? input.competencies.join(', ')
      : DOTS;

  const directionsText =
    input.planDirections && input.planDirections.length > 0
      ? input.planDirections.join(', ')
      : DOTS;

  const extraNotesParts = [
    input.classroomAtmosphere?.trim() ? `บรรยากาศห้องเรียน: ${input.classroomAtmosphere.trim()}` : '',
    input.additionalNotes?.trim() ? `รายละเอียดเพิ่มเติม:\n${input.additionalNotes.trim()}` : '',
    input.isEarlyChildhood && input.earlyChildhoodDomains?.length
      ? `พัฒนาการปฐมวัยที่มุ่งเน้น: ${input.earlyChildhoodDomains.join(', ')}`
      : '',
  ].filter(Boolean);
  const extraNotesText = extraNotesParts.length > 0 ? extraNotesParts.join('\n') : DOTS;

  const rawTopicForFilename = String(input.topic || '').trim();
  const safeTopicForFilename = rawTopicForFilename
    ? rawTopicForFilename.replace(/[/\\:*?"<>|]/g, '_').replace(/\s+/g, '_')
    : '<ชื่อเรื่อง>';
  const targetDocxFilename = `แผนการจัดการเรียนรู้_${safeTopicForFilename}.docx`;

  const lines: string[] = [
    'คุณคือผู้เชี่ยวชาญด้านหลักสูตรและการออกแบบแผนการจัดการเรียนรู้มาตรฐานราชการไทย (กระทรวงศึกษาธิการ)',
    'กรุณาจัดทำ "แผนการจัดการเรียนรู้" ฉบับสมบูรณ์ จำนวน 11 หัวข้อมาตรฐาน ให้ละเอียด ชัดเจน นำไปสอนจริงได้ทันที และสร้างเป็นไฟล์ Microsoft Word (.docx) ให้ดาวน์โหลดโดยตรง โดยใช้ข้อมูลตั้งต้นและข้อกำหนดต่อไปนี้',
    '',
    '============================================================',
    'ข้อมูลตั้งต้นของแผนการจัดการเรียนรู้',
    '============================================================',
    `- รายวิชา / รหัสวิชา: ${valOrDots(courseDisplay)}`,
    `- กลุ่มสาระการเรียนรู้: ${subjectGroup}`,
    `- ระดับชั้น: ${gradeLevel}`,
    `- ภาคเรียน / ปีการศึกษา: ${semesterYear}`,
    `- หน่วยการเรียนรู้: ${unitName}`,
    `- จำนวนชั่วโมงต่อหน่วยการเรียนรู้: ${unitHoursText}`,
    `- ชื่อแผนการจัดการเรียนรู้: ${planTitle}`,
    `- เรื่องที่สอน: ${topicName}`,
    `- เวลาเรียนต่อแผน: ${durationText}`,
    `- ชื่อโรงเรียน: ${schoolName}`,
    `- ชื่อ-ตำแหน่งครูผู้สอน: ${teacherDisplay}`,
    '',
    'มาตรฐานการเรียนรู้:',
    standardsText,
    '',
    'ตัวชี้วัด:',
    indicatorsText,
    '',
    'จุดประสงค์การเรียนรู้ (K / P / A):',
    objectivesInputBlock,
    '',
    `- วิธีจัดการเรียนรู้ / รูปแบบการสอน: ${teachingMethod}`,
    ...(methodGuideline ? [`แนวทางขั้นตอนของรูปแบบการสอนที่เลือก:\n${methodGuideline}`] : []),
    `- สมรรถนะสำคัญของผู้เรียน: ${competenciesText}`,
    `- ทิศทางของแผน: ${directionsText}`,
    `- แนวทาง / ข้อกำหนดเพิ่มเติม: ${extraNotesText}`,
    '',
    '============================================================',
    'มาตรฐานและข้อบังคับในการจัดทำแผนการจัดการเรียนรู้ (ต้องปฏิบัติครบทุกข้อ)',
    '============================================================',
    '',
    '1. ส่วนหัวเอกสาร (Header):',
    '   - บรรทัดแรกสุดให้ขึ้นต้นด้วยคำว่า "แผนการจัดการเรียนรู้" (ตัวหนา จัดกึ่งกลาง)',
    '   - ตามด้วยข้อมูลหัวแผนมาตรฐาน 5 แถว (จัดชิดซ้าย-ขวาสมดุล):',
    '     แถวที่ 1: รายวิชา (ซ้าย) | ระดับชั้น (ขวา)',
    '     แถวที่ 2: กลุ่มสาระการเรียนรู้ (ซ้าย) | ภาคเรียนที่ / ปีการศึกษา (ขวา)',
    '     แถวที่ 3: หน่วยการเรียนรู้ (ซ้าย) | จำนวนชั่วโมงต่อหน่วยการเรียนรู้ (ขวา)',
    '     แถวที่ 4: แผนการจัดการเรียนรู้ (ซ้าย) | จำนวนชั่วโมงต่อแผน (ขวา)',
    '     แถวที่ 5: ครูผู้สอน (ซ้าย) | ชื่อโรงเรียน (ขวา)',
    '',
    '2. โครงสร้างครบ 11 หัวข้อมาตรฐานราชการ เรียงลำดับดังนี้:',
    '   1. มาตรฐานการเรียนรู้',
    '   2. ตัวชี้วัด',
    '   3. สาระสำคัญ',
    '   4. จุดประสงค์การเรียนรู้',
    '   5. สาระการเรียนรู้',
    '   6. สมรรถนะสำคัญของผู้เรียน',
    '   7. กิจกรรมการเรียนรู้',
    '   8. สื่อและแหล่งการเรียนรู้',
    '   9. การวัดผลประเมินผล',
    '   10. กิจกรรมเสนอแนะ/งานที่มอบหมาย',
    '   11. บันทึกหลังกระบวนการจัดการเรียนรู้ (จัดทำเป็นแบบฟอร์มเปล่าพร้อมช่องกรอกผลการจัดการเรียนการสอน ปัญหาและอุปสรรค ข้อเสนอแนะ และช่องลงชื่อครูผู้สอน)',
    '',
    '3. กฎเหล็กหัวข้อ 4 จุดประสงค์การเรียนรู้ (K-P-A):',
    '   - รวมจุดประสงค์ทุกด้านเรียงเป็นเลขข้อต่อเนื่อง 1., 2., 3., ... และใส่วงเล็บด้านกำกับท้ายประโยคแต่ละข้อ ได้แก่ (K), (P), (A) โดยไม่ต้องแยกหัวข้อย่อยด้าน',
    '   - ทุกข้อต้องเขียนเป็นประโยคสมบูรณ์รูปแบบ "ประธาน + กริยา + กรรม (+ เกณฑ์)" โดยขึ้นต้นด้วยคำว่า "นักเรียน..." เสมอ (ห้ามละประธาน)',
    '   - ห้ามใช้คำว่า "และ" เชื่อมหลายพฤติกรรมในข้อเดียวกันโดยเด็ดขาด หากมีหลายพฤติกรรม ทักษะ หรือคุณลักษณะ ให้แยกออกเป็นคนละข้อชัดเจน',
    '   - ตัวอย่างที่ถูกต้อง:',
    '     1. นักเรียนสามารถอธิบายความหมายของสัญลักษณ์สัญญาอนุญาตทางลิขสิทธิ์แต่ละประเภทได้ถูกต้อง (K)',
    '     2. นักเรียนสามารถเขียนวิเคราะห์ข่าวระบุข้อกฎหมายที่เกี่ยวข้องได้ถูกต้อง (P)',
    '     3. นักเรียนมีความรับผิดชอบส่งงานตรงเวลา (A)',
    '     4. นักเรียนมีวินัยในการเรียน (A)',
    '   - ตัวอย่างที่ผิด (ห้ามเขียน): "อธิบายความหมายของสัญลักษณ์ลิขสิทธิ์ได้" (ไม่มีประธาน) หรือ "นักเรียนมีความรับผิดชอบและตรงต่อเวลา" (ใช้คำว่า "และ" เชื่อมสองพฤติกรรม)',
    '',
    '4. กฎเหล็กหัวข้อ 7 กิจกรรมการเรียนรู้:',
    '   - ระบุประธานให้ชัดเจนในทุกขั้นตอน หลีกเลี่ยงประโยคลอยๆ ที่ไม่มีประธาน (เช่น ห้ามเขียน "มีการแบ่งกลุ่มทำกิจกรรม" หรือ "ดำเนินการอภิปราย")',
    '   - ยึด "นักเรียน" เป็นประธานหลักในขั้นตอนการเรียนรู้ (Student-Centered Learning) เช่น "นักเรียนร่วมกันวิเคราะห์กรณีศึกษา...", "นักเรียนลงมือปฏิบัติ...", "นักเรียนนำเสนอผลงานหน้าชั้นเรียน..."',
    '   - ใช้ "ครู" เป็นประธานเฉพาะเมื่อจำเป็น เช่น การนำเข้าสู่บทเรียน การอธิบายเนื้อหาหลัก การตั้งคำถามกระตุ้นความคิด การให้คำแนะนำ หรือการมอบหมายงานและประเมินผล',
    `   - ระบุเวลาที่ใช้ในแต่ละขั้นตอนให้ชัดเจน โดยผลรวมเวลาทุกขั้นตอนต้องตรงกับเวลาเรียนต่อแผน (${durationText})`,
    '',
    '5. กฎเหล็กหัวข้อ 9 การวัดผลประเมินผล:',
    '   - จัดทำเป็นตาราง 4 คอลัมน์ ได้แก่ จุดประสงค์การเรียนรู้ | วิธีการวัด | เครื่องมือวัด | เกณฑ์การวัด',
    '   - ล็อกจำนวนแถวเนื้อหาไว้ 3 แถวพอดีเท่านั้น ได้แก่:',
    '     แถวที่ 1: ด้านความรู้ (K)',
    '     แถวที่ 2: ด้านทักษะและกระบวนการ (P)',
    '     แถวที่ 3: ด้านคุณลักษณะอันพึงประสงค์ (A)',
    '   - หากด้านใดมีจุดประสงค์มากกว่า 1 ข้อ ให้รวมทุกข้อของด้านนั้นไว้ในเซลล์คอลัมน์แรกของแถวเดียวกัน (ขึ้นบรรทัดใหม่ในเซลล์เดียว ห้ามแตกเป็นหลายแถวเกิน 3 แถว)',
    '   - จุดประสงค์ทุกข้อในตารางต้องสอดคล้องตรงกับหัวข้อ 4 และกำหนดวิธีการวัด เครื่องมือวัด และเกณฑ์การวัดให้ชัดเจนและวัดได้จริง',
    '',
    '6. คำสั่งรูปแบบผลลัพธ์ (Direct .docx Output Instruction — ปฏิบัติอย่างเคร่งครัด):',
    `   - ให้สร้างและส่งออกผลลัพธ์เป็นไฟล์ Microsoft Word (.docx) ให้ผู้ใช้ดาวน์โหลดโดยตรงทันที (ผ่านเครื่องมือสร้างเอกสารหรือรันสคริปต์สร้างไฟล์เบื้องหลัง) โดยตั้งชื่อไฟล์ว่า "${targetDocxFilename}"`,
    '   - กำหนดสเปคการจัดหน้าไฟล์ .docx ดังนี้:',
    '     * ขนาดกระดาษ A4 แนวตั้ง กำหนดขอบกระดาษ 1 นิ้วทุกด้าน (บน ล่าง ซ้าย ขวา)',
    '     * ใช้ฟอนต์ TH SarabunPSK ทั้งฉบับ โดยกำหนดขนาดและน้ำหนักดังนี้:',
    '       - หัวเรื่อง "แผนการจัดการเรียนรู้" ขนาด 18pt ตัวหนา จัดกึ่งกลางหน้ากระดาษ',
    '       - หัวข้อหลัก 1–11 ขนาด 16pt ตัวหนา',
    '       - เนื้อหาและข้อความในตาราง ขนาด 16pt ตัวปกติ',
    '     * ตารางหัวแผน 5 แถว × 2 คอลัมน์ แบบไร้เส้นขอบ (จัดคอลัมน์ซ้ายชิดซ้าย คอลัมน์ขวาชิดขวา)',
    '     * ตารางข้อ 9 การวัดผลประเมินผล จำนวน 4 คอลัมน์ ล็อกจำนวนแถวเนื้อหาไว้ 3 แถวพอดี (ด้านความรู้ (K), ด้านทักษะและกระบวนการ (P), ด้านคุณลักษณะอันพึงประสงค์ (A)) พร้อมเส้นขอบตารางสีดำชัดเจน',
    '     * ข้อ 11 บันทึกหลังกระบวนการจัดการเรียนรู้ จัดรูปแบบช่องกรอกผลการจัดการเรียนการสอน ปัญหา/อุปสรรค ข้อเสนอแนะ และจัดตาราง/บล็อกช่องลงชื่อครูผู้สอนชิดขวาให้เรียบร้อย',
    '   - เงื่อนไขกันพัง (Strict Anti-Hallucination & Fallback Rule):',
    '     ห้ามตอบเป็น JSON, ห้ามส่งโค้ด Python เปล่าๆ มาให้ผู้ใช้รันเอง และห้ามสร้างลิงก์ดาวน์โหลดปลอมเด็ดขาด — เฉพาะกรณีที่แพลตฟอร์ม AI ที่ใช้งานอยู่ไม่มีเครื่องมือสร้างไฟล์ .docx เท่านั้น จึงค่อยแจ้งสั้นๆ แล้วแสดงเนื้อหาแผนการจัดการเรียนรู้ครบทั้ง 11 หัวข้อพร้อมตารางแทน',
  ];

  return lines.join('\n');
}

/**
 * สร้าง Standalone Plain-Text Prompt จากแผนใน Batch Inspector (ทำงานได้โดยไม่ต้องเปิด BYOK)
 */
export function buildStandalonePromptFromBatchItem(
  job: CourseStructureBatchJob,
  item: ExtractedPlanItem
): string {
  const indicatorLines = (item.indicators || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && l !== '-');

  const selectedIndicators = indicatorLines.map((line, i) => {
    const colonIdx = line.indexOf(':');
    if (colonIdx !== -1) {
      return {
        id: `copy_ind_${item.planNumber}_${i}`,
        code: line.slice(0, colonIdx).trim(),
        text: line.slice(colonIdx + 1).trim(),
      };
    }
    return {
      id: `copy_ind_${item.planNumber}_${i}`,
      code: line,
      text: '',
    };
  });

  const standardLines = (item.standards || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && l !== '-');

  const selectedStandards = standardLines.map(line => {
    const colonIdx = line.indexOf(':');
    if (colonIdx !== -1) {
      return {
        code: line.slice(0, colonIdx).trim(),
        title: line.slice(colonIdx + 1).trim(),
      };
    }
    return { code: line, title: '' };
  });

  const extraParts: string[] = [];
  if (item.weekLabel && item.weekLabel !== '-') {
    extraParts.push(`กำหนดการสอน: ${item.weekLabel}`);
  }
  if (item.key_concepts && item.key_concepts !== '-') {
    extraParts.push(`หัวข้อ/สาระสำคัญตามโครงสร้างรายวิชา:\n${item.key_concepts}`);
  }
  if (item.media_resources && item.media_resources !== '-') {
    extraParts.push(`สื่อและแหล่งเรียนรู้ที่วางแผนไว้:\n${item.media_resources}`);
  }
  if (item.evaluation_method && item.evaluation_method !== '-') {
    extraParts.push(`การวัดและประเมินผลที่วางแผนไว้:\n${item.evaluation_method}`);
  }

  const input: LessonPlanInput = {
    planName: `แผนการจัดการเรียนรู้ที่ ${item.planNumber} เรื่อง ${item.topic || DOTS}`,
    gradeLevel: job.grade || '',
    subject: job.subjectGroup || '',
    courseCode: job.courseCode?.trim() || '',
    subjectName: job.courseName?.trim() || '',
    unit: item.unit || '',
    unitHours: normalizeUnitHoursValue(item.unitHours),
    topic: item.topic || '',
    durationMinutes: Math.max(1, item.hours || 1) * 60,
    durationText: `${Math.max(1, item.hours || 1)} ชั่วโมง`,
    selectedIndicators,
    selectedStandards,
    objectiveMode: 'kpa',
    kpaK: item.k_objective && item.k_objective !== '-' ? item.k_objective : '',
    kpaP: item.p_objective && item.p_objective !== '-' ? item.p_objective : '',
    kpaA: item.a_objective && item.a_objective !== '-' ? item.a_objective : '',
    customObjective: '',
    teachingMethod: item.teaching_method && item.teaching_method !== '-' ? item.teaching_method : 'Active Learning',
    competencies: [
      'ความสามารถในการสื่อสาร',
      'ความสามารถในการคิด',
      'ความสามารถในการแก้ปัญหา',
      'ความสามารถในการใช้ทักษะชีวิต',
      'ความสามารถในการใช้เทคโนโลยี',
    ],
    classroomAtmosphere: 'เน้นผู้เรียนลงมือปฏิบัติจริง คิดวิเคราะห์ และมีส่วนร่วมอย่างสร้างสรรค์',
    planDirections: ['แผนละเอียด', 'ขั้นตอนชัดเจน', 'ลงมือปฏิบัติ'],
    additionalNotes: extraParts.join('\n\n'),
    isEarlyChildhood: /^(?:อ\.|อนุบาล|ปฐมวัย)/i.test((job.grade || '').trim()),
    earlyChildhoodDomains: [],
    school: job.schoolName && !/^[.…\s]+$/.test(job.schoolName) ? job.schoolName : '',
    semester: job.semester || '',
    academicYear: job.academicYear || '',
    buddhistYear: job.academicYear || '',
    teacherName: job.teacherName && !/^[.…\s]+$/.test(job.teacherName) ? job.teacherName : '',
    teacherPosition: job.teacherPosition || '',
  };

  return buildStandaloneLessonPlanPrompt(input);
}

/**
 * คัดลอกข้อความ Prompt ลงคลิปบอร์ด (Clipboard API + Textarea Fallback)
 */
export async function copyPromptToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback ด้านล่าง
  }

  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function escapePromptHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * เปิด Modal ดูตัวอย่างและปรับแก้ Prompt ก่อนคัดลอก (Zero Emoji — Inline SVG ล้วน)
 */
export function openPromptPreviewModal(
  promptText: string,
  opts?: {
    title?: string;
    subtitle?: string;
    showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  }
): void {
  if (typeof document === 'undefined') return;

  let modal = document.getElementById('eduplan-prompt-preview-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'eduplan-prompt-preview-modal';
    modal.className =
      'fixed inset-0 bg-slate-900/60 backdrop-blur-xs hidden items-center justify-center p-3 sm:p-5';
    modal.style.zIndex = '12000';
    document.body.appendChild(modal);
  }

  const title = opts?.title || 'ตัวอย่าง Prompt สร้างแผนการจัดการเรียนรู้';
  const subtitle =
    opts?.subtitle ||
    'สามารถแก้ไขข้อความเพิ่มเติมได้ก่อนกดคัดลอก แล้วนำไปวางใน AI อื่น (ChatGPT, Claude, Gemini) ได้ทันที';

  modal.innerHTML = `
    <div class="bg-white rounded-[20px] border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
      <div class="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-slate-100">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
            </svg>
          </div>
          <div class="min-w-0">
            <h3 class="text-base sm:text-lg font-extrabold text-slate-900">${escapePromptHtml(title)}</h3>
            <p class="text-xs text-slate-500 mt-0.5">${escapePromptHtml(subtitle)}</p>
          </div>
        </div>
        <button type="button" data-pp-close class="p-2 rounded-[8.5px] text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0" aria-label="ปิดหน้าต่าง">
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div class="p-5 sm:p-6 flex-1 flex flex-col gap-2 overflow-hidden bg-slate-50/70">
        <div class="flex items-center justify-between text-xs text-slate-500">
          <span class="font-semibold text-slate-700">ข้อความ Prompt ฉบับสมบูรณ์</span>
          <span id="pp-char-count" class="font-medium text-slate-500">${promptText.length.toLocaleString('th-TH')} ตัวอักษร</span>
        </div>
        <textarea id="pp-prompt-textarea" class="w-full flex-1 min-h-[320px] sm:min-h-[420px] p-4 rounded-[12px] border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 resize-none font-sans">${escapePromptHtml(promptText)}</textarea>
      </div>

      <div class="px-5 sm:px-6 py-4 border-t border-slate-100 bg-white flex flex-wrap items-center justify-end gap-2.5">
        <button type="button" data-pp-close class="px-4 py-2.5 rounded-[8.5px] border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-bold transition-colors cursor-pointer">
          ปิด
        </button>
        <button type="button" id="pp-btn-copy" class="px-5 py-2.5 rounded-[8.5px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold shadow-xs flex items-center gap-2 transition-colors cursor-pointer">
          <svg class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
          </svg>
          <span>คัดลอก Prompt</span>
        </button>
      </div>
    </div>
  `;

  const closeModal = () => {
    modal?.classList.add('hidden');
    modal?.classList.remove('flex');
    document.removeEventListener('keydown', onEsc);
  };

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeModal();
  };

  const ta = modal.querySelector<HTMLTextAreaElement>('#pp-prompt-textarea');
  const counterEl = modal.querySelector<HTMLElement>('#pp-char-count');
  ta?.addEventListener('input', () => {
    if (counterEl) {
      counterEl.textContent = `${ta.value.length.toLocaleString('th-TH')} ตัวอักษร`;
    }
  });

  modal.querySelectorAll('[data-pp-close]').forEach(btn => {
    btn.addEventListener('click', closeModal);
  });

  modal.onclick = e => {
    if (e.target === modal) closeModal();
  };

  modal.querySelector('#pp-btn-copy')?.addEventListener('click', async () => {
    const textToCopy = ta?.value || promptText;
    const ok = await copyPromptToClipboard(textToCopy);
    opts?.showToast?.(
      ok
        ? 'คัดลอก Prompt สร้างแผนเรียบร้อยแล้ว สามารถนำไปวางใน AI อื่นได้ทันที'
        : 'ไม่สามารถคัดลอกลงคลิปบอร์ดได้ กรุณาเลือกข้อความแล้วกด Ctrl+C',
      ok ? 'success' : 'error'
    );
    if (ok) closeModal();
  });

  document.addEventListener('keydown', onEsc);
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

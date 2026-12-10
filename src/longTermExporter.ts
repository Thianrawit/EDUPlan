/**
 * EduPlan AI — Long-Term Plan Exporter & Clipboard Module
 * ============================================================
 * จัดการสร้างเอกสาร Word (.docx) มาตรฐานราชการ 5 ส่วน
 * และ Rich-Text HTML Clipboard สำหรับโครงการจัดการเรียนรู้ระยะยาว
 * ============================================================
 */

import type { LongTermPlanData } from './types';
import { THAI_FONT, THAI_LANG, cleanThaiText } from './thaiText';
export { THAI_FONT, THAI_LANG, cleanThaiText };

/**
 * สร้าง Blob ไฟล์ Word (.docx) สำหรับโครงการจัดการเรียนรู้ระยะยาว (Lazy-load `docx`)
 */
export async function buildLongTermDocxBlob(data: LongTermPlanData): Promise<Blob> {
  const { buildLongTermDocxBlob: buildBlob } = await import('./docx/longTermDocx');
  return await buildBlob(data);
}

/**
 * ส่งออกเอกสารโครงการจัดการเรียนรู้ระยะยาวเป็นไฟล์ Word (.docx)
 */
export async function exportLongTermToDocx(data: LongTermPlanData, customFilename?: string): Promise<void> {
  const [blob, { saveAs }] = await Promise.all([
    buildLongTermDocxBlob(data),
    import('file-saver'),
  ]);
  const safeCode = (data.courseCode || 'วิชา').replace(/[/\\?%*:|"<>]/g, '_');
  const safeName = (data.courseName || 'โครงการจัดการเรียนรู้').replace(/[/\\?%*:|"<>]/g, '_');
  const defaultFileName = `${safeCode}_${safeName}_โครงการจัดการเรียนรู้`;
  const rawName = customFilename && customFilename.trim() ? customFilename.trim() : defaultFileName;
  const cleanName = rawName.replace(/[/\\?%*:|"<>]/g, '_').replace(/\.docx$/i, '').substring(0, 120) || 'โครงการจัดการเรียนรู้';
  saveAs(blob, `${cleanName}.docx`);
}

/**
 * ============================================================
 * คัดลอกเอกสารทั้งฉบับเป็น Rich-Text HTML สำหรับวางลง Microsoft Word
 * ============================================================
 */
export async function copyLongTermRichText(
  data: LongTermPlanData,
  fallbackPreviewEl?: HTMLElement | null
): Promise<boolean> {
  const html = generateLongTermRichTextHtml(data);
  const plain = generateLongTermPlainText(data);

  // กลยุทธ์ที่ 1: Modern Async Clipboard API (เขียนทั้ง text/html และ text/plain)
  if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      const htmlBlob = new Blob([html], { type: 'text/html' });
      const textBlob = new Blob([plain], { type: 'text/plain' });
      const item = new ClipboardItem({
        'text/html': htmlBlob,
        'text/plain': textBlob,
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch (err) {
      console.warn('[Clipboard] navigator.clipboard.write failed, trying live DOM selection:', err);
    }
  }

  // กลยุทธ์ที่ 2: Live DOM Selection Copy (คัดลอกโดยตรงจากหน้าพรีวิว A4 ที่แสดงผลอยู่)
  try {
    const previewEl = fallbackPreviewEl || document.getElementById('lt-preview-content');
    if (previewEl) {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(previewEl);
      selection?.removeAllRanges();
      selection?.addRange(range);
      const successful = document.execCommand('copy');
      selection?.removeAllRanges();
      if (successful) return true;
    }
  } catch (err) {
    console.warn('[Clipboard] DOM selection copy failed, trying writeText:', err);
  }

  // กลยุทธ์ที่ 3: Plain text writeText
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(plain);
      return true;
    }
  } catch {
    // ignore
  }

  return false;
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

/**
 * แปลงข้อมูลโครงการจัดการเรียนรู้เป็น Rich-Text HTML สำหรับ Microsoft Word
 */
export function generateLongTermRichTextHtml(data: LongTermPlanData): string {
  const fontStyle = 'font-family: "TH SarabunPSK", "TH Sarabun New", Sarabun, sans-serif; font-size: 16pt; color: #000000; line-height: 1.35;';
  const tableStyle = 'border-collapse: collapse; width: 100%; border: 1px solid #000000; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; margin-top: 8px; margin-bottom: 16px;';
  const thStyle = 'border: 1px solid #000000; padding: 4px 6px; text-align: center; font-weight: bold; background-color: #f2f2f2; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const tdStyle = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const tdCenter = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; text-align: center; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const headerTdLeft = 'padding: 2px 4px; text-align: left; border: none; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const headerTdRight = 'padding: 2px 4px; text-align: right; border: none; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';

  const indicatorsListHtml = (data.indicatorsList || []).map(ind => `<p style="${fontStyle} margin: 2px 0 2px 28px;">${escapeHtml(ind)}</p>`).join('');

  const unitRowsHtml = (data.unitRows || []).map(u => `
    <tr>
      <td style="${tdCenter}">${escapeHtml(String(u.unitNumber))}</td>
      <td style="${tdStyle}">${escapeHtml(u.unitTitle)}</td>
      <td style="${tdStyle}">${escapeHtml(u.coreConcept)}</td>
      <td style="${tdStyle}">${escapeHtml(u.indicators)}</td>
      <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(u.hours))}</td>
      <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(u.score))}</td>
    </tr>
  `).join('');

  const weeklyRowsHtml = (data.weeklyRows || []).map(w => {
    let groupHeader = '';
    if (w.planGroupTitle && w.planGroupTitle.trim()) {
      groupHeader = `
        <tr>
          <td colspan="8" style="${tdStyle} font-weight: bold; background-color: #f2f2f2;">${escapeHtml(w.planGroupTitle)}</td>
        </tr>
      `;
    }
    return `
      ${groupHeader}
      <tr>
        <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(w.weekNumber))}</td>
        <td style="${tdStyle}">${escapeHtml(w.indicators || '-')}</td>
        <td style="${tdStyle}">${escapeHtml(w.unitAndTopic)}</td>
        <td style="${tdStyle}">${escapeHtml(w.objectives)}</td>
        <td style="${tdStyle}">${escapeHtml(w.coreContent)}</td>
        <td style="${tdStyle}">${escapeHtml(w.teachingMethod)}</td>
        <td style="${tdStyle}">${escapeHtml(w.mediaResources)}</td>
        <td style="${tdStyle}">${escapeHtml(w.assessment)}</td>
      </tr>
    `;
  }).join('');

  const formativeRowsHtml = (data.formativeScoringRows || []).map(r => `
    <tr>
      <td style="${tdCenter}">${escapeHtml(String(r.order))}</td>
      <td style="${tdStyle}">${escapeHtml(r.methodDescription)}</td>
      <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(r.score))}</td>
    </tr>
  `).join('');

  const summativeRowsHtml = (data.summativeScoringRows || []).map(r => `
    <tr>
      <td style="${tdCenter}">${escapeHtml(String(r.order))}</td>
      <td style="${tdStyle}">${escapeHtml(r.methodDescription)}</td>
      <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(r.score))}</td>
    </tr>
  `).join('');

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body, p, div, td, th { font-family: "TH SarabunPSK", "TH Sarabun New", Sarabun, sans-serif; font-size: 16pt; line-height: 1.35; color: #000000; }
  h1 { font-size: 18pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; color: #000000; }
  h2 { font-size: 16pt; font-weight: bold; margin: 10pt 0 4pt 0; color: #000000; }
  table { border-collapse: collapse; width: 100%; font-size: 16pt; margin: 8pt 0; }
  th, td { border: 1px solid #000000; padding: 4pt 6pt; }
</style>
</head>
<body>
<!--StartFragment-->

  <!-- ส่วนที่ 1: คำอธิบายรายวิชา -->
  <h1 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 18pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; color: #000000;">คำอธิบายรายวิชา</h1>
  <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px; border: none;">
    <tr>
      <td style="${headerTdLeft}">กลุ่มสาระการเรียนรู้${escapeHtml(data.subjectGroupName)} รายวิชา${escapeHtml(data.courseName)}</td>
      <td style="${headerTdRight}">รหัสวิชา ${escapeHtml(data.courseCode)}</td>
    </tr>
    <tr>
      <td style="${headerTdLeft}">ชั้น${escapeHtml(data.gradeName)}</td>
      <td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalHours))} ชั่วโมง</td>
    </tr>
    <tr>
      <td style="${headerTdLeft}">ภาคเรียนที่ ${escapeHtml(data.semester)} ปีการศึกษา ${escapeHtml(data.academicYear)}</td>
      <td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalCredits))} หน่วยกิต</td>
    </tr>
  </table>

  <p style="${fontStyle} text-indent: 1.25cm; margin-top: 8px; text-align: justify;">${escapeHtml(data.courseDescriptionPara1)}</p>
  <p style="${fontStyle} text-indent: 1.25cm; text-align: justify;">${escapeHtml(data.courseDescriptionPara2)}</p>

  <h2 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 16pt; font-weight: bold; margin-top: 12px; margin-bottom: 4px; color: #000000;">ตัวชี้วัด</h2>
  ${indicatorsListHtml}
  <p style="${fontStyle} font-weight: bold; margin-top: 6px;">รวม ${escapeHtml(String(data.totalIndicatorsCount || data.indicatorsList?.length || 0))} ตัวชี้วัด</p>

  <h2 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 16pt; font-weight: bold; margin-top: 12px; margin-bottom: 4px; color: #000000;">จุดประสงค์ด้านการเรียนรู้</h2>
  <p style="${fontStyle} font-weight: bold;">ด้านความรู้ (K)</p>
  ${(data.kObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left: 28px;">${escapeHtml(l)}</p>`).join('')}

  <p style="${fontStyle} font-weight: bold; margin-top: 4px;">ทักษะกระบวนการ (P)</p>
  ${(data.pObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left: 28px;">${escapeHtml(l)}</p>`).join('')}

  <p style="${fontStyle} font-weight: bold; margin-top: 4px;">ด้านคุณลักษณะ (A)</p>
  ${(data.aObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left: 28px;">${escapeHtml(l)}</p>`).join('')}

  <br clear="all" style="page-break-before: always; mso-break-type: section-break;" />

  <!-- ส่วนที่ 2: โครงการจัดการเรียนรู้ระยะยาว -->
  <h1 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 18pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; color: #000000;">โครงการจัดการเรียนรู้ระยะยาว</h1>
  <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px; border: none;">
    <tr>
      <td style="${headerTdLeft}">กลุ่มสาระการเรียนรู้${escapeHtml(data.subjectGroupName)} รายวิชา${escapeHtml(data.courseName)}</td>
      <td style="${headerTdRight}">รหัสวิชา ${escapeHtml(data.courseCode)}</td>
    </tr>
    <tr>
      <td style="${headerTdLeft}">ชั้น${escapeHtml(data.gradeName)} ภาคเรียนที่ ${escapeHtml(data.semester)} ปีการศึกษา ${escapeHtml(data.academicYear)}</td>
      <td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalHours))} ชั่วโมง</td>
    </tr>
    <tr>
      <td style="${headerTdLeft}">ผู้สอน ${escapeHtml(data.teacherName)}</td>
      <td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalCredits))} หน่วยกิต</td>
    </tr>
  </table>

  <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
    <thead>
      <tr>
        <th style="${thStyle}; width: 8%;">หน่วยที่</th>
        <th style="${thStyle}; width: 24%;">ชื่อหน่วยการเรียนรู้</th>
        <th style="${thStyle}; width: 31%;">สาระสำคัญ / สาระการเรียนรู้</th>
        <th style="${thStyle}; width: 21%;">มาตรฐาน / ตัวชี้วัด</th>
        <th style="${thStyle}; width: 8%;">เวลา (ชม.)</th>
        <th style="${thStyle}; width: 8%;">คะแนน</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td colspan="6" style="${tdCenter} font-weight: bold; background-color: #f2f2f2;">ปฐมนิเทศ</td>
      </tr>
      ${unitRowsHtml}
      <tr>
        <td colspan="5" style="${tdStyle}">การเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ</td>
        <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(data.affectiveScore ?? 10))}</td>
      </tr>
      <tr>
        <td colspan="4" style="${tdStyle}">สอบปลายภาค</td>
        <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(data.finalExamHours ?? 2))}</td>
        <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(data.finalExamScore ?? 20))}</td>
      </tr>
      <tr style="background-color: #f2f2f2;">
        <td colspan="4" style="${tdCenter} font-weight: bold;">รวม</td>
        <td style="${tdCenter} font-weight: bold;">${escapeHtml(String(data.totalHours))}</td>
        <td style="${tdCenter} font-weight: bold;">100</td>
      </tr>
    </tbody>
  </table>

  <br clear="all" style="page-break-before: always; mso-break-type: section-break;" />

  <!-- ส่วนที่ 3: ตารางแผนการจัดการเรียนรู้รายสัปดาห์ -->
  <h1 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 18pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; color: #000000;">ตารางแผนการจัดการเรียนรู้รายสัปดาห์</h1>
  <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
    <thead>
      <tr>
        <th style="${thStyle}; width: 7%;">สัปดาห์ที่</th>
        <th style="${thStyle}; width: 12%;">ตัวชี้วัด</th>
        <th style="${thStyle}; width: 15%;">หน่วยการเรียนรู้/เรื่อง</th>
        <th style="${thStyle}; width: 14%;">จุดประสงค์การเรียนรู้</th>
        <th style="${thStyle}; width: 16%;">หัวข้อ/สาระสำคัญ</th>
        <th style="${thStyle}; width: 13%;">วิธีจัดการเรียนรู้</th>
        <th style="${thStyle}; width: 11%;">สื่อ/แหล่งเรียนรู้</th>
        <th style="${thStyle}; width: 12%;">การวัดและประเมินผล</th>
      </tr>
    </thead>
    <tbody>
      ${weeklyRowsHtml}
    </tbody>
  </table>

  <br clear="all" style="page-break-before: always; mso-break-type: section-break;" />

  <!-- ส่วนที่ 4: วิธีจัดเก็บคะแนน -->
  <h1 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 18pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; color: #000000;">ตารางวิธีจัดเก็บคะแนน</h1>
  <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
    <thead>
      <tr>
        <th style="${thStyle}; width: 12%;">ลำดับที่</th>
        <th style="${thStyle}; width: 72%;">วิธีจัดเก็บคะแนน</th>
        <th style="${thStyle}; width: 16%;">คะแนน</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td colspan="3" style="${tdStyle} font-weight: bold; background-color: #f2f2f2;">คะแนนระหว่างเรียน (${escapeHtml(String(data.formativeScoreTotal || 80))} คะแนน)</td>
      </tr>
      ${formativeRowsHtml}
      <tr>
        <td colspan="3" style="${tdStyle} font-weight: bold; background-color: #f2f2f2;">คะแนนสอบปลายภาค (${escapeHtml(String(data.summativeScoreTotal || 20))} คะแนน)</td>
      </tr>
      ${summativeRowsHtml}
      <tr style="background-color: #f2f2f2;">
        <td colspan="2" style="${tdCenter} font-weight: bold;">รวม</td>
        <td style="${tdCenter} font-weight: bold;">100</td>
      </tr>
    </tbody>
  </table>

  <h2 style="font-family: 'TH SarabunPSK', sans-serif; font-size: 16pt; font-weight: bold; margin-top: 14pt; margin-bottom: 6pt; color: #000000;">เกณฑ์การตัดสินผลการเรียน</h2>
  <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
    <thead>
      <tr>
        <th style="${thStyle}; width: 35%;">เกรด</th>
        <th style="${thStyle}; width: 65%;">ช่วงคะแนน</th>
      </tr>
    </thead>
    <tbody>
      <tr><td style="${tdCenter} font-weight: bold;">4</td><td style="${tdCenter}">80 ขึ้นไป</td></tr>
      <tr><td style="${tdCenter}">3.5</td><td style="${tdCenter}">75 - 79</td></tr>
      <tr><td style="${tdCenter}">3</td><td style="${tdCenter}">70 - 74</td></tr>
      <tr><td style="${tdCenter}">2.5</td><td style="${tdCenter}">65 - 69</td></tr>
      <tr><td style="${tdCenter}">2</td><td style="${tdCenter}">60 - 64</td></tr>
      <tr><td style="${tdCenter}">1.5</td><td style="${tdCenter}">55 - 59</td></tr>
      <tr><td style="${tdCenter}">1</td><td style="${tdCenter}">50 - 54</td></tr>
      <tr><td style="${tdCenter} font-weight: bold;">0</td><td style="${tdCenter}">ต่ำกว่า 50</td></tr>
      <tr><td style="${tdCenter}">ร</td><td style="${tdCenter}">ส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน</td></tr>
      <tr><td style="${tdCenter}">มส</td><td style="${tdCenter}">มีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด</td></tr>
    </tbody>
  </table>

<!--EndFragment-->
</body>
</html>
  `.trim();
}

export function generateLongTermPlainText(data: LongTermPlanData): string {
  const lines: string[] = [];

  // ส่วนที่ 1: คำอธิบายรายวิชา
  lines.push('คำอธิบายรายวิชา');
  lines.push(`กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName} รหัสวิชา ${data.courseCode}`);
  lines.push(`ชั้น${data.gradeName} จำนวน ${data.totalHours} ชั่วโมง`);
  lines.push(`ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear} จำนวน ${data.totalCredits} หน่วยกิต`);
  lines.push('');
  lines.push(`\t${data.courseDescriptionPara1}`);
  lines.push('');
  lines.push(`\t${data.courseDescriptionPara2}`);
  lines.push('');
  lines.push('ตัวชี้วัด');
  (data.indicatorsList || []).forEach(ind => {
    lines.push(`\t${ind}`);
  });
  lines.push(`รวม ${data.totalIndicatorsCount || data.indicatorsList?.length || 0} ตัวชี้วัด`);
  lines.push('');
  lines.push('จุดประสงค์ด้านการเรียนรู้');
  lines.push('ด้านความรู้ (K)');
  lines.push(data.kObjective);
  lines.push('');
  lines.push('ทักษะกระบวนการ (P)');
  lines.push(data.pObjective);
  lines.push('');
  lines.push('ด้านคุณลักษณะ (A)');
  lines.push(data.aObjective);
  lines.push('');
  lines.push('------------------------------------------------------------');
  lines.push('');

  // ส่วนที่ 2: โครงสร้างโครงการจัดการเรียนรู้ระยะยาว
  lines.push('โครงการจัดการเรียนรู้ระยะยาว');
  lines.push(`กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName} รหัสวิชา ${data.courseCode}`);
  lines.push(`ชั้น${data.gradeName} ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear} จำนวน ${data.totalHours} ชั่วโมง`);
  lines.push(`ผู้สอน ${data.teacherName} จำนวน ${data.totalCredits} หน่วยกิต`);
  lines.push('');
  lines.push('หน่วยที่\tชื่อหน่วยการเรียนรู้\tสาระสำคัญ / สาระการเรียนรู้\tมาตรฐาน / ตัวชี้วัด\tเวลา (ชม.)\tคะแนน');
  lines.push('-\tปฐมนิเทศ\t-\t-\t-\t-');
  (data.unitRows || []).forEach(u => {
    lines.push(`${u.unitNumber}\t${u.unitTitle}\t${u.coreConcept}\t${u.indicators}\t${u.hours}\t${u.score}`);
  });
  lines.push(`-\tการเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ\t-\t-\t-\t${data.affectiveScore ?? 10}`);
  lines.push(`-\tสอบปลายภาค\t-\t-\t${data.finalExamHours ?? 2}\t${data.finalExamScore ?? 20}`);
  lines.push(`-\tรวม\t-\t-\t${data.totalHours}\t100`);
  lines.push('');
  lines.push('------------------------------------------------------------');
  lines.push('');

  // ส่วนที่ 3: ตารางแผนการจัดการเรียนรู้รายสัปดาห์
  lines.push('ตารางแผนการจัดการเรียนรู้รายสัปดาห์');
  lines.push('สัปดาห์ที่\tตัวชี้วัด\tหน่วยการเรียนรู้/เรื่อง\tจุดประสงค์การเรียนรู้\tหัวข้อ/สาระสำคัญ\tวิธีจัดการเรียนรู้\tสื่อ/แหล่งเรียนรู้\tการวัดและประเมินผล');
  (data.weeklyRows || []).forEach(w => {
    if (w.planGroupTitle) {
      lines.push(`[${w.planGroupTitle}]`);
    }
    lines.push(`${w.weekNumber}\t${w.indicators || '-'}\t${w.unitAndTopic}\t${w.objectives}\t${w.coreContent}\t${w.teachingMethod}\t${w.mediaResources}\t${w.assessment}`);
  });
  lines.push('');
  lines.push('------------------------------------------------------------');
  lines.push('');

  // ส่วนที่ 4: ตารางวิธีจัดเก็บคะแนน
  lines.push('ตารางวิธีจัดเก็บคะแนน');
  lines.push(`คะแนนระหว่างเรียน (${data.formativeScoreTotal || 80} คะแนน)`);
  lines.push('ลำดับที่\tวิธีจัดเก็บคะแนน\tคะแนน');
  (data.formativeScoringRows || []).forEach(r => {
    lines.push(`${r.order}\t${r.methodDescription}\t${r.score}`);
  });
  lines.push(`คะแนนสอบปลายภาค (${data.summativeScoreTotal || 20} คะแนน)`);
  (data.summativeScoringRows || []).forEach(r => {
    lines.push(`${r.order}\t${r.methodDescription}\t${r.score}`);
  });
  lines.push('รวม\t\t100');
  lines.push('');

  // ส่วนที่ 5: เกณฑ์การตัดสินผลการเรียน
  lines.push('เกณฑ์การตัดสินผลการเรียน');
  lines.push('เกรด\tช่วงคะแนน');
  lines.push('4\t80 ขึ้นไป');
  lines.push('3.5\t75 - 79');
  lines.push('3\t70 - 74');
  lines.push('2.5\t65 - 69');
  lines.push('2\t60 - 64');
  lines.push('1.5\t55 - 59');
  lines.push('1\t50 - 54');
  lines.push('0\tต่ำกว่า 50');
  lines.push('ร\tส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน');
  lines.push('มส\tมีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด');

  return lines.join('\n');
}

/**
 * สร้าง Rich-Text HTML และ Plain Text แยกรายส่วน (ส่วนที่ 1–5) สำหรับคัดลอกลง Word ทีละส่วน
 */
export function getLongTermSectionCopyContent(
  partNum: 1 | 2 | 3 | 4 | 5,
  data: LongTermPlanData
): { html: string; plainText: string } {
  const fontStyle = 'font-family: "TH SarabunPSK", "TH Sarabun New", Sarabun, sans-serif; font-size: 16pt; color: #000000; line-height: 1.35;';
  const tableStyle = 'border-collapse: collapse; width: 100%; border: 1px solid #000000; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; margin-top: 8px; margin-bottom: 16px;';
  const thStyle = 'border: 1px solid #000000; padding: 4px 6px; text-align: center; font-weight: bold; background-color: #f2f2f2; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const tdStyle = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const tdCenter = 'border: 1px solid #000000; padding: 4px 6px; vertical-align: top; text-align: center; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const headerTdLeft = 'padding: 2px 4px; text-align: left; border: none; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';
  const headerTdRight = 'padding: 2px 4px; text-align: right; border: none; font-family: "TH SarabunPSK", sans-serif; font-size: 16pt; color: #000000;';

  const wrapHtml = (body: string) =>
    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body,p,div,td,th{font-family:"TH SarabunPSK","TH Sarabun New",Sarabun,sans-serif;font-size:16pt;line-height:1.35;color:#000;}table{border-collapse:collapse;width:100%;font-size:16pt;}</style></head><body><!--StartFragment-->${body}<!--EndFragment--></body></html>`;

  if (partNum === 1) {
    const indicatorsListHtml = (data.indicatorsList || []).map(ind => `<p style="${fontStyle} margin: 2px 0 2px 28px;">${escapeHtml(ind)}</p>`).join('');
    const html = wrapHtml(`
      <h1 style="font-family:'TH SarabunPSK',sans-serif;font-size:18pt;font-weight:bold;text-align:center;margin:12pt 0 6pt 0;color:#000;">คำอธิบายรายวิชา</h1>
      <table style="width:100%;border-collapse:collapse;margin-bottom:8px;border:none;">
        <tr><td style="${headerTdLeft}">กลุ่มสาระการเรียนรู้${escapeHtml(data.subjectGroupName)} รายวิชา${escapeHtml(data.courseName)}</td><td style="${headerTdRight}">รหัสวิชา ${escapeHtml(data.courseCode)}</td></tr>
        <tr><td style="${headerTdLeft}">ชั้น${escapeHtml(data.gradeName)}</td><td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalHours))} ชั่วโมง</td></tr>
        <tr><td style="${headerTdLeft}">ภาคเรียนที่ ${escapeHtml(data.semester)} ปีการศึกษา ${escapeHtml(data.academicYear)}</td><td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalCredits))} หน่วยกิต</td></tr>
      </table>
      <p style="${fontStyle} text-indent:1.25cm;margin-top:8px;text-align:justify;">${escapeHtml(data.courseDescriptionPara1)}</p>
      <p style="${fontStyle} text-indent:1.25cm;text-align:justify;">${escapeHtml(data.courseDescriptionPara2)}</p>
      <h2 style="font-family:'TH SarabunPSK',sans-serif;font-size:16pt;font-weight:bold;margin-top:12px;margin-bottom:4px;color:#000;">ตัวชี้วัด</h2>
      ${indicatorsListHtml}
      <p style="${fontStyle} font-weight:bold;margin-top:6px;">รวม ${escapeHtml(String(data.totalIndicatorsCount || data.indicatorsList?.length || 0))} ตัวชี้วัด</p>
      <h2 style="font-family:'TH SarabunPSK',sans-serif;font-size:16pt;font-weight:bold;margin-top:12px;margin-bottom:4px;color:#000;">จุดประสงค์ด้านการเรียนรู้</h2>
      <p style="${fontStyle} font-weight:bold;">ด้านความรู้ (K)</p>
      ${(data.kObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left:28px;">${escapeHtml(l)}</p>`).join('')}
      <p style="${fontStyle} font-weight:bold;margin-top:4px;">ทักษะกระบวนการ (P)</p>
      ${(data.pObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left:28px;">${escapeHtml(l)}</p>`).join('')}
      <p style="${fontStyle} font-weight:bold;margin-top:4px;">ด้านคุณลักษณะ (A)</p>
      ${(data.aObjective || '').split('\n').filter(Boolean).map(l => `<p style="${fontStyle} margin-left:28px;">${escapeHtml(l)}</p>`).join('')}
    `);
    const lines = [
      'คำอธิบายรายวิชา',
      `กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName} รหัสวิชา ${data.courseCode}`,
      `ชั้น${data.gradeName} จำนวน ${data.totalHours} ชั่วโมง`,
      `ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear} จำนวน ${data.totalCredits} หน่วยกิต`,
      '',
      `\t${data.courseDescriptionPara1}`,
      '',
      `\t${data.courseDescriptionPara2}`,
      '',
      'ตัวชี้วัด',
      ...(data.indicatorsList || []).map(ind => `\t${ind}`),
      `รวม ${data.totalIndicatorsCount || data.indicatorsList?.length || 0} ตัวชี้วัด`,
      '',
      'จุดประสงค์ด้านการเรียนรู้',
      'ด้านความรู้ (K)',
      data.kObjective,
      '',
      'ทักษะกระบวนการ (P)',
      data.pObjective,
      '',
      'ด้านคุณลักษณะ (A)',
      data.aObjective,
    ];
    return { html, plainText: lines.join('\n') };
  }

  if (partNum === 2) {
    const unitRowsHtml = (data.unitRows || []).map(u => `
      <tr>
        <td style="${tdCenter}">${escapeHtml(String(u.unitNumber))}</td>
        <td style="${tdStyle}">${escapeHtml(u.unitTitle)}</td>
        <td style="${tdStyle}">${escapeHtml(u.coreConcept)}</td>
        <td style="${tdStyle}">${escapeHtml(u.indicators)}</td>
        <td style="${tdCenter} font-weight:bold;">${escapeHtml(String(u.hours))}</td>
        <td style="${tdCenter} font-weight:bold;">${escapeHtml(String(u.score))}</td>
      </tr>`).join('');
    const html = wrapHtml(`
      <h1 style="font-family:'TH SarabunPSK',sans-serif;font-size:18pt;font-weight:bold;text-align:center;margin:12pt 0 6pt 0;color:#000;">โครงการจัดการเรียนรู้ระยะยาว</h1>
      <table style="width:100%;border-collapse:collapse;margin-bottom:8px;border:none;">
        <tr><td style="${headerTdLeft}">กลุ่มสาระการเรียนรู้${escapeHtml(data.subjectGroupName)} รายวิชา${escapeHtml(data.courseName)}</td><td style="${headerTdRight}">รหัสวิชา ${escapeHtml(data.courseCode)}</td></tr>
        <tr><td style="${headerTdLeft}">ชั้น${escapeHtml(data.gradeName)} ภาคเรียนที่ ${escapeHtml(data.semester)} ปีการศึกษา ${escapeHtml(data.academicYear)}</td><td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalHours))} ชั่วโมง</td></tr>
        <tr><td style="${headerTdLeft}">ผู้สอน ${escapeHtml(data.teacherName)}</td><td style="${headerTdRight}">จำนวน ${escapeHtml(String(data.totalCredits))} หน่วยกิต</td></tr>
      </table>
      <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
        <thead>
          <tr>
            <th style="${thStyle};width:8%;">หน่วยที่</th>
            <th style="${thStyle};width:24%;">ชื่อหน่วยการเรียนรู้</th>
            <th style="${thStyle};width:31%;">สาระสำคัญ / สาระการเรียนรู้</th>
            <th style="${thStyle};width:21%;">มาตรฐาน / ตัวชี้วัด</th>
            <th style="${thStyle};width:8%;">เวลา (ชม.)</th>
            <th style="${thStyle};width:8%;">คะแนน</th>
          </tr>
        </thead>
        <tbody>
          <tr><td colspan="6" style="${tdCenter} font-weight:bold;background-color:#f2f2f2;">ปฐมนิเทศ</td></tr>
          ${unitRowsHtml}
          <tr><td colspan="5" style="${tdStyle}">การเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(data.affectiveScore ?? 10))}</td></tr>
          <tr><td colspan="4" style="${tdStyle}">สอบปลายภาค</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(data.finalExamHours ?? 2))}</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(data.finalExamScore ?? 20))}</td></tr>
          <tr style="background-color:#f2f2f2;"><td colspan="4" style="${tdCenter} font-weight:bold;">รวม</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(data.totalHours))}</td><td style="${tdCenter} font-weight:bold;">100</td></tr>
        </tbody>
      </table>
    `);
    const lines = [
      'โครงการจัดการเรียนรู้ระยะยาว',
      `กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName} รหัสวิชา ${data.courseCode}`,
      `ชั้น${data.gradeName} ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear} จำนวน ${data.totalHours} ชั่วโมง`,
      `ผู้สอน ${data.teacherName} จำนวน ${data.totalCredits} หน่วยกิต`,
      '',
      'หน่วยที่\tชื่อหน่วยการเรียนรู้\tสาระสำคัญ / สาระการเรียนรู้\tมาตรฐาน / ตัวชี้วัด\tเวลา (ชม.)\tคะแนน',
      '-\tปฐมนิเทศ\t-\t-\t-\t-',
      ...(data.unitRows || []).map(u => `${u.unitNumber}\t${u.unitTitle}\t${u.coreConcept}\t${u.indicators}\t${u.hours}\t${u.score}`),
      `-\tการเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ\t-\t-\t-\t${data.affectiveScore ?? 10}`,
      `-\tสอบปลายภาค\t-\t-\t${data.finalExamHours ?? 2}\t${data.finalExamScore ?? 20}`,
      `-\tรวม\t-\t-\t${data.totalHours}\t100`,
    ];
    return { html, plainText: lines.join('\n') };
  }

  if (partNum === 3) {
    const weeklyRowsHtml = (data.weeklyRows || []).map(w => {
      const groupHeader = w.planGroupTitle && w.planGroupTitle.trim()
        ? `<tr><td colspan="8" style="${tdStyle} font-weight:bold;background-color:#f2f2f2;">${escapeHtml(w.planGroupTitle)}</td></tr>`
        : '';
      return `${groupHeader}<tr>
        <td style="${tdCenter} font-weight:bold;">${escapeHtml(String(w.weekNumber))}</td>
        <td style="${tdStyle}">${escapeHtml(w.indicators || '-')}</td>
        <td style="${tdStyle}">${escapeHtml(w.unitAndTopic)}</td>
        <td style="${tdStyle}">${escapeHtml(w.objectives)}</td>
        <td style="${tdStyle}">${escapeHtml(w.coreContent)}</td>
        <td style="${tdStyle}">${escapeHtml(w.teachingMethod)}</td>
        <td style="${tdStyle}">${escapeHtml(w.mediaResources)}</td>
        <td style="${tdStyle}">${escapeHtml(w.assessment)}</td>
      </tr>`;
    }).join('');
    const html = wrapHtml(`
      <h1 style="font-family:'TH SarabunPSK',sans-serif;font-size:18pt;font-weight:bold;text-align:center;margin:12pt 0 6pt 0;color:#000;">ตารางแผนการจัดการเรียนรู้รายสัปดาห์</h1>
      <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
        <thead>
          <tr>
            <th style="${thStyle};width:7%;">สัปดาห์ที่</th>
            <th style="${thStyle};width:12%;">ตัวชี้วัด</th>
            <th style="${thStyle};width:15%;">หน่วยการเรียนรู้/เรื่อง</th>
            <th style="${thStyle};width:14%;">จุดประสงค์การเรียนรู้</th>
            <th style="${thStyle};width:16%;">หัวข้อ/สาระสำคัญ</th>
            <th style="${thStyle};width:13%;">วิธีจัดการเรียนรู้</th>
            <th style="${thStyle};width:11%;">สื่อ/แหล่งเรียนรู้</th>
            <th style="${thStyle};width:12%;">การวัดและประเมินผล</th>
          </tr>
        </thead>
        <tbody>${weeklyRowsHtml}</tbody>
      </table>
    `);
    const lines = [
      'ตารางแผนการจัดการเรียนรู้รายสัปดาห์',
      'สัปดาห์ที่\tตัวชี้วัด\tหน่วยการเรียนรู้/เรื่อง\tจุดประสงค์การเรียนรู้\tหัวข้อ/สาระสำคัญ\tวิธีจัดการเรียนรู้\tสื่อ/แหล่งเรียนรู้\tการวัดและประเมินผล',
    ];
    (data.weeklyRows || []).forEach(w => {
      if (w.planGroupTitle) lines.push(`[${w.planGroupTitle}]`);
      lines.push(`${w.weekNumber}\t${w.indicators || '-'}\t${w.unitAndTopic}\t${w.objectives}\t${w.coreContent}\t${w.teachingMethod}\t${w.mediaResources}\t${w.assessment}`);
    });
    return { html, plainText: lines.join('\n') };
  }

  if (partNum === 4) {
    const formativeRowsHtml = (data.formativeScoringRows || []).map(r => `
      <tr><td style="${tdCenter}">${escapeHtml(String(r.order))}</td><td style="${tdStyle}">${escapeHtml(r.methodDescription)}</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(r.score))}</td></tr>`).join('');
    const summativeRowsHtml = (data.summativeScoringRows || []).map(r => `
      <tr><td style="${tdCenter}">${escapeHtml(String(r.order))}</td><td style="${tdStyle}">${escapeHtml(r.methodDescription)}</td><td style="${tdCenter} font-weight:bold;">${escapeHtml(String(r.score))}</td></tr>`).join('');
    const html = wrapHtml(`
      <h1 style="font-family:'TH SarabunPSK',sans-serif;font-size:18pt;font-weight:bold;text-align:center;margin:12pt 0 6pt 0;color:#000;">ตารางวิธีจัดเก็บคะแนน</h1>
      <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
        <thead>
          <tr><th style="${thStyle};width:12%;">ลำดับที่</th><th style="${thStyle};width:72%;">วิธีจัดเก็บคะแนน</th><th style="${thStyle};width:16%;">คะแนน</th></tr>
        </thead>
        <tbody>
          <tr><td colspan="3" style="${tdStyle} font-weight:bold;background-color:#f2f2f2;">คะแนนระหว่างเรียน (${escapeHtml(String(data.formativeScoreTotal || 80))} คะแนน)</td></tr>
          ${formativeRowsHtml}
          <tr><td colspan="3" style="${tdStyle} font-weight:bold;background-color:#f2f2f2;">คะแนนสอบปลายภาค (${escapeHtml(String(data.summativeScoreTotal || 20))} คะแนน)</td></tr>
          ${summativeRowsHtml}
          <tr style="background-color:#f2f2f2;"><td colspan="2" style="${tdCenter} font-weight:bold;">รวม</td><td style="${tdCenter} font-weight:bold;">100</td></tr>
        </tbody>
      </table>
    `);
    const lines = [
      'ตารางวิธีจัดเก็บคะแนน',
      `คะแนนระหว่างเรียน (${data.formativeScoreTotal || 80} คะแนน)`,
      'ลำดับที่\tวิธีจัดเก็บคะแนน\tคะแนน',
      ...(data.formativeScoringRows || []).map(r => `${r.order}\t${r.methodDescription}\t${r.score}`),
      `คะแนนสอบปลายภาค (${data.summativeScoreTotal || 20} คะแนน)`,
      ...(data.summativeScoringRows || []).map(r => `${r.order}\t${r.methodDescription}\t${r.score}`),
      'รวม\t\t100',
    ];
    return { html, plainText: lines.join('\n') };
  }

  // Part 5: เกณฑ์การตัดสินผลการเรียน
  const html = wrapHtml(`
    <h2 style="font-family:'TH SarabunPSK',sans-serif;font-size:16pt;font-weight:bold;margin-top:14pt;margin-bottom:6pt;color:#000;">เกณฑ์การตัดสินผลการเรียน</h2>
    <table border="1" cellspacing="0" cellpadding="4" style="${tableStyle}">
      <thead>
        <tr><th style="${thStyle};width:35%;">เกรด</th><th style="${thStyle};width:65%;">ช่วงคะแนน</th></tr>
      </thead>
      <tbody>
        <tr><td style="${tdCenter} font-weight:bold;">4</td><td style="${tdCenter}">80 ขึ้นไป</td></tr>
        <tr><td style="${tdCenter}">3.5</td><td style="${tdCenter}">75 - 79</td></tr>
        <tr><td style="${tdCenter}">3</td><td style="${tdCenter}">70 - 74</td></tr>
        <tr><td style="${tdCenter}">2.5</td><td style="${tdCenter}">65 - 69</td></tr>
        <tr><td style="${tdCenter}">2</td><td style="${tdCenter}">60 - 64</td></tr>
        <tr><td style="${tdCenter}">1.5</td><td style="${tdCenter}">55 - 59</td></tr>
        <tr><td style="${tdCenter}">1</td><td style="${tdCenter}">50 - 54</td></tr>
        <tr><td style="${tdCenter} font-weight:bold;">0</td><td style="${tdCenter}">ต่ำกว่า 50</td></tr>
        <tr><td style="${tdCenter}">ร</td><td style="${tdCenter}">ส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน</td></tr>
        <tr><td style="${tdCenter}">มส</td><td style="${tdCenter}">มีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด</td></tr>
      </tbody>
    </table>
  `);
  const plainText = [
    'เกณฑ์การตัดสินผลการเรียน',
    'เกรด\tช่วงคะแนน',
    '4\t80 ขึ้นไป',
    '3.5\t75 - 79',
    '3\t70 - 74',
    '2.5\t65 - 69',
    '2\t60 - 64',
    '1.5\t55 - 59',
    '1\t50 - 54',
    '0\tต่ำกว่า 50',
    'ร\tส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน',
    'มส\tมีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด',
  ].join('\n');
  return { html, plainText };
}

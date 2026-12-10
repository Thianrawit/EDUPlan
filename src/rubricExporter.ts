/**
 * EduPlan AI — Multi-Instrument Rubric Exporter & Clipboard
 * ============================================================
 * สร้างเอกสาร Word (.docx) มาตรฐานราชการแบบฉบับเดียวแยกหน้า (Page Break Per Table)
 * - ใช้ THAI_FONT, THAI_LANG และ cleanThaiText() (ห้ามใส่ complexScriptFont)
 * - กระดาษ A4 ขอบ 1 นิ้ว ความกว้างตารางล็อก 9,000 DXA (TableLayoutType.FIXED)
 * - รองรับทั้ง MultiRubricData (ใหม่) และ RubricData (เก่าใน Vault) โดยไม่แครช
 * ============================================================
 */

import {
  isMultiRubricData,
  type AnyRubricPayload,
  type MultiRubricData,
  type RubricData,
  type RubricInstrumentTable,
} from './types';
import { getRubricScaleInfo } from './templates';
import { copyRichText } from './exporter';
import { cleanThaiText } from './thaiText';

function escapeHtml(text: unknown): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * สร้าง Blob ไฟล์ Word (.docx) สำหรับ Multi-Instrument Rubric (Lazy-load `docx`)
 */
export async function buildMultiRubricDocxBlob(data: MultiRubricData): Promise<Blob> {
  const { buildMultiRubricDocxBlob: buildBlob } = await import('./docx/rubricDocx');
  return await buildBlob(data);
}

/**
 * ส่งออกไฟล์ Word (.docx) ฉบับเดียวแบบขึ้นหน้าใหม่ทุกตาราง (Page Break Per Table)
 */
export async function exportMultiRubricToDocx(
  data: MultiRubricData,
  customFilename?: string
): Promise<void> {
  const [blob, { saveAs }] = await Promise.all([
    buildMultiRubricDocxBlob(data),
    import('file-saver'),
  ]);
  const defaultTitle = `เกณฑ์รูบริก_${data.lessonTopic || 'การประเมินการเรียนรู้'}`;
  const rawTitle = customFilename && customFilename.trim() ? customFilename.trim() : defaultTitle;
  const cleanTitle =
    rawTitle
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.docx$/i, '')
      .trim()
      .substring(0, 120) || 'Rubric_Assessment';
  saveAs(blob, `${cleanTitle}.docx`);
}

// ============================================================
// Multi-Instrument Rubric — Rich-Text Clipboard Helpers
// ============================================================

function buildSingleInstrumentFragmentHtml(
  rubric: RubricInstrumentTable,
  scaleLabels: string[],
  scoringGuide: { score: number; label: string }[]
): string {
  const numLevels = Math.max(1, scaleLabels.length);
  const aspectWidthPct = 22;
  const levelWidthPct = Math.floor((100 - aspectWidthPct) / numLevels);

  const headerCells = [
    `<th style="border: 1px solid #000000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc; width: ${aspectWidthPct}%; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">ประเด็นการประเมิน</th>`,
    ...scaleLabels.map(
      lbl =>
        `<th style="border: 1px solid #000000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc; width: ${levelWidthPct}%; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">${escapeHtml(cleanThaiText(lbl))}</th>`
    ),
  ].join('');

  const bodyRows = (rubric.criteria || [])
    .map(row => {
      const descCells = Array.from({ length: numLevels }, (_, idx) => {
        const desc = cleanThaiText(row.descriptors?.[idx] || '-');
        return `<td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top; text-align: left; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">${escapeHtml(desc).replace(/\n/g, '<br/>')}</td>`;
      }).join('');

      return `
        <tr>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top; font-weight: bold; text-align: left; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">
            ${escapeHtml(cleanThaiText(row.aspect || '-')).replace(/\n/g, '<br/>')}
          </td>
          ${descCells}
        </tr>
      `;
    })
    .join('');

  const guideRows = scoringGuide
    .map(
      entry => `
        <tr>
          <td style="border: none; padding: 2px 8px; width: 110px; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">${entry.score} คะแนน</td>
          <td style="border: none; padding: 2px 8px; width: 80px; text-align: center; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">หมายถึง</td>
          <td style="border: none; padding: 2px 8px; font-weight: bold; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">${escapeHtml(cleanThaiText(entry.label))}</td>
        </tr>
      `
    )
    .join('');

  return `
    <div style="font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">
      <p style="text-align: center; font-size: 16pt; font-weight: bold; margin: 0 0 2px 0; line-height: 1.35;">เกณฑ์การประเมินการเรียนรู้</p>
      <p style="text-align: center; font-size: 16pt; font-weight: bold; margin: 0 0 12px 0; line-height: 1.35;">${escapeHtml(cleanThaiText(rubric.instrumentName || rubric.domainLabel))}</p>
      <table border="1" cellspacing="0" cellpadding="6" style="border-collapse: collapse; width: 100%; border: 1px solid #000000; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">
        <thead>
          <tr>${headerCells}</tr>
        </thead>
        <tbody>
          ${bodyRows}
        </tbody>
      </table>
      <div style="margin-top: 14px;">
        <p style="font-weight: bold; margin: 0 0 4px 24px; font-size: 16pt;">เกณฑ์การให้คะแนน</p>
        <table style="border-collapse: collapse; border: none; margin-left: 40px; font-family: 'TH SarabunPSK', 'TH Sarabun New', Sarabun, sans-serif; font-size: 16pt; color: #000000;">
          <tbody>
            ${guideRows}
          </tbody>
        </table>
      </div>
    </div>
  `.trim();
}

export function buildSingleRubricClipboardHtml(
  rubric: RubricInstrumentTable,
  data: MultiRubricData
): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels =
    Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.scaleLabels.length
      ? data.scaleLabels
      : scaleInfo.scaleLabels;
  const scoringGuide =
    Array.isArray(data.scoringGuide) && data.scoringGuide.length > 0
      ? data.scoringGuide
      : scaleInfo.guideEntries;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><!--StartFragment-->${buildSingleInstrumentFragmentHtml(
    rubric,
    scaleLabels,
    scoringGuide
  )}<!--EndFragment--></body></html>`;
}

export function buildSingleRubricPlainText(
  rubric: RubricInstrumentTable,
  data: MultiRubricData
): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels =
    Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.scaleLabels.length
      ? data.scaleLabels
      : scaleInfo.scaleLabels;
  const scoringGuide =
    Array.isArray(data.scoringGuide) && data.scoringGuide.length > 0
      ? data.scoringGuide
      : scaleInfo.guideEntries;

  const lines: string[] = [
    'เกณฑ์การประเมินการเรียนรู้',
    cleanThaiText(rubric.instrumentName || rubric.domainLabel),
    '',
    `ประเด็นการประเมิน\t${scaleLabels.join('\t')}`,
  ];

  (rubric.criteria || []).forEach(row => {
    const descs = scaleLabels.map((_, idx) => cleanThaiText(row.descriptors?.[idx] || '-'));
    lines.push(`${cleanThaiText(row.aspect || '-')}\t${descs.join('\t')}`);
  });

  lines.push('');
  lines.push('เกณฑ์การให้คะแนน');
  scoringGuide.forEach(entry => {
    lines.push(`  ${entry.score} คะแนน\tหมายถึง\t${cleanThaiText(entry.label)}`);
  });

  return lines.join('\n');
}

export async function copySingleRubricTableToClipboard(
  rubric: RubricInstrumentTable,
  data: MultiRubricData
): Promise<boolean> {
  const html = buildSingleRubricClipboardHtml(rubric, data);
  const plainText = buildSingleRubricPlainText(rubric, data);
  return copyRichText(html, plainText);
}

export function buildAllRubricsClipboardHtml(data: MultiRubricData): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels =
    Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.scaleLabels.length
      ? data.scaleLabels
      : scaleInfo.scaleLabels;
  const scoringGuide =
    Array.isArray(data.scoringGuide) && data.scoringGuide.length > 0
      ? data.scoringGuide
      : scaleInfo.guideEntries;

  const fragments = (data.rubrics || []).map(rubric =>
    buildSingleInstrumentFragmentHtml(rubric, scaleLabels, scoringGuide)
  );
  const body = fragments.join(
    '<div style="page-break-before: always; break-before: page; mso-break-type: page-break;"></div>'
  );

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><!--StartFragment-->${body}<!--EndFragment--></body></html>`;
}

export function buildAllRubricsPlainText(data: MultiRubricData): string {
  return (data.rubrics || [])
    .map(rubric => buildSingleRubricPlainText(rubric, data))
    .join('\n\n============================================================\n\n');
}

export async function copyAllRubricTablesToClipboard(data: MultiRubricData): Promise<boolean> {
  const html = buildAllRubricsClipboardHtml(data);
  const plainText = buildAllRubricsPlainText(data);
  return copyRichText(html, plainText);
}

// ============================================================
// Legacy RubricData Builders & Backward-Compatible Dispatchers
// (คงไว้เพื่อรองรับไฟล์รูบริกรุ่นเดิมที่เคยบันทึกใน Vault)
// ============================================================

/**
 * สร้าง Blob ไฟล์ .docx รองรับทั้ง MultiRubricData (ใหม่) และ RubricData (เก่า) (Lazy-load `docx`)
 */
export async function buildRubricDocxBlob(data: AnyRubricPayload): Promise<Blob> {
  const { buildRubricDocxBlob: buildBlob } = await import('./docx/rubricDocx');
  return await buildBlob(data);
}

/**
 * Dispatcher กลาง: ส่งออก .docx รองรับทั้ง MultiRubricData (ใหม่) และ RubricData (เก่า)
 */
export async function exportRubricToDocx(
  data: AnyRubricPayload,
  customFilename?: string
): Promise<void> {
  if (isMultiRubricData(data)) {
    await exportMultiRubricToDocx(data, customFilename);
    return;
  }

  const [blob, { saveAs }] = await Promise.all([
    buildRubricDocxBlob(data),
    import('file-saver'),
  ]);
  const rawTitle =
    customFilename && customFilename.trim()
      ? customFilename.trim()
      : data.title || 'Rubric_Assessment';
  const cleanTitle =
    rawTitle
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.docx$/i, '')
      .trim()
      .substring(0, 120) || 'Rubric_Assessment';
  saveAs(blob, `${cleanTitle}.docx`);
}

export function buildRubricClipboardHtml(data: RubricData): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount);

  const headerCells = [
    '<th style="border: 1px solid #000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc; width: 25%;">ประเด็นการประเมิน</th>',
    ...data.scaleLabels.map(
      lbl =>
        `<th style="border: 1px solid #000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc;">${escapeHtml(lbl)}</th>`
    ),
  ].join('');

  const bodyRows = (data.criteria || [])
    .map(crit => {
      const targetHtml = crit.target
        ? `<br/><span style="font-size: 14pt; color: #475569; font-style: italic;">${escapeHtml(crit.target)}</span>`
        : '';
      const descCells = scaleInfo.keys
        .map(
          k =>
            `<td style="border: 1px solid #000; padding: 6px 8px; vertical-align: top; text-align: left;">${escapeHtml(crit.descriptors?.[k] || '-')}</td>`
        )
        .join('');

      return `
      <tr>
        <td style="border: 1px solid #000; padding: 6px 8px; vertical-align: top; font-weight: bold; text-align: left;">
          ${escapeHtml(crit.aspect)}${targetHtml}
        </td>
        ${descCells}
      </tr>
    `;
    })
    .join('');

  const guideRows = scaleInfo.guideEntries
    .map(
      entry => `
      <tr>
        <td style="border: none; padding: 2px 8px; width: 120px;">${entry.score} คะแนน</td>
        <td style="border: none; padding: 2px 8px; width: 80px; text-align: center;">หมายถึง</td>
        <td style="border: none; padding: 2px 8px; font-weight: bold;">${escapeHtml(entry.label)}</td>
      </tr>
    `
    )
    .join('');

  return `
    <div style="font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt; color: #000;">
      <h2 style="text-align: center; font-size: 18pt; font-weight: bold; margin-bottom: 16px;">
        ${escapeHtml(data.title || 'เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)')}
      </h2>
      <table style="border-collapse: collapse; width: 100%; border: 1px solid #000; font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt;">
        <thead><tr>${headerCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
      <div style="margin-top: 16px;">
        <p style="font-weight: bold; margin-bottom: 6px;">เกณฑ์การให้คะแนน</p>
        <table style="border-collapse: collapse; border: none; font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt; margin-left: 16px;">
          <tbody>${guideRows}</tbody>
        </table>
      </div>
    </div>
  `.trim();
}

export function buildRubricPlainText(data: RubricData): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount);
  let text = `${data.title || 'เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)'}\n\n`;
  text += `ประเด็นการประเมิน\t${data.scaleLabels.join('\t')}\n`;

  (data.criteria || []).forEach(crit => {
    const descList = scaleInfo.keys.map(k => crit.descriptors?.[k] || '-');
    const aspectText = crit.target ? `${crit.aspect} (${crit.target})` : crit.aspect;
    text += `${aspectText}\t${descList.join('\t')}\n`;
  });

  text += '\nเกณฑ์การให้คะแนน\n';
  scaleInfo.guideEntries.forEach(entry => {
    text += `  ${entry.score} คะแนน\tหมายถึง\t${entry.label}\n`;
  });

  return text;
}

/**
 * Dispatcher กลาง: คัดลอกรูบริกลง Clipboard รองรับทั้ง MultiRubricData (ใหม่) และ RubricData (เก่า)
 */
export async function copyRubricToClipboard(data: AnyRubricPayload): Promise<boolean> {
  if (isMultiRubricData(data)) {
    return copyAllRubricTablesToClipboard(data);
  }
  const html = buildRubricClipboardHtml(data);
  const plainText = buildRubricPlainText(data);
  return copyRichText(html, plainText);
}

export function getRubricCriterionCopyContent(
  data: RubricData,
  criterionIndex: number
): { html: string; plainText: string } {
  const crit = data.criteria[criterionIndex];
  if (!crit) return { html: '', plainText: '' };

  const scaleInfo = getRubricScaleInfo(data.levelCount);
  const headerCells = [
    '<th style="border: 1px solid #000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc; width: 25%;">ประเด็นการประเมิน</th>',
    ...data.scaleLabels.map(
      lbl =>
        `<th style="border: 1px solid #000; padding: 6px 8px; font-weight: bold; text-align: center; background-color: #f8fafc;">${escapeHtml(lbl)}</th>`
    ),
  ].join('');

  const targetHtml = crit.target
    ? `<br/><span style="font-size: 14pt; color: #475569; font-style: italic;">${escapeHtml(crit.target)}</span>`
    : '';
  const descCells = scaleInfo.keys
    .map(
      k =>
        `<td style="border: 1px solid #000; padding: 6px 8px; vertical-align: top; text-align: left;">${escapeHtml(crit.descriptors?.[k] || '-')}</td>`
    )
    .join('');

  const html = `
    <div style="font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt; color: #000;">
      <table style="border-collapse: collapse; width: 100%; border: 1px solid #000; font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt;">
        <thead><tr>${headerCells}</tr></thead>
        <tbody>
          <tr>
            <td style="border: 1px solid #000; padding: 6px 8px; vertical-align: top; font-weight: bold; text-align: left;">
              ${escapeHtml(crit.aspect)}${targetHtml}
            </td>
            ${descCells}
          </tr>
        </tbody>
      </table>
    </div>
  `.trim();

  const descList = scaleInfo.keys.map(k => crit.descriptors?.[k] || '-');
  const aspectText = crit.target ? `${crit.aspect} (${crit.target})` : crit.aspect;
  const plainText = `ประเด็นการประเมิน\t${data.scaleLabels.join('\t')}\n${aspectText}\t${descList.join('\t')}`;

  return { html, plainText };
}

export function getRubricGuideCopyContent(data: RubricData): { html: string; plainText: string } {
  const scaleInfo = getRubricScaleInfo(data.levelCount);
  const guideRows = scaleInfo.guideEntries
    .map(
      entry => `
      <tr>
        <td style="border: none; padding: 2px 8px; width: 120px;">${entry.score} คะแนน</td>
        <td style="border: none; padding: 2px 8px; width: 80px; text-align: center;">หมายถึง</td>
        <td style="border: none; padding: 2px 8px; font-weight: bold;">${escapeHtml(entry.label)}</td>
      </tr>`
    )
    .join('');

  const html = `
    <div style="font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt; color: #000;">
      <p style="font-weight: bold; margin-bottom: 6px;">เกณฑ์การให้คะแนน</p>
      <table style="border-collapse: collapse; border: none; font-family: 'TH SarabunPSK', 'TH Sarabun PSK', Sarabun, sans-serif; font-size: 16pt; margin-left: 16px;">
        <tbody>${guideRows}</tbody>
      </table>
    </div>
  `.trim();

  const plainLines = ['เกณฑ์การให้คะแนน'];
  scaleInfo.guideEntries.forEach(entry => {
    plainLines.push(`  ${entry.score} คะแนน\tหมายถึง\t${entry.label}`);
  });

  return { html, plainText: plainLines.join('\n') };
}

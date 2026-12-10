/**
 * EduPlan AI — Unified Fullscreen A4 Document Viewer & Editor
 * ============================================================
 * เปิดดูและแก้ไขเอกสารทั้ง 3 ชนิดในคลังแบบกระดาษ A4 เสมือนจริง (TH SarabunPSK):
 * 1. `lesson_plan` (แผนการสอน 11 หัวข้อ + แผนจาก Batch): แก้ไขสด + คัดลอกหัวข้อ 1–11 + คัดลอกทั้งแผน + โหลด .docx
 * 2. `rubric` (เกณฑ์รูบริกสกอร์ K-P-A): แก้ไขสด + คัดลอกทีละประเด็น/เกณฑ์คะแนน + คัดลอกทั้งหมด + โหลด .docx
 * 3. `long_term` (โครงการระยะยาว 5 ส่วน): แก้ไขสดทั้ง 5 ส่วน + คัดลอกส่วนที่ 1–5 + คัดลอกทั้งหมด + โหลด .docx
 * - ปุ่ม "บันทึกทับไฟล์เดิม" อัปเดตเฉพาะใน `eduplan_vault_db` ไม่กระทบหน้าเจนหลัก 100%
 * ============================================================
 */

import {
  getRubricDomains,
  isMultiRubricData,
  type AnyRubricPayload,
  type EvaluationRow,
  type LessonPlanData,
  type LongTermPlanData,
  type MultiRubricData,
  type RubricData,
  type RubricDomain,
} from '../types';
import { formatActivitiesToHtml, getRubricScaleInfo } from '../templates';
import {
  buildFullPlanHtml,
  buildFullPlanPlainText,
  copyRichText,
  exportToDocx,
  formatCombinedLearningObjectives,
  parseCombinedLearningObjectivesToKpa,
  getHeaderDisplayValues,
  normalizeEvaluationRows,
  getSectionCopyContent,
} from '../exporter';
import {
  copyRubricToClipboard,
  copySingleRubricTableToClipboard,
  exportRubricToDocx,
  getRubricCriterionCopyContent,
  getRubricGuideCopyContent,
} from '../rubricExporter';
import {
  copyLongTermRichText,
  exportLongTermToDocx,
  getLongTermSectionCopyContent,
} from '../longTermExporter';
import {
  VAULT_SOURCE_META,
  deepClone,
  escapeHtml,
  getVaultFile,
  updateVaultFilePayload,
  type VaultFile,
  type VaultFileSummaryMeta,
} from './vaultDb';
import { openConfirmDialog, showVaultToast } from './folderModal';
import {
  triggerSendLessonPlanToRubric,
  triggerSendLongTermToBatch,
} from '../pipelineBridge';

const COPY_ICON_SVG = `<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0 0 13.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 0 1-.75.75H9a.75.75 0 0 1-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 0 1-2.25 2.25H6.75A2.25 2.25 0 0 1 4.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 0 1 1.927-.184" /></svg>`;

function formatMultilineHtml(text: unknown): string {
  return escapeHtml(text || '-').replace(/\n/g, '<br/>');
}

function getNormalizedEvalRows(data: LessonPlanData): EvaluationRow[] {
  return normalizeEvaluationRows(data.evaluation_rows, data);
}

// ============================================================
// Renderers per docType
// ============================================================
function renderLessonPlanPaper(data: LessonPlanData): string {
  const h = getHeaderDisplayValues(data);
  const evalRows = getNormalizedEvalRows(data);
  data.evaluation_rows = evalRows;
  const teacherName = data.teacher_name || '……………………………………………………';
  const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';
  const signDateStr =
    data.date && data.month && data.buddhist_year
      ? `วันที่ ${escapeHtml(data.date)} / ${escapeHtml(data.month)} / ${escapeHtml(data.buddhist_year)}`
      : 'วันที่ ............ / ............ / ............';

  const sectionHeader = (num: number, title: string) => `
    <div class="vault-section-copy-bar">
      <div class="font-bold text-slate-950" style="font-size: 16pt;">${escapeHtml(title)}</div>
      <button type="button" class="vault-section-copy-btn no-print" data-vv-copy-lp-sec="${num}">
        ${COPY_ICON_SVG}<span>คัดลอกหัวข้อนี้</span>
      </button>
    </div>
  `;

  const evalRowsHtml = evalRows
    .map(
      (r, idx) => `
      <tr>
        <td>
          <div class="font-bold mb-1" contenteditable="true" data-vv-eval-row="${idx}" data-vv-eval-col="dimension">${escapeHtml(r.dimension)}</div>
          <div class="whitespace-pre-wrap" contenteditable="true" data-vv-eval-row="${idx}" data-vv-eval-col="objective">${formatMultilineHtml(r.objective)}</div>
        </td>
        <td class="whitespace-pre-wrap" contenteditable="true" data-vv-eval-row="${idx}" data-vv-eval-col="method">${formatMultilineHtml(r.method)}</td>
        <td class="whitespace-pre-wrap" contenteditable="true" data-vv-eval-row="${idx}" data-vv-eval-col="tool">${formatMultilineHtml(r.tool)}</td>
        <td class="whitespace-pre-wrap" contenteditable="true" data-vv-eval-row="${idx}" data-vv-eval-col="criteria">${formatMultilineHtml(r.criteria)}</td>
      </tr>
    `
    )
    .join('');

  return `
    <div style="text-align:center; font-size: 18pt; font-weight: 700; margin-bottom: 6px;">แผนจัดการเรียนรู้</div>
    <table style="width:100%; border-collapse:collapse; border:none; margin-bottom: 4px; font-size: 16pt;">
      <tr>
        <td style="border:none; padding: 1px 0; width:60%; text-align:left;">${escapeHtml(h.row1Left)}</td>
        <td style="border:none; padding: 1px 0; width:40%; text-align:right;">${escapeHtml(h.row1Right)}</td>
      </tr>
      <tr>
        <td style="border:none; padding: 1px 0; text-align:left;">${escapeHtml(h.row2Left)}</td>
        <td style="border:none; padding: 1px 0; text-align:right;">${escapeHtml(h.row2Right)}</td>
      </tr>
      <tr>
        <td style="border:none; padding: 1px 0; text-align:left;">${escapeHtml(h.row3Left)}</td>
        <td style="border:none; padding: 1px 0; text-align:right;">${escapeHtml(h.row3Right)}</td>
      </tr>
      <tr>
        <td style="border:none; padding: 1px 0; text-align:left;">${escapeHtml(h.row4Left)}</td>
        <td style="border:none; padding: 1px 0; text-align:right;">${escapeHtml(h.row4Right)}</td>
      </tr>
      <tr>
        <td style="border:none; padding: 1px 0; text-align:left;">${escapeHtml(h.row5Left)}</td>
        <td style="border:none; padding: 1px 0; text-align:right;">${escapeHtml(h.row5Right)}</td>
      </tr>
    </table>
    <div style="text-align:center; color:#94A3B8; letter-spacing: 1px; margin: 4px 0 10px; overflow:hidden; white-space:nowrap;">
      ……………………………………………………………………………………………………………………………………………………
    </div>

    ${sectionHeader(1, '1. มาตรฐานการเรียนรู้')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="standards">${formatMultilineHtml(data.standards)}</div>

    ${sectionHeader(2, '2. ตัวชี้วัด')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="indicators">${formatMultilineHtml(data.indicators)}</div>

    ${sectionHeader(3, '3. สาระสำคัญ')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="concept">${formatMultilineHtml(data.concept)}</div>

    ${sectionHeader(4, '4. จุดประสงค์การเรียนรู้')}
    <div style="padding-left: 1.5rem; white-space: pre-wrap;" contenteditable="true" data-vv-combined-objectives="true">${escapeHtml(formatCombinedLearningObjectives(data).join('\n'))}</div>

    ${sectionHeader(5, '5. สาระการเรียนรู้')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="learning_content">${formatMultilineHtml(data.learning_content)}</div>

    ${sectionHeader(6, '6. สมรรถนะสำคัญของผู้เรียน')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="competencies">${formatMultilineHtml(data.competencies)}</div>

    ${sectionHeader(7, `7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${data.teaching_model || 'Active Learning'})`)}
    <div style="padding-left: 0.75rem;" contenteditable="true" data-vv-lp-field="activities">${formatActivitiesToHtml(data.activities || '-')}</div>

    ${sectionHeader(8, '8. สื่อและแหล่งการเรียนรู้')}
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="media_resources">${formatMultilineHtml(data.media_resources)}</div>

    ${sectionHeader(9, '9. การวัดผลประเมินผล')}
    <table class="vault-viewer-table">
      <thead>
        <tr>
          <th style="width:30%;">จุดประสงค์การเรียนรู้</th>
          <th style="width:24%;">วิธีการวัด</th>
          <th style="width:24%;">เครื่องมือวัด</th>
          <th style="width:22%;">เกณฑ์การวัด</th>
        </tr>
      </thead>
      <tbody>${evalRowsHtml}</tbody>
    </table>

    ${sectionHeader(10, '10. กิจกรรมเสนอแนะ/งานที่มอบหมาย')}
    <div style="padding-left: 0.75rem;">
      <div class="font-bold">1. กิจกรรมเสนอแนะ:</div>
      <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="suggestions">${formatMultilineHtml(data.suggestions)}</div>
      <div class="font-bold mt-1">2. งานที่มอบหมาย:</div>
      <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lp-field="assignments">${formatMultilineHtml(data.assignments)}</div>
    </div>

    ${sectionHeader(11, '11. บันทึกหลังกระบวนการจัดการเรียนรู้')}
    <div style="padding-left: 0.5rem;">
      <div class="font-bold">ผลการจัดการเรียนการสอน</div>
      <div style="padding-left: 1.5rem;">นักเรียนจำนวน................คน</div>
      <div style="padding-left: 1.5rem;">ผ่านจุดประสงค์การเรียนรู้................คน &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; คิดเป็นร้อยละ...............</div>
      <div style="padding-left: 1.5rem;">ไม่ผ่านจุดประสงค์การเรียนรู้................คน &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; คิดเป็นร้อยละ...............</div>
      <div class="font-bold mt-1.5">ด้านความรู้ (K)</div>
      <div style="padding-left: 1.5rem;">................................................................................................................................................</div>
      <div class="font-bold mt-1.5">ด้านทักษะและกระบวนการ (P)</div>
      <div style="padding-left: 1.5rem;">................................................................................................................................................</div>
      <div class="font-bold mt-1.5">ด้านคุณลักษณะอันพึงประสงค์ (A)</div>
      <div style="padding-left: 1.5rem;">................................................................................................................................................</div>
      <div class="font-bold mt-1.5">ปัญหา / อุปสรรค</div>
      <div style="padding-left: 1.5rem;">................................................................................................................................................</div>
      <div class="font-bold mt-1.5">ข้อเสนอแนะ / แนวทางแก้ไข</div>
      <div style="padding-left: 1.5rem;">................................................................................................................................................</div>

      <div style="margin-top: 28px; display:flex; justify-content:flex-end;">
        <div style="text-align:center; min-width: 260px;">
          <div>ลงชื่อ .................................................... ผู้เขียนแผน</div>
          <div style="margin-top: 4px;">( ${escapeHtml(teacherName)} )</div>
          <div>ตำแหน่ง ${escapeHtml(teacherPos)}</div>
          <div>${signDateStr}</div>
        </div>
      </div>
    </div>
  `;
}

function renderMultiRubricPaper(data: MultiRubricData): string {
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels =
    Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.scaleLabels.length
      ? data.scaleLabels
      : scaleInfo.scaleLabels;
  const scoringGuide =
    Array.isArray(data.scoringGuide) && data.scoringGuide.length > 0
      ? data.scoringGuide
      : scaleInfo.guideEntries;
  const totalPages = (data.rubrics || []).length;

  return (data.rubrics || [])
    .map((rubric, tIdx) => {
      const headerCols = [
        `<th style="width: 22%;">ประเด็นการประเมิน</th>`,
        ...scaleLabels.map(lbl => `<th>${escapeHtml(lbl)}</th>`),
      ].join('');

      const bodyRows = (rubric.criteria || [])
        .map((row, rIdx) => {
          const descCells = scaleLabels
            .map((_, dIdx) => {
              const val = row.descriptors?.[dIdx] || '-';
              return `<td contenteditable="true" data-vv-mr-table="${tIdx}" data-vv-mr-row="${rIdx}" data-vv-mr-desc="${dIdx}">${formatMultilineHtml(val)}</td>`;
            })
            .join('');
          return `
            <tr>
              <td class="font-bold" contenteditable="true" data-vv-mr-table="${tIdx}" data-vv-mr-row="${rIdx}" data-vv-mr-aspect="1">${formatMultilineHtml(row.aspect || '-')}</td>
              ${descCells}
            </tr>
          `;
        })
        .join('');

      const guideRows = scoringGuide
        .map(
          entry => `
          <tr>
            <td style="border:none; padding: 2px 10px 2px 0; white-space:nowrap;">${entry.score} คะแนน</td>
            <td style="border:none; padding: 2px 12px; color:#475569; white-space:nowrap;">หมายถึง</td>
            <td style="border:none; padding: 2px 0; font-weight:700;">${escapeHtml(entry.label)}</td>
          </tr>
        `
        )
        .join('');

      const tableDomains = getRubricDomains(rubric);
      const viewerDomainMeta: Record<RubricDomain, { label: string; style: string }> = {
        K: { label: 'K • ด้านความรู้', style: 'background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;' },
        P: { label: 'P • ด้านทักษะและกระบวนการ', style: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;' },
        A: { label: 'A • ด้านคุณลักษณะอันพึงประสงค์', style: 'background:#FAF5FF;color:#7E22CE;border:1px solid #E9D5FF;' },
      };
      const domainBadgesHtml = (tableDomains.length > 0 ? tableDomains : (['K'] as RubricDomain[]))
        .map(d => {
          const meta = viewerDomainMeta[d];
          return `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full" style="${meta.style}">${escapeHtml(meta.label)}</span>`;
        })
        .join('');

      return `
        ${tIdx > 0 ? '<div class="vault-lt-page-break" style="margin-top: 26px; border-top: 1px dashed #CBD5E1; padding-top: 18px;"></div>' : ''}
        <div class="vault-section-copy-bar no-print" style="margin-top: 0; margin-bottom: 10px;">
          <div class="flex items-center gap-2 flex-wrap" style="font-family:'Sarabun',sans-serif;">
            ${domainBadgesHtml}
            <span class="text-xs font-semibold text-slate-500">หน้า ${tIdx + 1}/${totalPages}</span>
          </div>
          <button type="button" class="vault-section-copy-btn" data-vv-copy-multi-rubric="${tIdx}">
            ${COPY_ICON_SVG}<span>คัดลอกตารางนี้</span>
          </button>
        </div>

        <div style="text-align:center; font-size: 16pt; font-weight: 700; margin-bottom: 12px; line-height: 1.35;">
          <div>เกณฑ์การประเมินการเรียนรู้</div>
          <div contenteditable="true" data-vv-mr-name="${tIdx}">${escapeHtml(rubric.instrumentName || rubric.domainLabel)}</div>
        </div>

        <table class="vault-viewer-table">
          <thead>
            <tr>${headerCols}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>

        <div style="margin-top: 16px;">
          <div class="font-bold" style="font-size: 16pt; padding-left: 16px;">เกณฑ์การให้คะแนน</div>
          <table style="border-collapse:collapse; border:none; margin-left: 32px; font-size: 16pt;">
            <tbody>${guideRows}</tbody>
          </table>
        </div>
      `;
    })
    .join('');
}

function renderRubricPaper(payload: AnyRubricPayload): string {
  if (isMultiRubricData(payload)) {
    return renderMultiRubricPaper(payload);
  }
  const data = payload as RubricData;
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels = Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.keys.length
    ? data.scaleLabels
    : scaleInfo.scaleLabels;

  const headerCols = [
    `<th style="width: 26%;">ประเด็นการประเมิน</th>`,
    ...scaleLabels.map(lbl => `<th>${escapeHtml(lbl)}</th>`),
  ].join('');

  const bodyRows = (data.criteria || [])
    .map((crit, rowIdx) => {
      const descCells = scaleInfo.keys
        .map(k => {
          const val = crit.descriptors?.[k] || '-';
          return `<td contenteditable="true" data-vv-rubric-row="${rowIdx}" data-vv-rubric-key="${escapeHtml(k)}">${formatMultilineHtml(val)}</td>`;
        })
        .join('');

      return `
        <tr>
          <td>
            <div class="font-bold" contenteditable="true" data-vv-rubric-aspect="${rowIdx}">${escapeHtml(crit.aspect)}</div>
            <div class="italic text-slate-600" style="font-size: 14pt;" contenteditable="true" data-vv-rubric-target="${rowIdx}">${escapeHtml(crit.target || '')}</div>
            <div class="mt-2 no-print">
              <button type="button" class="vault-section-copy-btn" data-vv-copy-rubric-row="${rowIdx}">
                ${COPY_ICON_SVG}<span>คัดลอกประเด็นนี้</span>
              </button>
            </div>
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
        <td style="border:none; padding: 2px 10px 2px 0; white-space:nowrap;">คะแนน ${entry.score}</td>
        <td style="border:none; padding: 2px 12px; color:#475569; white-space:nowrap;">หมายถึง</td>
        <td style="border:none; padding: 2px 0; font-weight:700;">${escapeHtml(entry.label)}</td>
      </tr>
    `
    )
    .join('');

  return `
    <div
      contenteditable="true"
      data-vv-rubric-title
      style="text-align:center; font-size: 18pt; font-weight: 700; margin-bottom: 14px;"
    >${escapeHtml(data.title || 'เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)')}</div>

    <table class="vault-viewer-table">
      <thead>
        <tr>${headerCols}</tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>

    <div style="margin-top: 22px;">
      <div class="vault-section-copy-bar">
        <div class="font-bold" style="font-size: 16pt;">เกณฑ์การให้คะแนน</div>
        <button type="button" class="vault-section-copy-btn no-print" data-vv-copy-rubric-guide>
          ${COPY_ICON_SVG}<span>คัดลอกเกณฑ์การให้คะแนน</span>
        </button>
      </div>
      <table style="border-collapse:collapse; border:none; margin-left: 16px; font-size: 16pt;">
        <tbody>${guideRows}</tbody>
      </table>
    </div>
  `;
}

function renderLongTermPaper(data: LongTermPlanData): string {
  const partBar = (partNum: 1 | 2 | 3 | 4 | 5, label: string) => `
    <div class="vault-section-copy-bar no-print" style="margin-top: ${partNum === 1 ? '0' : '22px'}; padding-bottom: 6px; border-bottom: 1px dashed #CBD5E1;">
      <span class="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full" style="font-family:'Sarabun',sans-serif;">
        ${escapeHtml(label)}
      </span>
      <button type="button" class="vault-section-copy-btn" data-vv-copy-lt-part="${partNum}">
        ${COPY_ICON_SVG}<span>คัดลอกส่วนที่ ${partNum}</span>
      </button>
    </div>
  `;

  const indicatorsHtml = (data.indicatorsList || [])
    .map(
      (ind, i) =>
        `<div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lt-ind="${i}">${escapeHtml(ind)}</div>`
    )
    .join('');

  const unitRowsHtml = (data.unitRows || [])
    .map(
      (u, idx) => `
      <tr>
        <td style="text-align:center;" contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="unitNumber">${escapeHtml(String(u.unitNumber))}</td>
        <td contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="unitTitle">${escapeHtml(u.unitTitle)}</td>
        <td contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="coreConcept">${formatMultilineHtml(u.coreConcept)}</td>
        <td contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="indicators">${formatMultilineHtml(u.indicators)}</td>
        <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="hours">${escapeHtml(String(u.hours))}</td>
        <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-unit="${idx}" data-vv-lt-col="score">${escapeHtml(String(u.score))}</td>
      </tr>
    `
    )
    .join('');

  const weeklyRowsHtml = (data.weeklyRows || [])
    .map((w, idx) => {
      const groupRow =
        w.planGroupTitle && w.planGroupTitle.trim()
          ? `<tr><td colspan="8" style="font-weight:700; background:#F1F5F9;" contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="planGroupTitle">${escapeHtml(w.planGroupTitle)}</td></tr>`
          : '';
      return `
        ${groupRow}
        <tr>
          <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="weekNumber">${escapeHtml(String(w.weekNumber))}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="indicators">${formatMultilineHtml(w.indicators || '-')}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="unitAndTopic">${formatMultilineHtml(w.unitAndTopic)}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="objectives">${formatMultilineHtml(w.objectives)}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="coreContent">${formatMultilineHtml(w.coreContent)}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="teachingMethod">${formatMultilineHtml(w.teachingMethod)}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="mediaResources">${formatMultilineHtml(w.mediaResources)}</td>
          <td contenteditable="true" data-vv-lt-week="${idx}" data-vv-lt-col="assessment">${formatMultilineHtml(w.assessment)}</td>
        </tr>
      `;
    })
    .join('');

  const formativeHtml = (data.formativeScoringRows || [])
    .map(
      (r, idx) => `
      <tr>
        <td style="text-align:center;" contenteditable="true" data-vv-lt-form="${idx}" data-vv-lt-col="order">${escapeHtml(String(r.order))}</td>
        <td contenteditable="true" data-vv-lt-form="${idx}" data-vv-lt-col="methodDescription">${formatMultilineHtml(r.methodDescription)}</td>
        <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-form="${idx}" data-vv-lt-col="score">${escapeHtml(String(r.score))}</td>
      </tr>
    `
    )
    .join('');

  const summativeHtml = (data.summativeScoringRows || [])
    .map(
      (r, idx) => `
      <tr>
        <td style="text-align:center;" contenteditable="true" data-vv-lt-sum="${idx}" data-vv-lt-col="order">${escapeHtml(String(r.order))}</td>
        <td contenteditable="true" data-vv-lt-sum="${idx}" data-vv-lt-col="methodDescription">${formatMultilineHtml(r.methodDescription)}</td>
        <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-sum="${idx}" data-vv-lt-col="score">${escapeHtml(String(r.score))}</td>
      </tr>
    `
    )
    .join('');

  const gradeRows = [
    ['4', '80 ขึ้นไป'],
    ['3.5', '75 - 79'],
    ['3', '70 - 74'],
    ['2.5', '65 - 69'],
    ['2', '60 - 64'],
    ['1.5', '55 - 59'],
    ['1', '50 - 54'],
    ['0', 'ต่ำกว่า 50'],
    ['ร', 'ส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน'],
    ['มส', 'มีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด'],
  ]
    .map(
      ([g, s]) =>
        `<tr><td style="text-align:center; font-weight:${g === '4' || g === '0' ? '700' : '400'};">${g}</td><td style="text-align:center;">${s}</td></tr>`
    )
    .join('');

  return `
    <!-- ส่วนที่ 1 -->
    ${partBar(1, 'ส่วนที่ 1 : คำอธิบายรายวิชา ตัวชี้วัด และจุดประสงค์ K-P-A')}
    <div style="text-align:center; font-size: 18pt; font-weight: 700; margin: 8px 0;">คำอธิบายรายวิชา</div>
    <table style="width:100%; border-collapse:collapse; border:none; font-size: 16pt; margin-bottom: 8px;">
      <tr>
        <td style="border:none;">กลุ่มสาระการเรียนรู้<span contenteditable="true" data-vv-lt-field="subjectGroupName">${escapeHtml(data.subjectGroupName)}</span> รายวิชา<span contenteditable="true" data-vv-lt-field="courseName">${escapeHtml(data.courseName)}</span></td>
        <td style="border:none; text-align:right;">รหัสวิชา <span contenteditable="true" data-vv-lt-field="courseCode">${escapeHtml(data.courseCode)}</span></td>
      </tr>
      <tr>
        <td style="border:none;">ชั้น<span contenteditable="true" data-vv-lt-field="gradeName">${escapeHtml(data.gradeName)}</span></td>
        <td style="border:none; text-align:right;">จำนวน <span contenteditable="true" data-vv-lt-num="totalHours">${escapeHtml(String(data.totalHours))}</span> ชั่วโมง</td>
      </tr>
      <tr>
        <td style="border:none;">ภาคเรียนที่ <span contenteditable="true" data-vv-lt-field="semester">${escapeHtml(data.semester)}</span> ปีการศึกษา <span contenteditable="true" data-vv-lt-field="academicYear">${escapeHtml(data.academicYear)}</span></td>
        <td style="border:none; text-align:right;">จำนวน <span contenteditable="true" data-vv-lt-num="totalCredits">${escapeHtml(String(data.totalCredits))}</span> หน่วยกิต</td>
      </tr>
    </table>
    <p style="text-indent: 1.25cm; text-align: justify; margin: 6px 0;" contenteditable="true" data-vv-lt-field="courseDescriptionPara1">${formatMultilineHtml(data.courseDescriptionPara1)}</p>
    <p style="text-indent: 1.25cm; text-align: justify; margin: 6px 0;" contenteditable="true" data-vv-lt-field="courseDescriptionPara2">${formatMultilineHtml(data.courseDescriptionPara2)}</p>

    <div class="font-bold mt-3">ตัวชี้วัด</div>
    ${indicatorsHtml}
    <div class="font-bold mt-1">รวม ${escapeHtml(String(data.totalIndicatorsCount || data.indicatorsList?.length || 0))} ตัวชี้วัด</div>

    <div class="font-bold mt-3">จุดประสงค์ด้านการเรียนรู้</div>
    <div class="font-bold">ด้านความรู้ (K)</div>
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lt-field="kObjective">${formatMultilineHtml(data.kObjective)}</div>
    <div class="font-bold mt-1">ทักษะกระบวนการ (P)</div>
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lt-field="pObjective">${formatMultilineHtml(data.pObjective)}</div>
    <div class="font-bold mt-1">ด้านคุณลักษณะ (A)</div>
    <div style="padding-left: 1.5rem;" contenteditable="true" data-vv-lt-field="aObjective">${formatMultilineHtml(data.aObjective)}</div>

    <!-- ส่วนที่ 2 -->
    <div class="vault-lt-page-break"></div>
    ${partBar(2, 'ส่วนที่ 2 : โครงสร้างโครงการจัดการเรียนรู้ระยะยาว')}
    <div style="text-align:center; font-size: 18pt; font-weight: 700; margin: 8px 0;">โครงการจัดการเรียนรู้ระยะยาว</div>
    <table style="width:100%; border-collapse:collapse; border:none; font-size: 16pt; margin-bottom: 6px;">
      <tr>
        <td style="border:none;">กลุ่มสาระการเรียนรู้${escapeHtml(data.subjectGroupName)} รายวิชา${escapeHtml(data.courseName)}</td>
        <td style="border:none; text-align:right;">รหัสวิชา ${escapeHtml(data.courseCode)}</td>
      </tr>
      <tr>
        <td style="border:none;">ชั้น${escapeHtml(data.gradeName)} ภาคเรียนที่ ${escapeHtml(data.semester)} ปีการศึกษา ${escapeHtml(data.academicYear)}</td>
        <td style="border:none; text-align:right;">จำนวน ${escapeHtml(String(data.totalHours))} ชั่วโมง</td>
      </tr>
      <tr>
        <td style="border:none;">ผู้สอน <span contenteditable="true" data-vv-lt-field="teacherName">${escapeHtml(data.teacherName || '........................................')}</span></td>
        <td style="border:none; text-align:right;">จำนวน ${escapeHtml(String(data.totalCredits))} หน่วยกิต</td>
      </tr>
    </table>
    <table class="vault-viewer-table">
      <thead>
        <tr>
          <th style="width:8%;">หน่วยที่</th>
          <th style="width:24%;">ชื่อหน่วยการเรียนรู้</th>
          <th style="width:31%;">สาระสำคัญ / สาระการเรียนรู้</th>
          <th style="width:21%;">มาตรฐาน / ตัวชี้วัด</th>
          <th style="width:8%;">เวลา (ชม.)</th>
          <th style="width:8%;">คะแนน</th>
        </tr>
      </thead>
      <tbody>
        <tr><td colspan="6" style="text-align:center; font-weight:700; background:#F8FAFC;">ปฐมนิเทศ</td></tr>
        ${unitRowsHtml}
        <tr>
          <td colspan="5">การเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ</td>
          <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-num="affectiveScore">${escapeHtml(String(data.affectiveScore ?? 10))}</td>
        </tr>
        <tr>
          <td colspan="4">สอบปลายภาค</td>
          <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-num="finalExamHours">${escapeHtml(String(data.finalExamHours ?? 2))}</td>
          <td style="text-align:center; font-weight:700;" contenteditable="true" data-vv-lt-num="finalExamScore">${escapeHtml(String(data.finalExamScore ?? 20))}</td>
        </tr>
        <tr style="background:#F8FAFC;">
          <td colspan="4" style="text-align:center; font-weight:700;">รวม</td>
          <td style="text-align:center; font-weight:700;">${escapeHtml(String(data.totalHours))}</td>
          <td style="text-align:center; font-weight:700;">100</td>
        </tr>
      </tbody>
    </table>

    <!-- ส่วนที่ 3 -->
    <div class="vault-lt-page-break"></div>
    ${partBar(3, 'ส่วนที่ 3 : ตารางแผนการจัดการเรียนรู้รายสัปดาห์ (8 คอลัมน์)')}
    <div style="text-align:center; font-size: 18pt; font-weight: 700; margin: 8px 0;">ตารางแผนการจัดการเรียนรู้รายสัปดาห์</div>
    <table class="vault-viewer-table" style="font-size: 13.5pt;">
      <thead>
        <tr>
          <th style="width:7%;">สัปดาห์ที่</th>
          <th style="width:12%;">ตัวชี้วัด</th>
          <th style="width:15%;">หน่วยการเรียนรู้/เรื่อง</th>
          <th style="width:14%;">จุดประสงค์การเรียนรู้</th>
          <th style="width:16%;">หัวข้อ/สาระสำคัญ</th>
          <th style="width:13%;">วิธีจัดการเรียนรู้</th>
          <th style="width:11%;">สื่อ/แหล่งเรียนรู้</th>
          <th style="width:12%;">การวัดและประเมินผล</th>
        </tr>
      </thead>
      <tbody>${weeklyRowsHtml}</tbody>
    </table>

    <!-- ส่วนที่ 4 -->
    <div class="vault-lt-page-break"></div>
    ${partBar(4, 'ส่วนที่ 4 : ตารางวิธีจัดเก็บคะแนน')}
    <div style="text-align:center; font-size: 18pt; font-weight: 700; margin: 8px 0;">ตารางวิธีจัดเก็บคะแนน</div>
    <table class="vault-viewer-table">
      <thead>
        <tr>
          <th style="width:12%;">ลำดับที่</th>
          <th style="width:72%;">วิธีจัดเก็บคะแนน</th>
          <th style="width:16%;">คะแนน</th>
        </tr>
      </thead>
      <tbody>
        <tr><td colspan="3" style="font-weight:700; background:#F8FAFC;">คะแนนระหว่างเรียน (${escapeHtml(String(data.formativeScoreTotal || 80))} คะแนน)</td></tr>
        ${formativeHtml}
        <tr><td colspan="3" style="font-weight:700; background:#F8FAFC;">คะแนนสอบปลายภาค (${escapeHtml(String(data.summativeScoreTotal || 20))} คะแนน)</td></tr>
        ${summativeHtml}
        <tr style="background:#F8FAFC;">
          <td colspan="2" style="text-align:center; font-weight:700;">รวม</td>
          <td style="text-align:center; font-weight:700;">100</td>
        </tr>
      </tbody>
    </table>

    <!-- ส่วนที่ 5 -->
    ${partBar(5, 'ส่วนที่ 5 : เกณฑ์การตัดสินผลการเรียน')}
    <div class="font-bold mt-2" style="font-size: 16pt;">เกณฑ์การตัดสินผลการเรียน</div>
    <table class="vault-viewer-table">
      <thead>
        <tr>
          <th style="width:35%;">เกรด</th>
          <th style="width:65%;">ช่วงคะแนน</th>
        </tr>
      </thead>
      <tbody>${gradeRows}</tbody>
    </table>
  `;
}

// ============================================================
// Sync Edited DOM -> workingPayload
// ============================================================
function syncDomToWorkingPayload(
  docType: VaultFile['docType'],
  paperEl: HTMLElement,
  workingPayload: unknown
): void {
  if (docType === 'lesson_plan') {
    const lp = workingPayload as LessonPlanData;
    const combinedObjEl = paperEl.querySelector<HTMLElement>('[data-vv-combined-objectives]');
    if (combinedObjEl) {
      const parsedKpa = parseCombinedLearningObjectivesToKpa(combinedObjEl.innerText || '');
      lp.k_objective = parsedKpa.k_objective;
      lp.p_objective = parsedKpa.p_objective;
      lp.a_objective = parsedKpa.a_objective;
    }
    paperEl.querySelectorAll<HTMLElement>('[data-vv-lp-field]').forEach(el => {
      const key = el.dataset.vvLpField as keyof LessonPlanData | undefined;
      if (key) {
        (lp as unknown as Record<string, unknown>)[key] = (el.innerText || '').trim();
      }
    });

    const evalRows = getNormalizedEvalRows(lp).map(r => ({ ...r }));
    paperEl.querySelectorAll<HTMLElement>('[data-vv-eval-row]').forEach(el => {
      const rowIdx = parseInt(el.dataset.vvEvalRow || '-1', 10);
      const col = el.dataset.vvEvalCol as keyof EvaluationRow | undefined;
      if (rowIdx >= 0 && col && evalRows[rowIdx]) {
        evalRows[rowIdx][col] = (el.innerText || '').trim();
      }
    });
    lp.evaluation_rows = evalRows;
    return;
  }

  if (docType === 'rubric') {
    if (isMultiRubricData(workingPayload)) {
      paperEl.querySelectorAll<HTMLElement>('[data-vv-mr-name]').forEach(el => {
        const tIdx = parseInt(el.dataset.vvMrName || '-1', 10);
        if (tIdx >= 0 && workingPayload.rubrics[tIdx]) {
          workingPayload.rubrics[tIdx].instrumentName = (el.innerText || '').trim() || workingPayload.rubrics[tIdx].instrumentName;
        }
      });

      paperEl.querySelectorAll<HTMLElement>('[data-vv-mr-aspect]').forEach(el => {
        const tIdx = parseInt(el.dataset.vvMrTable || '-1', 10);
        const rIdx = parseInt(el.dataset.vvMrRow || '-1', 10);
        if (tIdx >= 0 && rIdx >= 0 && workingPayload.rubrics[tIdx]?.criteria?.[rIdx]) {
          workingPayload.rubrics[tIdx].criteria[rIdx].aspect = (el.innerText || '').trim() || '-';
        }
      });

      paperEl.querySelectorAll<HTMLElement>('[data-vv-mr-desc]').forEach(el => {
        const tIdx = parseInt(el.dataset.vvMrTable || '-1', 10);
        const rIdx = parseInt(el.dataset.vvMrRow || '-1', 10);
        const dIdx = parseInt(el.dataset.vvMrDesc || '-1', 10);
        if (tIdx >= 0 && rIdx >= 0 && dIdx >= 0 && workingPayload.rubrics[tIdx]?.criteria?.[rIdx]) {
          workingPayload.rubrics[tIdx].criteria[rIdx].descriptors[dIdx] = (el.innerText || '').trim() || '-';
        }
      });
      return;
    }

    const rb = workingPayload as RubricData;
    const titleEl = paperEl.querySelector<HTMLElement>('[data-vv-rubric-title]');
    if (titleEl) rb.title = (titleEl.innerText || '').trim();

    paperEl.querySelectorAll<HTMLElement>('[data-vv-rubric-aspect]').forEach(el => {
      const idx = parseInt(el.dataset.vvRubricAspect || '-1', 10);
      if (idx >= 0 && rb.criteria[idx]) {
        rb.criteria[idx].aspect = (el.innerText || '').trim();
      }
    });

    paperEl.querySelectorAll<HTMLElement>('[data-vv-rubric-target]').forEach(el => {
      const idx = parseInt(el.dataset.vvRubricTarget || '-1', 10);
      if (idx >= 0 && rb.criteria[idx]) {
        rb.criteria[idx].target = (el.innerText || '').trim();
      }
    });

    paperEl.querySelectorAll<HTMLElement>('[data-vv-rubric-row]').forEach(el => {
      const idx = parseInt(el.dataset.vvRubricRow || '-1', 10);
      const key = el.dataset.vvRubricKey;
      if (idx >= 0 && key && rb.criteria[idx]) {
        if (!rb.criteria[idx].descriptors) rb.criteria[idx].descriptors = {};
        rb.criteria[idx].descriptors[key] = (el.innerText || '').trim();
      }
    });
    return;
  }

  // long_term
  const lt = workingPayload as LongTermPlanData;
  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-field]').forEach(el => {
    const key = el.dataset.vvLtField as keyof LongTermPlanData | undefined;
    if (key) {
      (lt as unknown as Record<string, unknown>)[key] = (el.innerText || '').trim();
    }
  });

  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-num]').forEach(el => {
    const key = el.dataset.vvLtNum as keyof LongTermPlanData | undefined;
    if (key) {
      const num = parseFloat((el.innerText || '').trim());
      if (!Number.isNaN(num)) {
        (lt as unknown as Record<string, unknown>)[key] = num;
      }
    }
  });

  const indNodes = paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-ind]');
  if (indNodes.length > 0) {
    lt.indicatorsList = Array.from(indNodes)
      .map(el => (el.innerText || '').trim())
      .filter(Boolean);
    lt.totalIndicatorsCount = lt.indicatorsList.length;
  }

  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-unit]').forEach(el => {
    const idx = parseInt(el.dataset.vvLtUnit || '-1', 10);
    const col = el.dataset.vvLtCol;
    if (idx >= 0 && col && lt.unitRows?.[idx]) {
      const text = (el.innerText || '').trim();
      if (col === 'unitNumber' || col === 'hours' || col === 'score') {
        const n = parseFloat(text);
        if (!Number.isNaN(n)) (lt.unitRows[idx] as unknown as Record<string, unknown>)[col] = n;
      } else {
        (lt.unitRows[idx] as unknown as Record<string, unknown>)[col] = text;
      }
    }
  });

  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-week]').forEach(el => {
    const idx = parseInt(el.dataset.vvLtWeek || '-1', 10);
    const col = el.dataset.vvLtCol;
    if (idx >= 0 && col && lt.weeklyRows?.[idx]) {
      const text = (el.innerText || '').trim();
      if (col === 'weekNumber') {
        const n = parseInt(text, 10);
        if (!Number.isNaN(n)) lt.weeklyRows[idx].weekNumber = n;
      } else {
        (lt.weeklyRows[idx] as unknown as Record<string, unknown>)[col] = text;
      }
    }
  });

  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-form]').forEach(el => {
    const idx = parseInt(el.dataset.vvLtForm || '-1', 10);
    const col = el.dataset.vvLtCol;
    if (idx >= 0 && col && lt.formativeScoringRows?.[idx]) {
      const text = (el.innerText || '').trim();
      if (col === 'order' || col === 'score') {
        const n = parseFloat(text);
        if (!Number.isNaN(n)) (lt.formativeScoringRows[idx] as unknown as Record<string, unknown>)[col] = n;
      } else {
        (lt.formativeScoringRows[idx] as unknown as Record<string, unknown>)[col] = text;
      }
    }
  });

  paperEl.querySelectorAll<HTMLElement>('[data-vv-lt-sum]').forEach(el => {
    const idx = parseInt(el.dataset.vvLtSum || '-1', 10);
    const col = el.dataset.vvLtCol;
    if (idx >= 0 && col && lt.summativeScoringRows?.[idx]) {
      const text = (el.innerText || '').trim();
      if (col === 'order' || col === 'score') {
        const n = parseFloat(text);
        if (!Number.isNaN(n)) (lt.summativeScoringRows[idx] as unknown as Record<string, unknown>)[col] = n;
      } else {
        (lt.summativeScoringRows[idx] as unknown as Record<string, unknown>)[col] = text;
      }
    }
  });
}

function buildUpdatedSummaryMeta(file: VaultFile, payload: unknown): VaultFileSummaryMeta {
  const base = { ...(file.summaryMeta || {}) };
  if (file.docType === 'lesson_plan') {
    const lp = payload as LessonPlanData;
    return {
      ...base,
      subject: lp.subject || base.subject,
      grade: lp.grade || base.grade,
      topic: lp.topic || base.topic,
    };
  }
  if (file.docType === 'long_term') {
    const lt = payload as LongTermPlanData;
    return {
      ...base,
      subject: lt.courseName || base.subject,
      grade: lt.gradeName || base.grade,
      courseCode: lt.courseCode || base.courseCode,
    };
  }
  if (isMultiRubricData(payload)) {
    return {
      ...base,
      grade: payload.gradeLevel || base.grade,
      topic: payload.lessonTopic || base.topic,
    };
  }
  const rb = payload as RubricData;
  return {
    ...base,
    topic: rb.title || base.topic,
  };
}

// ============================================================
// Main Viewer Entrypoint
// ============================================================
export async function openVaultViewer(
  fileId: string,
  onClosedOrUpdated?: () => void
): Promise<void> {
  const file = await getVaultFile(fileId);
  if (!file) {
    showVaultToast('ไม่พบไฟล์เอกสารที่เลือกในคลังข้อมูล', 'error');
    return;
  }

  // ลบ Viewer เก่าหากยังค้างอยู่
  document.getElementById('vault-viewer-overlay')?.remove();

  // Deep Clone สำหรับแก้ไขภายใน Viewer เท่านั้น (แยกขาดจาก DB และหน้าเจน)
  const workingPayload: unknown = deepClone(file.payload);
  let isDirty = false;
  const sourceMeta = VAULT_SOURCE_META[file.sourceMenuId] || VAULT_SOURCE_META.lesson_plan;

  const overlay = document.createElement('div');
  overlay.id = 'vault-viewer-overlay';
  overlay.className = 'vault-viewer-overlay';

  let paperInnerHtml = '';
  if (file.docType === 'lesson_plan') {
    paperInnerHtml = renderLessonPlanPaper(workingPayload as LessonPlanData);
  } else if (file.docType === 'rubric') {
    paperInnerHtml = renderRubricPaper(workingPayload as AnyRubricPayload);
  } else {
    paperInnerHtml = renderLongTermPaper(workingPayload as LongTermPlanData);
  }

  overlay.innerHTML = `
    <div class="vault-viewer-toolbar no-print">
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <button type="button" id="vv-btn-back" class="vault-btn vault-btn-secondary shrink-0">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
          </svg>
          <span>กลับไปคลังไฟล์</span>
        </button>

        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 class="text-sm sm:text-base font-extrabold text-slate-900 truncate max-w-[320px] sm:max-w-[420px]">
              ${escapeHtml(file.title)}
            </h2>
            <span id="vv-dirty-badge" class="hidden text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
              • มีการแก้ไขยังไม่บันทึก
            </span>
          </div>
          <div class="flex items-center gap-2 mt-0.5 flex-wrap">
            <span class="text-[11px] font-bold px-2 py-0.5 rounded-full"
                  style="background-color: ${sourceMeta.badgeBg}; color: ${sourceMeta.badgeText}; border: 1px solid ${sourceMeta.badgeBorder};">
              ${escapeHtml(file.sourceMenuLabel || sourceMeta.label)}
            </span>
            <span class="text-[11px] text-slate-500">คลิกข้อความบนกระดาษ A4 เพื่อพิมพ์แก้ไขได้โดยตรง</span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 flex-wrap">
        ${
          file.docType === 'long_term'
            ? `
          <button type="button" id="vv-btn-send-batch" class="vault-btn vault-btn-secondary" style="border-color: #C7D2FE; color: #4338CA; background: #EEF2FF;">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 6.878V6a2.25 2.25 0 0 1 2.25-2.25h7.5A2.25 2.25 0 0 1 18 6v.878m-12 0c.235-.083.487-.128.75-.128h10.5c.263 0 .515.045.75.128m-12 0A2.25 2.25 0 0 0 4.5 9v.878m13.5-3A2.25 2.25 0 0 1 19.5 9v.878m0 0a2.246 2.246 0 0 0-.75-.128H5.25c-.263 0-.515.045-.75.128m15 0A2.25 2.25 0 0 1 21 12v6a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 18v-6c0-.98.626-1.813 1.5-2.122" />
            </svg>
            <span>ส่งไปสร้างแผนทั้งเทอม (Batch)</span>
          </button>
        `
            : file.docType === 'lesson_plan'
              ? `
          <button type="button" id="vv-btn-send-rubric" class="vault-btn vault-btn-secondary" style="border-color: #DDD6FE; color: #6D28D9; background: #F5F3FF;">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" />
            </svg>
            <span>สร้างเกณฑ์รูบริกจากแผนนี้ทันที</span>
          </button>
        `
              : ''
        }
        <button type="button" id="vv-btn-save" class="vault-btn vault-btn-primary">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
          </svg>
          <span>บันทึกทับไฟล์เดิม</span>
        </button>
        <button type="button" id="vv-btn-copy-all" class="vault-btn vault-btn-secondary">
          ${COPY_ICON_SVG}
          <span>คัดลอกทั้งหมด (สำหรับ Word)</span>
        </button>
        <button type="button" id="vv-btn-print" class="vault-btn vault-btn-secondary">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z" />
          </svg>
          <span>พิมพ์ / PDF</span>
        </button>
        <button type="button" id="vv-btn-docx" class="vault-btn vault-btn-secondary" style="border-color: #93C5FD; color: #1D4ED8; background: #EFF6FF;">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
          <span>ดาวน์โหลด Word (.docx)</span>
        </button>
      </div>
    </div>

    <div class="vault-viewer-body">
      <div id="vault-viewer-paper" class="vault-viewer-paper">
        ${paperInnerHtml}
      </div>
    </div>
  `;

  const paperEl = overlay.querySelector<HTMLElement>('#vault-viewer-paper')!;
  const dirtyBadge = overlay.querySelector<HTMLElement>('#vv-dirty-badge')!;
  const backBtn = overlay.querySelector<HTMLButtonElement>('#vv-btn-back')!;
  const saveBtn = overlay.querySelector<HTMLButtonElement>('#vv-btn-save')!;
  const copyAllBtn = overlay.querySelector<HTMLButtonElement>('#vv-btn-copy-all')!;
  const printBtn = overlay.querySelector<HTMLButtonElement>('#vv-btn-print')!;
  const docxBtn = overlay.querySelector<HTMLButtonElement>('#vv-btn-docx')!;

  const setDirty = (dirty: boolean) => {
    isDirty = dirty;
    dirtyBadge.classList.toggle('hidden', !dirty);
  };

  // Track edits & sync workingPayload
  paperEl.addEventListener('input', () => {
    setDirty(true);
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
  });

  // Per-section copy delegation inside paper
  paperEl.addEventListener('click', async e => {
    const target = e.target as HTMLElement;

    // 1. Lesson Plan section copy (1-11)
    const lpBtn = target.closest<HTMLElement>('[data-vv-copy-lp-sec]');
    if (lpBtn && file.docType === 'lesson_plan') {
      syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
      const secNum = parseInt(lpBtn.dataset.vvCopyLpSec || '0', 10);
      if (secNum >= 1 && secNum <= 11) {
        const { html, text } = getSectionCopyContent(secNum, workingPayload as LessonPlanData);
        const ok = await copyRichText(html, text);
        showVaultToast(
          ok ? `คัดลอกหัวข้อที่ ${secNum} สำเร็จ (วางลง Word ได้ทันที)` : 'ไม่สามารถคัดลอกได้',
          ok ? 'success' : 'error'
        );
      }
      return;
    }

    // 2.0 Multi-Instrument Rubric single-table copy
    const mrCopyBtn = target.closest<HTMLElement>('[data-vv-copy-multi-rubric]');
    if (mrCopyBtn && file.docType === 'rubric' && isMultiRubricData(workingPayload)) {
      syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
      const tIdx = parseInt(mrCopyBtn.dataset.vvCopyMultiRubric || '-1', 10);
      const rubric = workingPayload.rubrics[tIdx];
      if (rubric) {
        const ok = await copySingleRubricTableToClipboard(rubric, workingPayload);
        showVaultToast(
          ok ? `คัดลอก "${rubric.instrumentName}" สำเร็จ` : 'ไม่สามารถคัดลอกได้',
          ok ? 'success' : 'error'
        );
      }
      return;
    }

    // 2. Legacy Rubric criterion row copy
    const rbRowBtn = target.closest<HTMLElement>('[data-vv-copy-rubric-row]');
    if (rbRowBtn && file.docType === 'rubric' && !isMultiRubricData(workingPayload)) {
      syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
      const rowIdx = parseInt(rbRowBtn.dataset.vvCopyRubricRow || '-1', 10);
      const { html, plainText } = getRubricCriterionCopyContent(workingPayload as RubricData, rowIdx);
      if (html) {
        const ok = await copyRichText(html, plainText);
        showVaultToast(
          ok ? `คัดลอกเกณฑ์ประเด็นที่ ${rowIdx + 1} สำเร็จ` : 'ไม่สามารถคัดลอกได้',
          ok ? 'success' : 'error'
        );
      }
      return;
    }

    // 3. Legacy Rubric scoring guide copy
    const rbGuideBtn = target.closest<HTMLElement>('[data-vv-copy-rubric-guide]');
    if (rbGuideBtn && file.docType === 'rubric' && !isMultiRubricData(workingPayload)) {
      syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
      const { html, plainText } = getRubricGuideCopyContent(workingPayload as RubricData);
      const ok = await copyRichText(html, plainText);
      showVaultToast(
        ok ? 'คัดลอกตารางเกณฑ์การให้คะแนนสำเร็จ' : 'ไม่สามารถคัดลอกได้',
        ok ? 'success' : 'error'
      );
      return;
    }

    // 4. Long-Term part copy (1-5)
    const ltPartBtn = target.closest<HTMLElement>('[data-vv-copy-lt-part]');
    if (ltPartBtn && file.docType === 'long_term') {
      syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
      const partNum = parseInt(ltPartBtn.dataset.vvCopyLtPart || '1', 10) as 1 | 2 | 3 | 4 | 5;
      const { html, plainText } = getLongTermSectionCopyContent(partNum, workingPayload as LongTermPlanData);
      const ok = await copyRichText(html, plainText);
      showVaultToast(
        ok ? `คัดลอกส่วนที่ ${partNum} เรียบร้อย (วางลง Word ได้ทันที)` : 'ไม่สามารถคัดลอกได้',
        ok ? 'success' : 'error'
      );
    }
  });

  const closeOverlay = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.body.style.overflow = '';
    overlay.remove();
    onClosedOrUpdated?.();
  };

  const requestClose = () => {
    if (!isDirty) {
      closeOverlay();
      return;
    }
    openConfirmDialog({
      title: 'มีการแก้ไขที่ยังไม่ได้บันทึก',
      message: 'มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการออกโดยไม่บันทึกหรือไม่?',
      confirmLabel: 'ออกโดยไม่บันทึก',
      cancelLabel: 'อยู่แก้ไขต่อ',
      danger: true,
      onConfirm: closeOverlay,
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // ปล่อยให้ confirm modal จัดการเองถ้าเปิดอยู่
      if (document.querySelector('.vault-modal-backdrop')) return;
      requestClose();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  backBtn.addEventListener('click', requestClose);

  // เชื่อมข้ามโมดูลแบบ 1 คลิก (v6.0 Phase 1)
  overlay.querySelector<HTMLButtonElement>('#vv-btn-send-batch')?.addEventListener('click', () => {
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
    void triggerSendLongTermToBatch(deepClone(workingPayload as LongTermPlanData));
  });

  overlay.querySelector<HTMLButtonElement>('#vv-btn-send-rubric')?.addEventListener('click', () => {
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
    document.removeEventListener('keydown', onKeyDown);
    void triggerSendLessonPlanToRubric(deepClone(workingPayload as LessonPlanData), file.title);
  });

  // บันทึกทับไฟล์เดิม (Isolated to eduplan_vault_db only)
  saveBtn.addEventListener('click', async () => {
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
    saveBtn.disabled = true;
    try {
      const nextMeta = buildUpdatedSummaryMeta(file, workingPayload);
      await updateVaultFilePayload(file.id, workingPayload, undefined, nextMeta);
      setDirty(false);
      showVaultToast(`บันทึกการแก้ไขทับไฟล์ "${file.title}" เรียบร้อยแล้ว`, 'success');
    } catch (err) {
      console.error('[VaultViewer] Save error:', err);
      showVaultToast('เกิดข้อผิดพลาดในการบันทึกทับไฟล์', 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  // คัดลอกทั้งหมด (สำหรับ Word)
  copyAllBtn.addEventListener('click', async () => {
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
    let ok = false;
    if (file.docType === 'lesson_plan') {
      const lp = workingPayload as LessonPlanData;
      ok = await copyRichText(buildFullPlanHtml(lp), buildFullPlanPlainText(lp));
    } else if (file.docType === 'rubric') {
      ok = await copyRubricToClipboard(workingPayload as AnyRubricPayload);
    } else {
      ok = await copyLongTermRichText(workingPayload as LongTermPlanData, paperEl);
    }
    showVaultToast(
      ok ? 'คัดลอกเอกสารทั้งหมดแล้ว สามารถวาง (Ctrl+V) ใน Microsoft Word ได้ทันที' : 'ไม่สามารถคัดลอกลง Clipboard ได้',
      ok ? 'success' : 'error'
    );
  });

  // พิมพ์ / PDF (Isolate A4 paper via body.vault-viewer-printing)
  printBtn.addEventListener('click', () => {
    const cleanupPrint = () => {
      document.body.classList.remove('vault-viewer-printing');
      window.removeEventListener('afterprint', cleanupPrint);
    };
    window.addEventListener('afterprint', cleanupPrint);
    document.body.classList.add('vault-viewer-printing');
    setTimeout(() => {
      window.print();
      // Fallback cleanup for browsers that do not fire afterprint consistently
      setTimeout(cleanupPrint, 1200);
    }, 60);
  });

  // ดาวน์โหลด Word (.docx) จากข้อมูลล่าสุดใน Viewer
  docxBtn.addEventListener('click', async () => {
    syncDomToWorkingPayload(file.docType, paperEl, workingPayload);
    docxBtn.disabled = true;
    try {
      if (file.docType === 'lesson_plan') {
        await exportToDocx(workingPayload as LessonPlanData, file.title);
      } else if (file.docType === 'rubric') {
        await exportRubricToDocx(workingPayload as AnyRubricPayload, file.title);
      } else {
        await exportLongTermToDocx(workingPayload as LongTermPlanData, file.title);
      }
      showVaultToast(`ดาวน์โหลด "${file.title}.docx" เรียบร้อยแล้ว`, 'success');
    } catch (err) {
      console.error('[VaultViewer] Export docx failed:', err);
      showVaultToast('เกิดข้อผิดพลาดในการสร้างไฟล์ Word (.docx)', 'error');
    } finally {
      docxBtn.disabled = false;
    }
  });

  document.body.style.overflow = 'hidden';
  document.body.appendChild(overlay);
}

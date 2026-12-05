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
  ShadingType,
  VerticalAlign,
  convertInchesToTwip,
} from 'docx';
import { saveAs } from 'file-saver';
import {
  formatRubricDomainsLabel,
  getRubricDomains,
  isMultiRubricData,
  type AnyRubricPayload,
  type MultiRubricData,
  type RubricData,
  type RubricInstrumentTable,
} from './types';
import { getRubricScaleInfo } from './templates';
import { copyRichText } from './exporter';
import { THAI_FONT, THAI_LANG, cleanThaiText } from './longTermExporter';

const A4_WIDTH_DXA = 11906;
const A4_HEIGHT_DXA = 16838;
const MARGIN_1_INCH_DXA = 1440; // 1 inch
const CONTENT_WIDTH_DXA = 9000; // ล็อกความกว้างไม่ให้ล้นขอบ A4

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

const singleBorderSpec = {
  style: BorderStyle.SINGLE,
  size: 1, // 0.5pt
  color: '000000',
};

const tableBorders = {
  top: singleBorderSpec,
  bottom: singleBorderSpec,
  left: singleBorderSpec,
  right: singleBorderSpec,
  insideHorizontal: singleBorderSpec,
  insideVertical: singleBorderSpec,
};

const CELL_MARGINS = {
  top: 100,
  bottom: 100,
  left: 140,
  right: 140,
};

function escapeHtml(text: unknown): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function makeThaiRun(
  text: string,
  options: { bold?: boolean; size?: number; italics?: boolean; color?: string } = {}
): TextRun {
  return new TextRun({
    text: cleanThaiText(text),
    font: THAI_FONT,
    language: THAI_LANG,
    size: options.size ?? 32, // 16pt
    bold: options.bold ?? false,
    italics: options.italics ?? false,
    color: options.color,
  });
}

function makeMultilineParagraphs(
  text: string,
  options: { bold?: boolean; alignment?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}
): Paragraph[] {
  const cleaned = cleanThaiText(text) || '-';
  const lines = cleaned.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) lines.push('-');
  return lines.map(
    line =>
      new Paragraph({
        alignment: options.alignment ?? AlignmentType.LEFT,
        spacing: { before: 40, after: 40, line: 260 },
        children: [makeThaiRun(line, { bold: options.bold ?? false, size: 32 })],
      })
  );
}

// ============================================================
// Multi-Instrument Rubric — DOCX Builders
// ============================================================

/**
 * สร้างตารางรูบริก 1 เครื่องมือการวัด (ความกว้างรวม 9,000 DXA, TableLayoutType.FIXED)
 */
export function createMultiInstrumentDocxTable(
  rubric: RubricInstrumentTable,
  scaleLabels: string[]
): Table {
  const numLevels = Math.max(1, scaleLabels.length);
  // คอลัมน์ที่ 1 ~1800–2000 DXA, ที่เหลือแบ่งเท่ากันทุกคอลัมน์ระดับคะแนน รวม 9,000 DXA เป๊ะ
  const baseLevelColWidth = Math.floor((CONTENT_WIDTH_DXA - 1900) / numLevels);
  const aspectColWidth = CONTENT_WIDTH_DXA - baseLevelColWidth * numLevels;
  const columnWidths = [aspectColWidth, ...Array(numLevels).fill(baseLevelColWidth)];

  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      new TableCell({
        width: { size: aspectColWidth, type: WidthType.DXA },
        borders: tableBorders,
        shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
        margins: CELL_MARGINS,
        verticalAlign: VerticalAlign.CENTER,
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40, line: 260 },
            children: [makeThaiRun('ประเด็นการประเมิน', { bold: true, size: 32 })],
          }),
        ],
      }),
      ...scaleLabels.map(
        lbl =>
          new TableCell({
            width: { size: baseLevelColWidth, type: WidthType.DXA },
            borders: tableBorders,
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
            margins: CELL_MARGINS,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 40, line: 260 },
                children: [makeThaiRun(lbl, { bold: true, size: 32 })],
              }),
            ],
          })
      ),
    ],
  });

  const bodyRows = (rubric.criteria || []).map(row => {
    const descCells = Array.from({ length: numLevels }, (_, idx) => {
      const descText = row.descriptors?.[idx] || '-';
      return new TableCell({
        width: { size: baseLevelColWidth, type: WidthType.DXA },
        borders: tableBorders,
        margins: CELL_MARGINS,
        verticalAlign: VerticalAlign.TOP,
        children: makeMultilineParagraphs(descText, { bold: false }),
      });
    });

    return new TableRow({
      children: [
        new TableCell({
          width: { size: aspectColWidth, type: WidthType.DXA },
          borders: tableBorders,
          margins: CELL_MARGINS,
          verticalAlign: VerticalAlign.TOP,
          children: makeMultilineParagraphs(row.aspect || '-', { bold: true }),
        }),
        ...descCells,
      ],
    });
  });

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders,
    rows: [headerRow, ...bodyRows],
  });
}

/**
 * สร้างตาราง "เกณฑ์การให้คะแนน" ไร้เส้นขอบ 3 คอลัมน์ เยื้องซ้าย (~800 DXA) ต่อท้ายใต้แต่ละตาราง
 */
export function createMultiScoringGuideDocxElements(
  scoringGuide: { score: number; label: string }[]
): (Paragraph | Table)[] {
  const GUIDE_WIDTHS = [1500, 1200, 5500]; // รวม 8,200 DXA + indent 800 = 9,000 DXA

  const heading = new Paragraph({
    alignment: AlignmentType.LEFT,
    indent: { left: 500 },
    spacing: { before: 220, after: 80, line: 260 },
    children: [makeThaiRun('เกณฑ์การให้คะแนน', { bold: true, size: 32 })],
  });

  const guideRows = scoringGuide.map(
    entry =>
      new TableRow({
        children: [
          new TableCell({
            width: { size: GUIDE_WIDTHS[0], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 30, after: 30, line: 260 },
                children: [makeThaiRun(`${entry.score} คะแนน`, { bold: false, size: 32 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: GUIDE_WIDTHS[1], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 30, after: 30, line: 260 },
                children: [makeThaiRun('หมายถึง', { bold: false, size: 32 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: GUIDE_WIDTHS[2], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 30, after: 30, line: 260 },
                children: [makeThaiRun(entry.label, { bold: true, size: 32 })],
              }),
            ],
          }),
        ],
      })
  );

  const table = new Table({
    width: { size: 8200, type: WidthType.DXA },
    indent: { size: 800, type: WidthType.DXA },
    columnWidths: GUIDE_WIDTHS,
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows: guideRows,
  });

  return [heading, table];
}

/**
 * ส่งออกไฟล์ Word (.docx) ฉบับเดียวแบบขึ้นหน้าใหม่ทุกตาราง (Page Break Per Table — ไม่ใส่ PageBreak ท้ายตารางสุดท้าย)
 */
export async function exportMultiRubricToDocx(
  data: MultiRubricData,
  customFilename?: string
): Promise<void> {
  const scaleInfo = getRubricScaleInfo(data.levelCount || 4);
  const scaleLabels =
    Array.isArray(data.scaleLabels) && data.scaleLabels.length === scaleInfo.scaleLabels.length
      ? data.scaleLabels
      : scaleInfo.scaleLabels;
  const scoringGuide =
    Array.isArray(data.scoringGuide) && data.scoringGuide.length > 0
      ? data.scoringGuide
      : scaleInfo.guideEntries;

  const docChildren: (Paragraph | Table)[] = [];

  (data.rubrics || []).forEach((rubric, index) => {
    // บรรทัดที่ 1: "เกณฑ์การประเมินการเรียนรู้" (ขึ้นหน้าใหม่เฉพาะ index > 0 — ห้ามมีหน้าเปล่าปิดท้าย)
    docChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: index > 0,
        spacing: { before: 0, after: 40, line: 260 },
        children: [makeThaiRun('เกณฑ์การประเมินการเรียนรู้', { bold: true, size: 32 })],
      })
    );

    // บรรทัดที่ 2: "{instrumentName}"
    const fallbackTitle = rubric.domainLabel || formatRubricDomainsLabel(getRubricDomains(rubric));
    docChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 180, line: 260 },
        children: [makeThaiRun(rubric.instrumentName || fallbackTitle, { bold: true, size: 32 })],
      })
    );

    // ตารางเกณฑ์รูบริก 9,000 DXA
    docChildren.push(createMultiInstrumentDocxTable(rubric, scaleLabels));

    // ส่วน "เกณฑ์การให้คะแนน" ไร้เส้นขอบต่อท้ายใต้แต่ละตาราง
    docChildren.push(...createMultiScoringGuideDocxElements(scoringGuide));
  });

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
              right: MARGIN_1_INCH_DXA,
              bottom: MARGIN_1_INCH_DXA,
              left: MARGIN_1_INCH_DXA,
            },
          },
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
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

export function createRubricDocxTable(data: RubricData): Table {
  const scaleInfo = getRubricScaleInfo(data.levelCount);
  const numLevels = scaleInfo.keys.length;

  let aspectColWidth = 2600;
  const levelColWidth = Math.floor((CONTENT_WIDTH_DXA - aspectColWidth) / numLevels);
  aspectColWidth = CONTENT_WIDTH_DXA - levelColWidth * numLevels;
  const columnWidths = [aspectColWidth, ...Array(numLevels).fill(levelColWidth)];

  const headerCells = [
    new TableCell({
      width: { size: aspectColWidth, type: WidthType.DXA },
      borders: tableBorders,
      shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
      margins: CELL_MARGINS,
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 60, after: 60, line: 260 },
          children: [makeThaiRun('ประเด็นการประเมิน', { bold: true, size: 32 })],
        }),
      ],
    }),
    ...data.scaleLabels.map(
      lbl =>
        new TableCell({
          width: { size: levelColWidth, type: WidthType.DXA },
          borders: tableBorders,
          shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 60, after: 60, line: 260 },
              children: [makeThaiRun(lbl, { bold: true, size: 32 })],
            }),
          ],
        })
    ),
  ];

  const headerRow = new TableRow({
    tableHeader: true,
    children: headerCells,
  });

  const bodyRows = (data.criteria || []).map(crit => {
    const aspectParagraphs = [
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { before: 40, after: 40, line: 260 },
        children: [makeThaiRun(crit.aspect, { bold: true, size: 32 })],
      }),
    ];

    if (crit.target) {
      aspectParagraphs.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 20, after: 40, line: 240 },
          children: [makeThaiRun(crit.target, { italics: true, size: 28 })],
        })
      );
    }

    const rowCells = [
      new TableCell({
        width: { size: aspectColWidth, type: WidthType.DXA },
        borders: tableBorders,
        margins: CELL_MARGINS,
        children: aspectParagraphs,
      }),
      ...scaleInfo.keys.map(k => {
        const descText = crit.descriptors?.[k] || '-';
        return new TableCell({
          width: { size: levelColWidth, type: WidthType.DXA },
          borders: tableBorders,
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { before: 40, after: 40, line: 260 },
              children: [makeThaiRun(descText, { bold: false, size: 32 })],
            }),
          ],
        });
      }),
    ];

    return new TableRow({ children: rowCells });
  });

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders,
    rows: [headerRow, ...bodyRows],
  });
}

export function createScoringGuideDocxTable(data: RubricData): Table {
  const scaleInfo = getRubricScaleInfo(data.levelCount);
  const GUIDE_WIDTHS = [2000, 1500, 5500];

  const titleRow = new TableRow({
    children: [
      new TableCell({
        width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
        columnSpan: 3,
        borders: noBorders,
        children: [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 140, after: 40, line: 280 },
            children: [makeThaiRun('เกณฑ์การให้คะแนน', { bold: true, size: 32 })],
          }),
        ],
      }),
    ],
  });

  const itemRows = scaleInfo.guideEntries.map(
    entry =>
      new TableRow({
        children: [
          new TableCell({
            width: { size: GUIDE_WIDTHS[0], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                indent: { left: convertInchesToTwip(0.3) },
                spacing: { before: 20, after: 20, line: 260 },
                children: [makeThaiRun(`${entry.score} คะแนน`, { size: 32 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: GUIDE_WIDTHS[1], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 260 },
                children: [makeThaiRun('หมายถึง', { size: 32 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: GUIDE_WIDTHS[2], type: WidthType.DXA },
            borders: noBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 20, after: 20, line: 260 },
                children: [makeThaiRun(entry.label, { bold: true, size: 32 })],
              }),
            ],
          }),
        ],
      })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: GUIDE_WIDTHS,
    layout: TableLayoutType.FIXED,
    borders: noBorders,
    rows: [titleRow, ...itemRows],
  });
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

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: A4_WIDTH_DXA, height: A4_HEIGHT_DXA },
            margin: {
              top: MARGIN_1_INCH_DXA,
              right: MARGIN_1_INCH_DXA,
              bottom: MARGIN_1_INCH_DXA,
              left: MARGIN_1_INCH_DXA,
            },
          },
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 240, line: 280 },
            children: [
              makeThaiRun(data.title || 'เกณฑ์การประเมินการเรียนรู้ (Rubric Assessment)', {
                bold: true,
                size: 36,
              }),
            ],
          }),
          createRubricDocxTable(data),
          new Paragraph({ spacing: { before: 120, after: 60, line: 260 }, children: [] }),
          createScoringGuideDocxTable(data),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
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

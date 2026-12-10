/**
 * EduPlan AI — Lazy-Loaded Lesson Plan DOCX Builder (v6.0 Code-Splitting)
 * โหลดไลบรารี `docx` เฉพาะตอนที่ผู้ใช้สั่งดาวน์โหลดหรือบีบอัด .docx จริงเท่านั้น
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
import type { LessonPlanData } from '../types';
import { normalizeEvaluationRows } from '../templates';
import { cleanThaiText } from '../thaiText';
import {
  SECTION_11_TAB_CONFIG,
  formatCombinedLearningObjectives,
  getHeaderDisplayValues,
} from '../exporter';
import { createThaiTextRun } from './longTermDocx';

const FONT_FAMILY = 'TH SarabunPSK';
const HEADER_DIVIDER = '……………………………………………………………………………………………………………………………………………………';

const A4_WIDTH_DXA = 11906;
const A4_HEIGHT_DXA = 16838;
const MARGIN_1_INCH_DXA = 1440;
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

function createSectionTitle(title: string): Paragraph {
  return new Paragraph({
    spacing: { before: 180, after: 80, line: 280 },
    children: [createThaiTextRun(title, { size: 32, bold: true })],
  });
}

function createBodyParagraph(text: string, options: { bold?: boolean; indent?: boolean } = {}): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: 40, line: 280 },
    indent: options.indent ? { left: convertInchesToTwip(0.4) } : undefined,
    children: [createThaiTextRun(text, { size: 32, bold: options.bold })],
  });
}

function createSection11TabParagraph(text: string, hasSecondTab = false): Paragraph {
  return new Paragraph({
    spacing: { before: 30, after: 30, line: 280 },
    indent: { left: convertInchesToTwip(SECTION_11_TAB_CONFIG.firstTabInches) },
    tabStops: hasSecondTab
      ? [{ type: TabStopType.LEFT, position: convertInchesToTwip(SECTION_11_TAB_CONFIG.secondTabInches) }]
      : undefined,
    children: [
      new TextRun({
        text,
        font: FONT_FAMILY,
        size: 32,
      }),
    ],
  });
}

function createMultiLineParagraphs(text: string, options: { indent?: boolean } = {}): Paragraph[] {
  if (!text) return [createBodyParagraph('-', options)];
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return [createBodyParagraph('-', options)];
  return lines.map(line => createBodyParagraph(line, options));
}

function createActivitiesDocxParagraphs(text: string): Paragraph[] {
  if (!text) return [createBodyParagraph('-', { indent: true })];
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return [createBodyParagraph('-', { indent: true })];

  return lines.map(line => {
    const cleanLine = line.replace(/^[\t\s#*-]+/, '').replace(/[*_]+$/, '').trim();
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

function createSignatureDocxTable(data: LessonPlanData): Table {
  const teacherName = data.teacher_name || '……………………………………………………';
  const teacherPos = data.teacher_position || 'ครูผู้ช่วย / ครู';
  const dateStr =
    data.date && data.month && data.buddhist_year
      ? `วันที่ ${data.date} / ${data.month} / ${data.buddhist_year}`
      : 'วันที่ ............ / ............ / ............';

  const SIGN_WIDTH = 4500;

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
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 80, line: 300 },
            children: [createThaiTextRun('แผนการจัดการเรียนรู้', { size: 36, bold: true })],
          }),
          createHeaderDocxTable(data),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 140, line: 240 },
            children: [createThaiTextRun(HEADER_DIVIDER, { size: 24, color: '888888' })],
          }),
          createSectionTitle('1. มาตรฐานการเรียนรู้'),
          ...createMultiLineParagraphs(data.standards, { indent: true }),
          createSectionTitle('2. ตัวชี้วัด'),
          ...createMultiLineParagraphs(data.indicators, { indent: true }),
          createSectionTitle('3. สาระสำคัญ'),
          ...createMultiLineParagraphs(data.concept, { indent: true }),
          createSectionTitle('4. จุดประสงค์การเรียนรู้'),
          ...formatCombinedLearningObjectives(data).map(line =>
            createBodyParagraph(line, { indent: true })
          ),
          createSectionTitle('5. สาระการเรียนรู้'),
          ...createMultiLineParagraphs(data.learning_content, { indent: true }),
          createSectionTitle('6. สมรรถนะสำคัญของผู้เรียน'),
          ...createMultiLineParagraphs(data.competencies, { indent: true }),
          createSectionTitle(`7. กิจกรรมการเรียนรู้ (รูปแบบการสอนแบบ ${data.teaching_model})`),
          ...createActivitiesDocxParagraphs(data.activities),
          createSectionTitle('8. สื่อและแหล่งการเรียนรู้'),
          ...createMultiLineParagraphs(data.media_resources, { indent: true }),
          createSectionTitle('9. การวัดผลประเมินผล'),
          createEvaluationDocxTable(data),
          createSectionTitle('10. กิจกรรมเสนอแนะ/งานที่มอบหมาย'),
          createBodyParagraph('1. กิจกรรมเสนอแนะ:', { bold: true }),
          ...createMultiLineParagraphs(data.suggestions, { indent: true }),
          createBodyParagraph('2. งานที่มอบหมาย:', { bold: true }),
          ...createMultiLineParagraphs(data.assignments, { indent: true }),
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
          createSignatureDocxTable(data),
        ],
      },
    ],
  });

  return await Packer.toBlob(doc);
}

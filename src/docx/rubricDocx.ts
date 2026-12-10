/**
 * EduPlan AI — Lazy-Loaded Rubric DOCX Builder (v6.0 Code-Splitting)
 * โหลดไลบรารี `docx` เฉพาะตอนสร้างไฟล์ Word (.docx) ของเกณฑ์รูบริกเท่านั้น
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
import {
  formatRubricDomainsLabel,
  getRubricDomains,
  isMultiRubricData,
  type AnyRubricPayload,
  type MultiRubricData,
  type RubricData,
  type RubricInstrumentTable,
} from '../types';
import { getRubricScaleInfo } from '../templates';
import { THAI_FONT, THAI_LANG, cleanThaiText } from '../thaiText';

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

const singleBorderSpec = {
  style: BorderStyle.SINGLE,
  size: 1,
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

function makeThaiRun(
  text: string,
  options: { bold?: boolean; size?: number; italics?: boolean; color?: string } = {}
): TextRun {
  return new TextRun({
    text: cleanThaiText(text),
    font: THAI_FONT,
    language: THAI_LANG,
    size: options.size ?? 32,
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

export function createMultiInstrumentDocxTable(
  rubric: RubricInstrumentTable,
  scaleLabels: string[]
): Table {
  const numLevels = Math.max(1, scaleLabels.length);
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

export function createMultiScoringGuideDocxElements(
  scoringGuide: { score: number; label: string }[]
): (Paragraph | Table)[] {
  const GUIDE_WIDTHS = [1500, 1200, 5500];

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

export async function buildMultiRubricDocxBlob(data: MultiRubricData): Promise<Blob> {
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
    docChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: index > 0,
        spacing: { before: 0, after: 40, line: 260 },
        children: [makeThaiRun('เกณฑ์การประเมินการเรียนรู้', { bold: true, size: 32 })],
      })
    );

    const fallbackTitle = rubric.domainLabel || formatRubricDomainsLabel(getRubricDomains(rubric));
    docChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 180, line: 260 },
        children: [makeThaiRun(rubric.instrumentName || fallbackTitle, { bold: true, size: 32 })],
      })
    );

    docChildren.push(createMultiInstrumentDocxTable(rubric, scaleLabels));
    docChildren.push(...createMultiScoringGuideDocxElements(scoringGuide));
  });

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
        children: docChildren,
      },
    ],
  });

  return await Packer.toBlob(doc);
}

function createRubricDocxTable(data: RubricData): Table {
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

function createScoringGuideDocxTable(data: RubricData): Table {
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

export async function buildRubricDocxBlob(data: AnyRubricPayload): Promise<Blob> {
  if (isMultiRubricData(data)) {
    return await buildMultiRubricDocxBlob(data);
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

  return await Packer.toBlob(doc);
}

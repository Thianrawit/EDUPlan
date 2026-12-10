/**
 * EduPlan AI — Lazy-Loaded Long-Term Plan DOCX Builder (v6.0 Code-Splitting)
 * โหลดไลบรารี `docx` เฉพาะตอนสร้างเอกสาร Word (.docx) ของโครงการระยะยาว 5 ส่วน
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
  ShadingType,
} from 'docx';
import type { LongTermPlanData } from '../types';
import { THAI_FONT, THAI_LANG, cleanThaiText } from '../thaiText';

type AlignmentValue = (typeof AlignmentType)[keyof typeof AlignmentType];

const A4_WIDTH_DXA = 11906;
const A4_HEIGHT_DXA = 16838;
const MARGIN_1_INCH_DXA = 1440;
const CONTENT_WIDTH_DXA = 9000;

const borderNone = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const tableNoBorders = {
  top: borderNone,
  bottom: borderNone,
  left: borderNone,
  right: borderNone,
  insideHorizontal: borderNone,
  insideVertical: borderNone,
};

const borderSingle = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: '000000',
};

const tableBordersAll = {
  top: borderSingle,
  bottom: borderSingle,
  left: borderSingle,
  right: borderSingle,
  insideHorizontal: borderSingle,
  insideVertical: borderSingle,
};

export function createThaiTextRun(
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

function createParagraph(
  text: string,
  options: {
    bold?: boolean;
    size?: number;
    alignment?: AlignmentValue;
    spacingBefore?: number;
    spacingAfter?: number;
    line?: number;
    indentLeftInches?: number;
  } = {}
): Paragraph {
  return new Paragraph({
    alignment: options.alignment ?? AlignmentType.LEFT,
    spacing: {
      before: options.spacingBefore ?? 60,
      after: options.spacingAfter ?? 60,
      line: options.line ?? 280,
    },
    indent: options.indentLeftInches ? { left: convertInchesToTwip(options.indentLeftInches) } : undefined,
    children: [
      createThaiTextRun(text, {
        bold: options.bold ?? false,
        size: options.size ?? 32,
      }),
    ],
  });
}

function createHeaderTable(
  left1: string, right1: string,
  left2: string, right2: string,
  left3: string, right3: string
): Table {
  const rowData = [
    [left1, right1],
    [left2, right2],
    [left3, right3],
  ];

  const tableRows = rowData.map(([left, right]) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 5400, type: WidthType.DXA },
          borders: tableNoBorders,
          children: [
            createParagraph(left, { bold: false, size: 32, spacingBefore: 20, spacingAfter: 20 }),
          ],
        }),
        new TableCell({
          width: { size: 3600, type: WidthType.DXA },
          borders: tableNoBorders,
          children: [
            createParagraph(right, { bold: false, size: 32, alignment: AlignmentType.RIGHT, spacingBefore: 20, spacingAfter: 20 }),
          ],
        }),
      ],
    })
  );

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: tableNoBorders,
    rows: tableRows,
  });
}

function makeCell(
  text: string,
  width: number,
  options: {
    bold?: boolean;
    align?: AlignmentValue;
    shading?: string;
    span?: number;
  } = {}
): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    columnSpan: options.span,
    borders: tableBordersAll,
    shading: options.shading ? { fill: options.shading, type: ShadingType.CLEAR } : undefined,
    children: [
      createParagraph(text, {
        bold: options.bold ?? false,
        size: 32,
        alignment: options.align ?? AlignmentType.LEFT,
        spacingBefore: 40,
        spacingAfter: 40,
      }),
    ],
  });
}

export async function buildLongTermDocxBlob(data: LongTermPlanData): Promise<Blob> {
  const docElements: (Paragraph | Table)[] = [];

  // ส่วนที่ 1: คำอธิบายรายวิชา
  docElements.push(
    createParagraph('คำอธิบายรายวิชา', {
      bold: true,
      size: 36,
      alignment: AlignmentType.CENTER,
      spacingBefore: 120,
      spacingAfter: 120,
    })
  );

  docElements.push(
    createHeaderTable(
      `กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName}`,
      `รหัสวิชา ${data.courseCode}`,
      `ชั้น${data.gradeName}`,
      `จำนวน ${data.totalHours} ชั่วโมง`,
      `ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear}`,
      `จำนวน ${data.totalCredits} หน่วยกิต`
    )
  );

  docElements.push(new Paragraph({ spacing: { before: 80, after: 40 } }));

  docElements.push(
    createParagraph(data.courseDescriptionPara1, {
      size: 32,
      indentLeftInches: 0.5,
      spacingBefore: 60,
      spacingAfter: 60,
    })
  );

  docElements.push(
    createParagraph(data.courseDescriptionPara2, {
      size: 32,
      indentLeftInches: 0.5,
      spacingBefore: 60,
      spacingAfter: 100,
    })
  );

  docElements.push(createParagraph('ตัวชี้วัด', { bold: true, size: 32, spacingBefore: 100, spacingAfter: 40 }));
  if (data.indicatorsList && data.indicatorsList.length > 0) {
    data.indicatorsList.forEach(ind => {
      docElements.push(
        createParagraph(ind, {
          size: 32,
          indentLeftInches: 0.5,
          spacingBefore: 30,
          spacingAfter: 30,
        })
      );
    });
  }
  docElements.push(
    createParagraph(`รวม ${data.totalIndicatorsCount || data.indicatorsList?.length || 0} ตัวชี้วัด`, {
      bold: true,
      size: 32,
      spacingBefore: 60,
      spacingAfter: 100,
    })
  );

  docElements.push(createParagraph('จุดประสงค์ด้านการเรียนรู้', { bold: true, size: 32, spacingBefore: 80, spacingAfter: 40 }));

  docElements.push(createParagraph('ด้านความรู้ (K)', { bold: true, size: 32, spacingBefore: 40, spacingAfter: 20 }));
  (data.kObjective || '').split('\n').filter(Boolean).forEach(line => {
    docElements.push(createParagraph(line, { size: 32, indentLeftInches: 0.3, spacingBefore: 20, spacingAfter: 20 }));
  });

  docElements.push(createParagraph('ทักษะกระบวนการ (P)', { bold: true, size: 32, spacingBefore: 40, spacingAfter: 20 }));
  (data.pObjective || '').split('\n').filter(Boolean).forEach(line => {
    docElements.push(createParagraph(line, { size: 32, indentLeftInches: 0.3, spacingBefore: 20, spacingAfter: 20 }));
  });

  docElements.push(createParagraph('ด้านคุณลักษณะ (A)', { bold: true, size: 32, spacingBefore: 40, spacingAfter: 20 }));
  (data.aObjective || '').split('\n').filter(Boolean).forEach(line => {
    docElements.push(createParagraph(line, { size: 32, indentLeftInches: 0.3, spacingBefore: 20, spacingAfter: 20 }));
  });

  docElements.push(new Paragraph({ pageBreakBefore: true }));

  // ส่วนที่ 2: โครงการจัดการเรียนรู้ระยะยาว (ตาราง 6 คอลัมน์)
  docElements.push(
    createParagraph('โครงการจัดการเรียนรู้ระยะยาว', {
      bold: true,
      size: 36,
      alignment: AlignmentType.CENTER,
      spacingBefore: 120,
      spacingAfter: 120,
    })
  );

  docElements.push(
    createHeaderTable(
      `กลุ่มสาระการเรียนรู้${data.subjectGroupName} รายวิชา${data.courseName}`,
      `รหัสวิชา ${data.courseCode}`,
      `ชั้น${data.gradeName} ภาคเรียนที่ ${data.semester} ปีการศึกษา ${data.academicYear}`,
      `จำนวน ${data.totalHours} ชั่วโมง`,
      `ผู้สอน ${data.teacherName}`,
      `จำนวน ${data.totalCredits} หน่วยกิต`
    )
  );

  docElements.push(new Paragraph({ spacing: { before: 80, after: 60 } }));

  const unitTableRows: TableRow[] = [];

  unitTableRows.push(
    new TableRow({
      tableHeader: true,
      children: [
        makeCell('หน่วยที่', 800, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('ชื่อหน่วยการเรียนรู้', 2200, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('สาระสำคัญ / สาระการเรียนรู้', 2800, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('มาตรฐาน / ตัวชี้วัด', 1800, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('เวลา (ชม.)', 700, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('คะแนน', 700, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
      ],
    })
  );

  unitTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
          columnSpan: 6,
          borders: tableBordersAll,
          children: [
            createParagraph('ปฐมนิเทศ', {
              bold: true,
              size: 32,
              alignment: AlignmentType.CENTER,
              spacingBefore: 60,
              spacingAfter: 60,
            }),
          ],
        }),
      ],
    })
  );

  (data.unitRows || []).forEach(u => {
    unitTableRows.push(
      new TableRow({
        children: [
          makeCell(String(u.unitNumber), 800, { align: AlignmentType.CENTER }),
          makeCell(u.unitTitle, 2200),
          makeCell(u.coreConcept, 2800),
          makeCell(u.indicators, 1800),
          makeCell(String(u.hours), 700, { align: AlignmentType.CENTER }),
          makeCell(String(u.score), 700, { align: AlignmentType.CENTER }),
        ],
      })
    );
  });

  unitTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 8300, type: WidthType.DXA },
          columnSpan: 5,
          borders: tableBordersAll,
          children: [
            createParagraph('การเข้าชั้นเรียน การแต่งกาย จิตพิสัย และความร่วมมือ', {
              bold: false,
              size: 32,
              spacingBefore: 60,
              spacingAfter: 60,
            }),
          ],
        }),
        makeCell(String(data.affectiveScore ?? 10), 700, { align: AlignmentType.CENTER }),
      ],
    })
  );

  unitTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 7600, type: WidthType.DXA },
          columnSpan: 4,
          borders: tableBordersAll,
          children: [
            createParagraph('สอบปลายภาค', {
              bold: false,
              size: 32,
              spacingBefore: 60,
              spacingAfter: 60,
            }),
          ],
        }),
        makeCell(String(data.finalExamHours ?? 2), 700, { align: AlignmentType.CENTER }),
        makeCell(String(data.finalExamScore ?? 20), 700, { align: AlignmentType.CENTER }),
      ],
    })
  );

  unitTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 7600, type: WidthType.DXA },
          columnSpan: 4,
          borders: tableBordersAll,
          children: [
            createParagraph('รวม', {
              bold: true,
              size: 32,
              alignment: AlignmentType.CENTER,
              spacingBefore: 60,
              spacingAfter: 60,
            }),
          ],
        }),
        makeCell(String(data.totalHours), 700, { bold: true, align: AlignmentType.CENTER }),
        makeCell('100', 700, { bold: true, align: AlignmentType.CENTER }),
      ],
    })
  );

  docElements.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: tableBordersAll,
      rows: unitTableRows,
    })
  );

  docElements.push(new Paragraph({ pageBreakBefore: true }));

  // ส่วนที่ 3: ตารางแผนการจัดการเรียนรู้รายสัปดาห์ (8 คอลัมน์)
  docElements.push(
    createParagraph('ตารางแผนการจัดการเรียนรู้รายสัปดาห์', {
      bold: true,
      size: 36,
      alignment: AlignmentType.CENTER,
      spacingBefore: 120,
      spacingAfter: 120,
    })
  );

  const weeklyTableRows: TableRow[] = [];

  weeklyTableRows.push(
    new TableRow({
      tableHeader: true,
      children: [
        makeCell('สัปดาห์ที่', 700, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('ตัวชี้วัด', 1100, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('หน่วยการเรียนรู้/เรื่อง', 1300, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('จุดประสงค์การเรียนรู้', 1200, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('หัวข้อ/สาระสำคัญ', 1400, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('วิธีจัดการเรียนรู้', 1200, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('สื่อ/แหล่งเรียนรู้', 1000, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('การวัดและการประเมินผล', 1100, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
      ],
    })
  );

  (data.weeklyRows || []).forEach(w => {
    if (w.planGroupTitle && w.planGroupTitle.trim()) {
      weeklyTableRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
              columnSpan: 8,
              borders: tableBordersAll,
              shading: { fill: 'F1F5F9', type: ShadingType.CLEAR },
              children: [
                createParagraph(w.planGroupTitle, {
                  bold: true,
                  size: 32,
                  spacingBefore: 50,
                  spacingAfter: 50,
                }),
              ],
            }),
          ],
        })
      );
    }

    weeklyTableRows.push(
      new TableRow({
        children: [
          makeCell(String(w.weekNumber), 700, { align: AlignmentType.CENTER }),
          makeCell(w.indicators || '-', 1100),
          makeCell(w.unitAndTopic, 1300),
          makeCell(w.objectives, 1200),
          makeCell(w.coreContent, 1400),
          makeCell(w.teachingMethod, 1200),
          makeCell(w.mediaResources, 1000),
          makeCell(w.assessment, 1100),
        ],
      })
    );
  });

  docElements.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: tableBordersAll,
      rows: weeklyTableRows,
    })
  );

  docElements.push(new Paragraph({ pageBreakBefore: true }));

  // ส่วนที่ 4: ตารางวิธีจัดเก็บคะแนน (3 คอลัมน์)
  docElements.push(
    createParagraph('ตารางวิธีจัดเก็บคะแนน', {
      bold: true,
      size: 36,
      alignment: AlignmentType.CENTER,
      spacingBefore: 120,
      spacingAfter: 120,
    })
  );

  const scoringTableRows: TableRow[] = [];

  scoringTableRows.push(
    new TableRow({
      tableHeader: true,
      children: [
        makeCell('ลำดับที่', 1000, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('วิธีจัดเก็บคะแนน', 6500, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('คะแนน', 1500, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
      ],
    })
  );

  scoringTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
          columnSpan: 3,
          borders: tableBordersAll,
          shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
          children: [
            createParagraph(`คะแนนระหว่างเรียน (${data.formativeScoreTotal || 80} คะแนน)`, {
              bold: true,
              size: 32,
              spacingBefore: 50,
              spacingAfter: 50,
            }),
          ],
        }),
      ],
    })
  );

  (data.formativeScoringRows || []).forEach(r => {
    scoringTableRows.push(
      new TableRow({
        children: [
          makeCell(String(r.order), 1000, { align: AlignmentType.CENTER }),
          makeCell(r.methodDescription, 6500),
          makeCell(String(r.score), 1500, { align: AlignmentType.CENTER }),
        ],
      })
    );
  });

  scoringTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
          columnSpan: 3,
          borders: tableBordersAll,
          shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
          children: [
            createParagraph(`คะแนนสอบปลายภาค (${data.summativeScoreTotal || 20} คะแนน)`, {
              bold: true,
              size: 32,
              spacingBefore: 50,
              spacingAfter: 50,
            }),
          ],
        }),
      ],
    })
  );

  (data.summativeScoringRows || []).forEach(r => {
    scoringTableRows.push(
      new TableRow({
        children: [
          makeCell(String(r.order), 1000, { align: AlignmentType.CENTER }),
          makeCell(r.methodDescription, 6500),
          makeCell(String(r.score), 1500, { align: AlignmentType.CENTER }),
        ],
      })
    );
  });

  scoringTableRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 7500, type: WidthType.DXA },
          columnSpan: 2,
          borders: tableBordersAll,
          children: [
            createParagraph('รวม', {
              bold: true,
              size: 32,
              alignment: AlignmentType.CENTER,
              spacingBefore: 60,
              spacingAfter: 60,
            }),
          ],
        }),
        makeCell('100', 1500, { bold: true, align: AlignmentType.CENTER }),
      ],
    })
  );

  docElements.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: tableBordersAll,
      rows: scoringTableRows,
    })
  );

  docElements.push(new Paragraph({ spacing: { before: 140, after: 80 } }));

  // ส่วนที่ 5: ตารางเกณฑ์การตัดสินผลการเรียน
  docElements.push(
    createParagraph('เกณฑ์การตัดสินผลการเรียน', {
      bold: true,
      size: 32,
      spacingBefore: 100,
      spacingAfter: 60,
    })
  );

  const gradeCriteria = [
    { grade: '4', score: '80 ขึ้นไป' },
    { grade: '3.5', score: '75 - 79' },
    { grade: '3', score: '70 - 74' },
    { grade: '2.5', score: '65 - 69' },
    { grade: '2', score: '60 - 64' },
    { grade: '1.5', score: '55 - 59' },
    { grade: '1', score: '50 - 54' },
    { grade: '0', score: 'ต่ำกว่า 50' },
    { grade: 'ร', score: 'ส่งงานไม่ครบ / ยังไม่ตัดสินผลการเรียน' },
    { grade: 'มส', score: 'มีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด' },
  ];

  const gradeTableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: [
        makeCell('เกรด', 3000, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
        makeCell('ช่วงคะแนน', 6000, { bold: true, align: AlignmentType.CENTER, shading: 'F8FAFC' }),
      ],
    }),
  ];

  gradeCriteria.forEach(g => {
    gradeTableRows.push(
      new TableRow({
        children: [
          makeCell(g.grade, 3000, { bold: g.grade === '4' || g.grade === '0', align: AlignmentType.CENTER }),
          makeCell(g.score, 6000, { align: AlignmentType.CENTER }),
        ],
      })
    );
  });

  docElements.push(
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: tableBordersAll,
      rows: gradeTableRows,
    })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: A4_WIDTH_DXA, height: A4_HEIGHT_DXA },
            margin: {
              top: MARGIN_1_INCH_DXA,
              bottom: MARGIN_1_INCH_DXA,
              left: MARGIN_1_INCH_DXA,
              right: MARGIN_1_INCH_DXA,
            },
          },
        },
        children: docElements,
      },
    ],
  });

  return await Packer.toBlob(doc);
}

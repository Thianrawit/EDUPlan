/**
 * EduPlan AI — Lightweight Thai Typography Constants & Sanitizer
 * (Zero heavy dependencies so HTML/Preview/Clipboard modules stay in initial bundle without pulling in docx)
 */

export const THAI_FONT = {
  name: 'TH SarabunPSK',
  cs: 'TH SarabunPSK',
  ascii: 'TH SarabunPSK',
  hAnsi: 'TH SarabunPSK',
  eastAsia: 'TH SarabunPSK',
};

export const THAI_LANG = {
  value: 'th-TH',
  bidi: 'th-TH',
  eastAsia: 'th-TH',
};

/**
 * ทำความสะอาดข้อความภาษาไทย ป้องกันปัญหาวรรณยุกต์ลอยและคำฉีกขาด
 */
export function cleanThaiText(text: string): string {
  if (!text) return '';
  return String(text)
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // ลบ Zero-Width Spaces
    .trim();
}

# PROMPT: EduPlan AI v6.0 Upgrade Plan (4 Phases)

> **เป้าหมาย:** อัปเกรดระบบ EduPlan AI Suite ครอบคลุม 4 เฟสหลัก ได้แก่ (1) เชื่อมข้ามโมดูลแบบ 1 คลิก, (2) อัปเกรด Local Document Vault (Export โฟลเดอร์เป็น `.zip` + ระบบเรียงลำดับ/กรอง), (3) Code-Splitting + PWA, และ (4) ระบบตัดเกรดอัตโนมัติ ปพ.5 / แจ้งเตือนเสี่ยง มส / ปุ่มลูกตาซ่อนคะแนน ใน EduPlan Class
> **การทำงาน:** ทำงานแบบ Token-Saving (แก้ไขเฉพาะจุดที่เกี่ยวข้อง รัน `npm.cmd run build` ตรวจผ่านทุกเฟส และบันทึกสรุปลง `ReviewIDE.md` เมื่อจบงาน)

---

## กฎเหล็กส่วนกลาง (GLOBAL RULES — บังคับใช้ทุกเฟส)

1. **STEP 0 — ตรวจสอบโค้ดจริงก่อนแก้ไขทุกครั้ง:** อ่านไฟล์ต้นทางที่เกี่ยวข้องในโปรเจกต์ก่อนเขียนโค้ดเพื่อใช้ชื่อ Interface, Function, DOM ID และ Dexie Schema ที่ตรงกับโค้ดปัจจุบัน 100%
2. **ห้ามใช้ Emoji โดยเด็ดขาด (ZERO EMOJI POLICY):** ห้ามใส่ Unicode Emoji ในปุ่ม, ป้ายสถานะ, หัวข้อ, เมนู, Toast, Modal, คอมเมนต์ UI หรือเอกสารที่แสดงบนหน้าจอ ให้ใช้ **Vector / Inline SVG Icon** (สไตล์ Lucide stroke `width/height`, `stroke="currentColor"`, `stroke-width="2"`) เท่านั้น
3. **ห้ามแตะต้องไฟล์ล็อกและไม่ทำลายข้อมูลเดิม:**
   - ห้ามแก้ไข `public/data/curriculum.json`, `public/templates/Template_EDUPlan.docx`, `worker/worker.js`
   - คงความเข้ากันได้ย้อนหลัง (Backward Compatibility) ของข้อมูลเก่าใน `eduplan_vault_db`, `eduplan_batch_structure_db`, และ `eduplan_classroom` ห้ามล้างข้อมูลผู้ใช้เดิม
4. **มาตรฐาน Design System & Security:**
   - ฟอนต์ UI: `'Sarabun', sans-serif`, เอกสาร A4/Word/Excel: `TH SarabunPSK`
   - ชุดสีเดิม: Canvas `#F8FAFC`, Card `#FFFFFF`, Border `#E2E8F0`, Primary `#2563EB` (Hover `#1D4ED8`), Radius ปุ่ม/Input `8.5px`, การ์ด/Modal `20px`
   - ป้องกัน XSS ด้วย `escapeHtml()` ทุกจุดที่เรนเดอร์ข้อมูลผู้ใช้, ใช้ `valueInputOption: 'RAW'` เมื่อเขียน Google Sheets, และทำความสะอาดชื่อไฟล์ก่อนใส่ใน `.zip`

---

## PHASE 1: เชื่อมการทำงานข้ามโมดูลแบบ 1 คลิก (Zero-Reupload Pipeline)

สร้างโมดูลกลาง `src/pipelineBridge.ts` สำหรับแปลงข้อมูล JSON ข้ามโมดูลโดยตรงแบบ **0 Token** โดยไม่ต้องดาวน์โหลด `.docx` แล้วอัปโหลดกลับเข้าไปใหม่

### 1.1 โครงการระยะยาว (5 ส่วน) -> สร้างแผนทั้งเทอม (Batch)

- **ตัวแปลงข้อมูล (`convertLongTermPlanToBatchJob`):**
  - รับ `LongTermPlanData` (อ้างอิงโครงสร้างจริงจาก `src/types.ts` / `src/longTermModule.ts`) แปลงเป็น `CourseStructureBatchJob` และ `ExtractedPlanItem[]` ที่เข้ากันได้กับ `src/batchQueue.ts` และ `src/batchStructureView.ts` 100%
  - ดึงข้อมูลหัวรายวิชา (`courseCode`, `courseName`, `subjectGroup`, `grade`, `semester`, `academicYear`, `teacherName`, `school`) มาเติมค่าเริ่มต้นให้ครบ
  - สร้างตารางจับคู่ `unitHours` จากส่วนที่ 2 (ตารางโครงสร้างหน่วย 6 คอลัมน์) โดยข้ามแถวที่ไม่ใช่หน่วย (`ปฐมนิเทศ`, `การเข้าชั้นเรียน`, `จิตพิสัย`, `สอบกลางภาค`, `สอบปลายภาค`, `รวม`) และล็อก `unitHours = "......"` สำหรับแผนพิเศษ
  - อ่านส่วนที่ 3 (ตารางแผนรายสัปดาห์ 8 คอลัมน์) ยุบรวมแผนที่มี `(ต่อ)` ข้ามสัปดาห์ บวกจำนวนชั่วโมงต่อแผนอัตโนมัติ และเติมตัวชี้วัด, K/P/A แยก 3 ช่อง, สาระสำคัญ, วิธีสอน, สื่อ และการวัดผลให้ครบ
- **จุดวางปุ่ม **"ส่งไปสร้างแผนทั้งเทอม (Batch)"** (พร้อม Vector SVG Icon):**
  1. แถบเครื่องมือหน้าพรีวิว A4 ของโมดูลโครงการระยะยาว (`index.html` / `src/longTermModule.ts`)
  2. แถบเครื่องมือหน้าเปิดดูไฟล์ใน Local Document Vault (`src/vault/vaultViewer.ts`) เฉพาะเมื่อ `file.docType === 'long_term'`
- **พฤติกรรมเมื่อคลิก:**
  - ซิงก์ข้อความล่าสุดที่ครูแก้สดบน `contenteditable` ก่อนแปลง
  - ตรวจสอบสิทธิ์ BYOK ผ่าน `getByokConfig()` จาก `src/gemini.ts`:
    - หากยังไม่ได้ตั้งค่า/เปิดใช้ BYOK: เปิด Gatekeeper / Settings Modal ตามมาตรฐานเดิมของโหมด Batch โดยไม่ทำให้หน้าโครงการระยะยาวเดิมหาย
    - หากพร้อมใช้งาน: ปิด Vault Viewer (ถ้าเปิดอยู่), บันทึก Job ลง `eduplan_batch_structure_db`, สลับหน้าไปยัง `#batch-structure-view` และแสดงรายการแผนพร้อมตรวจสอบ/กดเจนทันที พร้อม Toast แจ้งผล

### 1.2 แผนการสอน 11 หัวข้อ / คลังไฟล์ (Vault) -> สร้างเกณฑ์รูบริกทันที

- **ตัวแปลงข้อมูล (`buildRubricContextFromLessonPlan`):**
  - รับ `LessonPlanData` แล้วแปลงเป็นโครงสร้างข้อมูลบริบท (Context) เดียวกับที่ `extractRubricContextFromDocxHtml` ส่งให้โมดูล Multi-Rubric (ดึงตารางข้อ 9 การวัดผลประเมินผล 3 แถว K/P/A เป็น `source: 'section_9'`, ดึงข้อ 4 จุดประสงค์ `(K)/(P)/(A)`, ชื่อเรื่อง, รายวิชา, ระดับชั้น, หน่วยการเรียนรู้)
- **จุดวางปุ่ม **"สร้างเกณฑ์รูบริกจากแผนนี้ทันที"** (พร้อม Vector SVG Icon):**
  1. แถบเครื่องมือหน้าพรีวิว A4 ของแผนการสอน 11 หัวข้อ (`index.html` / `src/main.ts`)
  2. แถบเครื่องมือหน้าเปิดดูไฟล์ใน Local Document Vault (`src/vault/vaultViewer.ts`) เฉพาะเมื่อ `file.docType === 'lesson_plan'`
  3. เมนูคลิกขวา / ปุ่ม `⋮` บนการ์ดไฟล์ใน Vault (`src/vault/contextMenu.ts`) เฉพาะเมื่อ `file.docType === 'lesson_plan'`
- **พฤติกรรมเมื่อคลิก:**
  - ปิด Vault Viewer (ถ้าเปิดอยู่) และสลับไปยังหน้าโมดูลสร้างเกณฑ์รูบริกสกอร์
  - โหลดบริบทแผนการสอนมารอไว้ใน State ของหน้ารูบริกทันที พร้อมแสดงการ์ดสถานะ _"นำเข้าจากแผน: [ชื่อเรื่อง] (พร้อมสร้างเกณฑ์รูบริก)"_ แทนช่องอัปโหลด `.docx` (และมีปุ่ม `เปลี่ยนเป็นอัปโหลดไฟล์ .docx` เผื่อครูต้องการสลับกลับ)
  - **ห้ามยิง Gemini API อัตโนมัติทันทีที่สลับหน้า** ให้ครูเลือกระดับคุณภาพ (3 / 4 / 5 ระดับ) แล้วกดปุ่ม "สร้างเกณฑ์รูบริก" ด้วยตนเอง

---

## PHASE 2: อัปเกรด Local Document Vault (Export โฟลเดอร์เป็น `.zip` + เรียงลำดับ/กรอง)

### 2.1 ดาวน์โหลดยกโฟลเดอร์เป็น `.zip` (Recursive Subfolders)

- **แยกฟังก์ชันสร้าง `.docx` เป็น `Blob` ให้เรียกซ้ำได้โดยไม่ซ้ำซ้อน:**
  - ตรวจสอบ/ส่งออกฟังก์ชันคืน `Promise<Blob>` ใน `src/exporter.ts` (`buildLessonPlanDocxBlob`), `src/rubricExporter.ts` (`buildRubricDocxBlob` รองรับทั้ง `MultiRubricData` และ `RubricData` รุ่นเก่า), และ `src/longTermExporter.ts` (`buildLongTermDocxBlob`)
- **สร้าง `src/vault/vaultZipExporter.ts`:**
  - ใช้ `pizzip` และ `file-saver` ที่มีอยู่ในโปรเจกต์
  - เขียนฟังก์ชัน `exportVaultFolderAsZip(folderId: string)`:
    - ไล่เก็บไฟล์ทั้งหมดใน `folderId` และ **โฟลเดอร์ย่อยทุกชั้นข้างใน** แบบ Recursive
    - หากไม่มีไฟล์เลย ให้แสดง Toast แจ้งเตือน _"โฟลเดอร์นี้ยังไม่มีไฟล์สำหรับดาวน์โหลด"_ และยกเลิกโดยไม่สร้าง `.zip` เปล่า
    - แสดง Progress Overlay / Toast ระหว่างประมวลผล (`กำลังจัดเตรียมเอกสาร (X / Y ไฟล์)...`)
    - แปลงเอกสารแต่ละไฟล์เป็น `.docx` ตาม `docType` แล้วใส่ลง `PizZip` โดย **คงโครงสร้างโฟลเดอร์ย่อยเดิมไว้ใน `.zip`**
    - ทำความสะอาดชื่อไฟล์/โฟลเดอร์ (ตัดอักขระต้องห้าม `/ \ : * ? " < > |`) และต่อท้าย `(2)`, `(3)` อัตโนมัติหากมีไฟล์ชื่อซ้ำในโฟลเดอร์เดียวกัน
    - สั่งดาวน์โหลดชื่อ `${sanitizeName(folder.name)}_EduPlan.zip`
- **จุดวางคำสั่ง (ใช้ Vector SVG Icon):**
  - เพิ่มรายการ **`ดาวน์โหลดโฟลเดอร์ (.zip)`** ในเมนูคลิกขวา / ปุ่ม `⋮` ของการ์ดโฟลเดอร์ (`src/vault/contextMenu.ts`)
  - เพิ่มปุ่ม **`ดาวน์โหลดโฟลเดอร์นี้ (.zip)`** บนแถบ Toolbar ของ Vault เมื่อผู้ใช้กำลังเปิดอยู่ภายในโฟลเดอร์ย่อย

### 2.2 ระบบเรียงลำดับและกรองในหน้าการจัดเก็บข้อมูล (`src/vault/vaultView.ts`)

- เพิ่มชุดควบคุม **เรียงลำดับ (Sort Dropdown)** พร้อม Vector SVG Icon บนแถบ Toolbar ของ `#vault-view` (ทำงานร่วมกับช่องค้นหา Search และปุ่มกรองเมนูต้นทาง 5 ปุ่มเดิมได้พร้อมกัน):
  1. `แก้ไขล่าสุด (ใหม่ -> เก่า)` (`updated_desc` — ค่าเริ่มต้น)
  2. `วันที่สร้าง (ใหม่ -> เก่า)` (`created_desc`)
  3. `วันที่สร้าง (เก่า -> ใหม่)` (`created_asc`)
  4. `ชื่อ (ก-ฮ / A-Z)` (`name_asc` — ใช้ `localeCompare(b, 'th', { numeric: true, sensitivity: 'base' })`)
  5. `ชื่อ (ฮ-ก / Z-A)` (`name_desc`)
  6. `ประเภทเมนูต้นทาง` (`source_asc`)
- ใช้เกณฑ์การเรียงที่เลือกกับทั้งโฟลเดอร์และไฟล์ (โดยยังคงแสดงกลุ่มโฟลเดอร์นำหน้ากลุ่มไฟล์ตามมาตรฐาน File Explorer)
- บันทึกค่าการเรียงล่าสุดไว้ใน `localStorage` (`eduplan_vault_sort`) เพื่อจำค่าเดิมเมื่อกลับมาเปิดคลังอีกครั้ง

---

## PHASE 3: Code-Splitting (Lazy Import) + PWA (Offline Installable App)

### 3.1 Code-Splitting & Lazy Import (`vite.config.ts` และไฟล์ Exporter/Parser)

- เปลี่ยนการ Import ไลบรารีขนาดใหญ่ (`docx`, `mammoth`, `exceljs`, `pizzip`, `file-saver`) ใน `src/exporter.ts`, `src/rubricExporter.ts`, `src/longTermExporter.ts`, `src/structureParser.ts`, `src/batchExporter.ts`, `src/vault/vaultZipExporter.ts`, และ `src/classroom/excelService.ts` ให้เป็น **Dynamic Import (`await import(...)`)** เฉพาะตอนที่ผู้ใช้กดใช้งานฟังก์ชันสร้าง/อ่านไฟล์จริง (ห้ามโหลดไลบรารีเหล่านี้ใน Initial Bundle ของหน้าแรก)
- ตั้งค่า `build.rollupOptions.output.manualChunks` ใน `vite.config.ts` แยก Vendor Chunks อย่างเป็นระบบ (`vendor-docx`, `vendor-mammoth`, `vendor-exceljs`, `vendor-zip`, `vendor-dexie`) เพื่อลดขนาด `main.js` และ `classroom.js` ตอนโหลดครั้งแรก

### 3.2 รองรับ PWA เต็มรูปแบบ (GitHub Pages Relative Path `./`)

- ติดตั้งและตั้งค่า `vite-plugin-pwa` (หรือเขียน `public/manifest.webmanifest` + Workbox Service Worker ที่รองรับ Multi-Page `index.html` + `classroom.html` บน `base: './'`):
  - **Web App Manifest:**
    - `name`: `"EduPlan AI Suite"` / `short_name`: `"EduPlan AI"`
    - `start_url`: `"./index.html"`, `scope`: `"./"`, `display`: `"standalone"`
    - `theme_color`: `"#2563EB"`, `background_color`: `"#F8FAFC"`
    - ไอคอนอ้างอิงจาก `./icons/icon.png` (ตรวจสอบขนาด/ประกาศ `icons` ให้ครบถ้วนสำหรับ Android & iOS)
  - เพิ่ม `<link rel="manifest">`, `<meta name="theme-color" content="#2563EB">`, `<meta name="apple-mobile-web-app-capable" content="yes">` ในทั้ง `index.html` และ `classroom.html`
  - **กลยุทธ์ Caching ของ Service Worker (ห้ามทำ OAuth/Sync พัง):**
    - Precache ไฟล์ App Shell ทั้งหมด (`index.html`, `classroom.html`, JS/CSS chunks, `public/fonts/*`, `public/icons/*`, `public/data/curriculum.json`) เพื่อเปิด Vault และ Classroom แบบ Offline ได้เต็มรูปแบบ
    - **บังคับ `NetworkOnly` (ห้าม Cache เด็ดขาด)** สำหรับโดเมน API ภายนอกทั้งหมด: `*.googleapis.com`, `accounts.google.com`, `*.workers.dev`, `script.google.com`, `generativelanguage.googleapis.com`
  - เพิ่มปุ่ม **"ติดตั้งแอป"** (Vector SVG Download/App Icon) แบบแนบเนียนบนแถบด้านบนของ `index.html` และ `classroom.html` โดยจะแสดงเฉพาะเมื่อเบราว์เซอร์ยิง Event `beforeinstallprompt` และซ่อนอัตโนมัติเมื่อติดตั้งแล้ว

---

## PHASE 4: EduPlan Class — ระบบตัดเกรดอัตโนมัติ (ปพ.5), แจ้งเตือนเสี่ยง มส & ปุ่มลูกตา

ขอบเขตการทำงานอยู่ใน `classroom.html` และ `src/classroom/*` เท่านั้น

### 4.1 ปุ่มลูกตาซ่อน/แสดงคะแนน (Eye Toggle — โหมด View-Only ฝั่งหน้าเว็บ)

- **หลักการสำคัญ (ห้ามแก้ไข Google Sheet เด็ดขาด):**
  - ปุ่มลูกตาเป็น **โหมดการแสดงผลบนหน้าจอเว็บเท่านั้น** (บันทึกสถานะต่อห้องใน `localStorage` เช่น `eduplan_eye_show_scores_${roomId}`, ค่าเริ่มต้น = เปิดตา/แสดงคะแนน) เพื่อใช้เวลาครูเปิดจอขึ้นโปรเจกเตอร์หน้าห้อง
  - **ห้ามส่งคำสั่งแก้ไขข้อมูลลง Google Sheets หรือทับคะแนนจริงใน IndexedDB** เมื่อกดสลับปุ่มลูกตา
  - ข้อมูลใน Google Sheet คงรูปแบบเดิมทุกประการ: งานแบบเช็คส่งเก็บ `ส่งแล้ว` / `ยังไม่ส่ง`, งานแบบกรอกคะแนนเก็บตัวเลขคะแนนรายบุคคล
- **พฤติกรรมการแสดงผล:**
  - **เมื่อเปิดตา (Eye SVG Icon):** แสดงตัวเลขคะแนนตามปกติ (ช่องกรอกคะแนนแก้ไขได้ตามสิทธิ์ RBAC)
  - **เมื่อปิดตา (EyeOff SVG Icon):**
    - ในตารางเช็คงาน (`AssignmentsTab.ts`) และคอลัมน์งานในหน้าสรุปผลการเรียน (`GradingTab.ts`): แสดงเฉพาะป้ายสถานะ **`ส่งแล้ว`** (สำหรับนักเรียนที่มีตัวเลขคะแนน หรือมีสถานะส่งแล้ว) และ **`ยังไม่ส่ง`** (สำหรับนักเรียนที่ไม่มีคะแนนและยังไม่ส่ง)
    - ช่องกรอกคะแนนถูกล็อกชั่วคราวขณะปิดตาพร้อมป้ายเล็กๆ แจ้งว่า _"กำลังซ่อนคะแนน — กดไอคอนลูกตาเพื่อแสดงและแก้ไขคะแนน"_
    - ในแท็บสรุปผลการเรียน: ซ่อนคอลัมน์คะแนนรวมและเกรดเป็นสัญลักษณ์ขีด/ป้ายสถานะซ่อน (ป้องกันนักเรียนเห็นคะแนน/เกรดเพื่อนหน้าห้อง)

### 4.2 โครงสร้างข้อมูลและแท็บใหม่ "สรุปผลการเรียน" (`src/classroom/types.ts`, `src/classroom/db.ts`, `src/classroom/components/GradingTab.ts`)

- เพิ่มฟิลด์ `gradingConfig?: RoomGradingConfig` ใน `Classroom` (Dexie `eduplan_classroom` อัปเกรดอย่างปลอดภัยไม่กระทบห้องเดิม และรวมเข้าใน Snapshot ที่ซิงก์ `appDataFolder`):

```typescript
export type GradeTemplateId =
  | "thai_8_level"
  | "pass_fail"
  | "quality_4_level"
  | "custom";
export type ScoreCalcMode = "raw" | "percentage";

export interface GradeThresholdRow {
  id: string;
  label: string; // เช่น "4", "3.5", "ผ", "ดีเยี่ยม"
  minScore: number; // คะแนนขั้นต่ำ เช่น 80, 75, 50, 0
  description?: string;
}

export interface AssignmentGradingRule {
  maxScore: number; // ดึงจากงานเดิมถ้ามี หรือให้ครูตั้งใหม่ในหน้านี้
  requiredForPass: boolean; // ค่าเริ่มต้น true (ไม่ส่ง = ติด ร)
  includeInGrade: boolean; // ค่าเริ่มต้น true
}

export interface ExtraScoreItem {
  id: string;
  title: string; // เช่น "สอบกลางภาค", "สอบปลายภาค", "จิตพิสัย"
  maxScore: number;
  requiredForPass: boolean;
  scores: Record<string, number | null>; // key = studentId
}

export interface AttendanceGradingRule {
  totalCoursePeriods: number | null; // จำนวนคาบทั้งหมดตลอดเทอม (ถ้าว่างให้ fallback เป็นจำนวนคาบที่เช็คจริง)
  minAttendancePercent: number; // ค่าเริ่มต้น 80
  lateConversionEnabled: boolean; // ค่าเริ่มต้น false (มาสาย = มาเรียน 100%)
  latesPerAbsence: number; // ค่าเริ่มต้น 3 (ใช้เมื่อเปิด lateConversionEnabled)
}

export interface RoomGradingConfig {
  calcMode: ScoreCalcMode; // 'raw' | 'percentage'
  templateId: GradeTemplateId;
  thresholds: GradeThresholdRow[]; // แก้ไข/เพิ่ม/ลบแถวได้
  specialRLabel: string; // ค่าเริ่มต้น "ร"
  specialMsLabel: string; // ค่าเริ่มต้น "มส"
  assignmentRules: Record<string, AssignmentGradingRule>; // key = assignmentId
  extraItems: ExtraScoreItem[];
  attendanceRule: AttendanceGradingRule;
}
```

### 4.3 แม่แบบเกณฑ์การตัดสินผลการเรียน 3 ชุด (เลือกสลับและแก้ไข/เพิ่ม/ลบแถวได้)

1. **เกรด 8 ระดับ (ค่าเริ่มต้น — มาตรฐาน สพฐ.):**
   - `4` (80 ขึ้นไป), `3.5` (75–79), `3` (70–74), `2.5` (65–69), `2` (60–64), `1.5` (55–59), `1` (50–54), `0` (ต่ำกว่า 50)
   - เงื่อนไขพิเศษ: `ร` (ส่งงานบังคับไม่ครบ / ยังไม่ตัดสินผลการเรียน), `มส` (มีเวลาเรียนไม่ครบ 80% ของเวลาเรียนทั้งหมด)
2. **ผ่าน / ไม่ผ่าน (`ผ` / `มผ`):**
   - `ผ` (50 ขึ้นไป), `มผ` (ต่ำกว่า 50) + รองรับ `มส` / `ร` ตามเกณฑ์เวลาเรียนและงานบังคับ
3. **ระดับคุณภาพ 4 ระดับ:**
   - `ดีเยี่ยม` (80 ขึ้นไป), `ดี` (70–79), `ผ่าน` (50–69), `ไม่ผ่าน` (ต่ำกว่า 50)

- UI ตั้งค่าเกณฑ์ต้องมีปุ่ม **"+ เพิ่มแถวเกณฑ์"**, ช่องแก้ไขชื่อเกรดและคะแนนขั้นต่ำ, ปุ่มลบแถว (SVG Trash2), และตัวตรวจสอบกันคะแนนซ้ำซ้อน

### 4.4 กติกาคำนวณคะแนน, "ร", "มส" และแจ้งเตือน "เสี่ยง มส" (`src/classroom/gradingEngine.ts`)

- **การคำนวณคะแนนจากงาน (`AssignmentsTab` -> `GradingTab`):**
  - ดึงรายการงานทั้งหมดจากเมนูการส่งงานอัตโนมัติ
  - หากงานใดมี `maxScore` กำหนดไว้อยู่แล้ว ให้ดึงมาเป็นค่าเริ่มต้นอัตโนมัติ หากงานใดยังไม่ได้กำหนด ให้ครูตั้งค่าคะแนนเต็มได้จากหน้านี้ทันที
  - **วิธีคิดคะแนนรายคน:**
    - กรณีงานนั้นมีการกรอกคะแนนรายบุคคล -> ใช้ตัวเลขคะแนนของนักเรียนคนนั้น
    - กรณีงานนั้นเป็นการเช็คแค่ `ส่งแล้ว` / `ยังไม่ส่ง` -> ถ้า `ส่งแล้ว` คำนวณให้เท่ากับ `maxScore` ของงานนั้น (คำนวณเฉพาะในระบบตัดเกรด **ห้ามเขียนตัวเลขกลับไปแก้ข้อความ `ส่งแล้ว/ยังไม่ส่ง` ใน Google Sheet**), ถ้า `ยังไม่ส่ง` = `0`
  - **โหมดคำนวณคะแนนรวม 2 แบบ:**
    - **แบบรวมคะแนนดิบ (`raw`):** บวกคะแนนงานที่เลือก + `extraItems` ตรงๆ พร้อมแสดงแถบแจ้งเตือน `คะแนนเต็มรวมปัจจุบัน: X / 100 คะแนน` (เปลี่ยนเป็นสีส้มอ่อนเตือนหากยังไม่เท่ากับ 100 พร้อมปุ่มลัด `+ เพิ่มช่องคะแนนพิเศษ` เช่น สอบกลางภาค/ปลายภาค/จิตพิสัย)
    - **แบบเทียบเป็นร้อยละ (`percentage`):** ปรับสัดส่วน `(คะแนนที่ได้รวม / คะแนนเต็มรวม) * 100` (ปัดทศนิยม 2 ตำแหน่ง) เพื่อเข้าเกณฑ์ตัดเกรดอัตโนมัติ
- **การคำนวณเวลาเรียน, `มส` และ `เสี่ยง มส`:**
  - `basePeriods = attendanceRule.totalCoursePeriods > 0 ? attendanceRule.totalCoursePeriods : actualRecordedSessionsCount`
  - `maxAllowedAbsences = Math.floor(basePeriods * (1 - attendanceRule.minAttendancePercent / 100))`
  - นับ `absentCount` จากสถานะ `ลา/ขาด` (หากเปิด `lateConversionEnabled` ให้บวก `Math.floor(lateCount / latesPerAbsence)` เข้าไปเป็น `effectiveAbsences`; ค่าเริ่มต้นไม่เปิด = `มาสาย` นับเป็นมาเรียน 100%)
  - `attendancePercent = basePeriods > 0 ? ((basePeriods - effectiveAbsences) / basePeriods) * 100 : 100`
  - `remainingAllowedAbsences = maxAllowedAbsences - effectiveAbsences`
  - **สถานะเวลาเรียน:**
    - `effectiveAbsences > maxAllowedAbsences` (หรือเวลาเรียนต่ำกว่า 80%) -> สถานะ **`มส`** (ป้ายแดง)
    - ยังไม่ติด มส แต่ `remainingAllowedAbsences <= 2` (หรือขาดไปแล้ว >= 60% ของโควตาขาด) -> สถานะ **`เสี่ยง มส`** (ป้ายส้ม พร้อมข้อความชัดเจน _"ขาดได้อีก X คาบ"_)
    - ปกติ -> แสดงเปอร์เซ็นต์เวลาเรียนสีเขียว/ปกติ
- **เงื่อนไขติด `ร` และลำดับความสำคัญในการตัดสินเกรด:**
  - ตรวจทุกงาน (และ `extraItems`) ที่ถูกติ๊ก `requiredForPass = true`: หากนักเรียนยังไม่ได้ส่ง (`ยังไม่ส่ง` และไม่มีคะแนน) อย่างน้อย 1 รายการ -> เข้าเงื่อนไขติด **`ร`** (พร้อม Tooltip/ข้อความระบุชื่อชิ้นงานที่ค้างส่ง)
  - **ลำดับความสำคัญ (Strict Priority):** `มส` > `ร` > เกรดตามช่วงคะแนน (`thresholds` เรียงจาก `minScore` มากไปน้อย)

### 4.5 หน้าจอ UI, การส่งออก `.xlsx`, Google Sheet และสิทธิ์ RBAC

- **Navigation Tab:** เพิ่มแท็บ **`สรุปผลการเรียน`** (Vector SVG Award/Calculator Icon) ใน Workspace ของ EduPlan Class ถัดจากแท็บ `การมาเรียน` และ `การส่งงาน`
- **Dashboard & ตารางใน `GradingTab.ts`:**
  - การ์ดสรุป 4 ใบด้านบน (Vector SVG ล้วน): นักเรียนทั้งหมด, ผ่านเกณฑ์, เสี่ยง มส, ติด มส / ติด ร, และคะแนนเฉลี่ย
  - แถบเครื่องมือ: ปุ่ม **ลูกตา (ซ่อน/แสดงคะแนน)**, ตัวกรอง (`ทั้งหมด`, `เสี่ยง มส`, `ติด มส`, `ติด ร`), ปุ่ม **ตั้งค่าเกณฑ์และคะแนนเต็ม** (เปิด Drawer/Modal ตั้งค่า), ปุ่ม **เพิ่มช่องคะแนนพิเศษ**, ปุ่ม **ส่งออก Excel (`.xlsx`)**, และปุ่ม **ส่งตารางสรุปขึ้น Google Sheet**
  - รองรับ Mobile Card Layout (`<= 768px`) ตามมาตรฐาน `classroom.css`
- **Export Excel (`.xlsx`) ใน `src/classroom/excelService.ts`:**
  - เพิ่มแท็บที่ 4 ชื่อ **`สรุปผลการเรียน`** ในไฟล์ `.xlsx` เดิม (ฟอนต์ `TH SarabunPSK`, ตารางมีเส้นขอบ, สรุปเวลาเรียน %, คะแนนรายชิ้นงาน + คะแนนพิเศษ, คะแนนรวม, เกรดที่ได้, หมายเหตุงานค้าง/เสี่ยง มส)
- **ส่งตารางสรุปขึ้น Google Sheet แบบ Manual (`src/classroom/googleSheets.ts`):**
  - เพิ่มฟังก์ชัน `pushGradingSummaryToGoogleSheet(room, computedRows)`:
    - แสดง Confirmation Modal ก่อนเขียน
    - ตรวจสอบว่าในไฟล์ Google Sheet มีแท็บชื่อ **`สรุปผลการเรียน`** แล้วหรือยัง ถ้ายังไม่มีให้สร้างแท็บใหม่ (`batchUpdate` -> `addSheet`) จากนั้นล้างเฉพาะช่วงในแท็บ `สรุปผลการเรียน` แล้วเขียนตารางสรุปด้วย `valueInputOption: 'RAW'`
    - **ห้ามแตะต้องหรือแก้ไขแท็บเช็คชื่อและแท็บการส่งงานเดิมของครู**
- **สิทธิ์ผู้ร่วมสอน (RBAC — Option A):**
  - `owner` และ `creator`: ตั้งค่าเกณฑ์เกรด, กำหนดคะแนนเต็มรายชิ้นงาน, ติ๊กงานบังคับ (`ร`), เพิ่ม/กรอกคะแนนพิเศษ, สลับปุ่มลูกตา, Export `.xlsx` และกดส่งแท็บสรุปขึ้น Google Sheet ได้ครบ
  - `assistant` และ `viewer`: เข้าดูแท็บ `สรุปผลการเรียน` ได้แบบ **Read-only** (ซ่อน/ปิดปุ่มตั้งค่าเกณฑ์, ปิดช่องแก้ไขคะแนนพิเศษ, ซ่อนปุ่มส่งขึ้น Google Sheet) แต่สามารถกด **ปุ่มลูกตา** ดูบนหน้าจอตัวเองและ **Export `.xlsx`** ได้

---

## เกณฑ์การตรวจสอบก่อนส่งมอบงาน (VERIFICATION CHECKLIST)

1. **Build & TypeScript:** รัน `npm.cmd run build` ต้องผ่าน 100% ไม่มี Error และตรวจสอบผล Output ว่า Chunks ของ `docx`, `mammoth`, `exceljs`, `pizzip` ถูกแยกออกจาก Initial Bundle แล้ว
2. **Zero Emoji Audit:** ค้นหาในไฟล์ที่สร้างและแก้ไขทั้งหมด ต้องไม่มี Unicode Emoji หลงเหลือใน UI/Code
3. **Phase 1 Test:**
   - โครงการระยะยาว (ทั้งหน้าเจนและ Vault) -> กดส่งไป Batch -> เข้าหน้า Batch ครบทุกแผนพร้อม `unitHours` ถูกต้องโดยไม่ยิง AI
   - แผน 11 หัวข้อ (หน้าเจน, Vault Viewer, คลิกขวาใน Vault) -> กดสร้างรูบริก -> เปิดหน้ารูบริกพร้อมข้อมูลแผนโดยไม่ยิง AI อัตโนมัติ
4. **Phase 2 Test:**
   - คลิกขวาโฟลเดอร์ที่มีโฟลเดอร์ย่อยหลายชั้น -> โหลด `.zip` -> แตกไฟล์ตรวจโครงสร้างโฟลเดอร์และเปิดไฟล์ `.docx` ได้ทุกชนิดเอกสาร
   - ทดสอบ Sort ครบทั้ง 6 แบบร่วมกับ Search และ Filter 5 เมนู
5. **Phase 3 Test:**
   - ตรวจสอบ `manifest.webmanifest` และ Service Worker ใน DevTools -> Application (Installable + Offline Vault/Classroom โหลดได้โดยไม่ Cache API ภายนอก)
6. **Phase 4 Test:**
   - ทดสอบปุ่มลูกตาปิด/เปิด -> ตรวจใน Google Sheet ว่าไม่มีการเขียนทับตัวเลขคะแนนหรือข้อความ `ส่งแล้ว/ยังไม่ส่ง`
   - ทดสอบสลับแม่แบบเกรด 3 ชุด, แก้ไข/เพิ่มแถวเกรด, คำนวณงานเช็คส่งเป็นคะแนนเต็มโดยไม่แก้ Sheet, คำนวณ `มส` / `เสี่ยง มส` (ทั้งโหมดสายปกติและเปิดแปลงสายเป็นขาด), เงื่อนไข `ร` ตามงานบังคับ และลำดับความสำคัญ `มส > ร > เกรด`
   - ทดสอบ Export `.xlsx` ได้ 4 แท็บ, ทดสอบปุ่มส่งแท็บ `สรุปผลการเรียน` ขึ้น Google Sheet, และตรวจสิทธิ์ RBAC ครบทั้ง 4 ระดับ
7. บันทึกสรุปไฟล์ที่สร้าง/แก้ไขและผลทดสอบลงใน `ReviewIDE.md`

# EduPlan AI — เอกสารสรุปความสามารถ การทำงาน โครงสร้างไฟล์ และสถาปัตยกรรมทั้งระบบ
> **เอกสารเวอร์ชัน:** 4.1.0 (ปรับปรุงล่าสุด: 23 พฤศจิกายน 2026)  
> **ระบบ:** EduPlan AI Suite (ระบบนิเวศช่วยจัดการเรียนรู้อัจฉริยะ ครบวงจรทั้งแผนการสอน รูบริก โครงการระยะยาว เจนแผนแบบชุด คลังจัดเก็บเอกสารในเครื่อง และจัดการห้องเรียน)  
> **เทคโนโลยีหลัก:** TypeScript, Vite (Multi-Page Application: MPA), Tailwind CSS, Dexie.js (IndexedDB), ExcelJS, Mammoth.js, Docx.js, PizZip, FileSaver, Google Identity Services (GIS), Cloudflare Worker (Edge AI Gateway)  
> **สถาปัตยกรรม:** 100% Client-Side Heavy (Offline-First / Zero-Database Backend) + Local Document Vault (IndexedDB + Backup `.json`) + Google Cloud Public OAuth / Drive & Sheets Live Sync + Serverless Edge AI Gateway

---

## 1. ภาพรวมและสถาปัตยกรรมระบบ (System Overview & Architecture)

EduPlan AI Suite เป็น **"All-in-One Education Ecosystem"** สำหรับครูไทยยุคใหม่ ครอบคลุม **6 เสาหลัก**:
1. **การออกแบบการสอนตามเกณฑ์ วPA (Lesson Plan Generator — 11 หัวข้อ)**
2. **การวัดและประเมินผลเชิงคุณภาพ (Rubric Score Generator — K-P-A Descriptors)**
3. **การออกแบบหลักสูตรและแผนการสอนระยะยาว (Course Syllabus & Long-Term Plan — 5 ส่วนมาตรฐาน)**
4. **การสร้างแผนแบบชุดจากโครงสร้างรายวิชา (Batch Lesson Plan Generator from `.docx` — BYOK Fast Mode)**
5. **ระบบจัดการห้องเรียน เช็คชื่อ และติดตามงาน (EduPlan Class — Offline-First + Google Sheets Live Sync & Collaborator RBAC)**
6. **ระบบจัดเก็บไฟล์เอกสารในเครื่อง (EduPlan Local Document Vault — IndexedDB `eduplan_vault_db`, โฟลเดอร์ซ้อนไม่จำกัดชั้น, Drag & Drop, A4 Viewer & Backup `.json`)**

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   ผู้ใช้งาน (Browser Client)                                    │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                               │
  ┌──────────────┬───────────────┬─────────────┼──────────────┬──────────────────┬────────────────┐
  ▼              ▼               ▼             ▼              ▼                  ▼                │
┌────────────┐ ┌─────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────────┐ ┌───────────────┐ │
│ Home Hub   │ │ แผน 11 หัวข้อ│ │ รูบริก &   │ │ Batch      │ │ Document Vault │ │ EduPlan Class │ │
│ index.html │ │ Wizard /    │ │ โครงการ    │ │ (.docx)    │ │ (#vault-view)  │ │ classroom.html│ │
│ - 6 Cards  │ │ All-in-One  │ │ 5 ส่วน     │ │ Dual Parser│ │ - โฟลเดอร์ซ้อน │ │ - เช็คชื่อ/งาน│ │
│ - Live     │ │ - 2,598 ชี้วัด│ │ - A4 & Word│ │ - Queue DB │ │ - Drag & Drop  │ │ - Roster Sync │ │
│   Badge    │ │ - Save Vault│ │ - Save Vault│ │ - Save All │ │ - A4 Viewer    │ │ - RBAC 5 คน   │ │
└─────┬──────┘ └──────┬──────┘ └──────┬─────┘ └─────┬──────┘ └───────┬────────┘ └───────┬───────┘ │
      │               │               │             │                │                  │         │
      └───────────────┴───────────────┴──────┬──────┘                │                  │         │
                                             ▼                       ▼                  ▼         │
                           [ AI Gateway Layer ]        [ Isolated Local Vault ]  [ Classroom Sync ]
                           ├── BYOK: ยิงตรง Gemini     ├── Dexie: eduplan_vault_db├── Dexie: eduplan_classroom (5 ตาราง)
                           │   (Batch = Fast Only)     │   (folders, files)      ├── ExcelJS (.xlsx Import/Export)
                           └── Shared: CF Worker       ├── Deep Clone Isolation  ├── Public OAuth (5 Safe Scopes)
                               ├── Failover Key 1-10   ├── Infinite Cycle Guard  ├── Drive AppData Snapshot + Shared
                               └── Central Model KV    └── Export/Import .json   └── Sheets Source-of-Truth Live Pull
```

---

## 2. เจาะลึก 6 โมดูลหลักของ EduPlan AI Suite

### 2.1 หน้าหลักและศูนย์รวมระบบ (Home Hub — `index.html`)
- **การจัดวาง Card Grid 3 แถวสมมาตร (6 Cards — `grid-cols-1 md:grid-cols-2`):**
  - **แถวที่ 1:** `[ สร้างแผนการจัดการเรียนรู้ (สีฟ้า) ]` และ `[ สร้างเกณฑ์รูบริกสกอร์ (สีม่วง) ]`
  - **แถวที่ 2:** `[ สร้างโครงการจัดการเรียนรู้ (สีเขียวมรกต) ]` และ `[ สร้างแผนจากโครงสร้างรายวิชา .docx (สีคราม Indigo · BYOK โหมดด่วน) ]`
  - **แถวที่ 3:** `[ EduPlan Class เบต้า (สีส้มทอง Amber -> ./classroom.html) ]` และ `[ การจัดเก็บข้อมูล / คลังไฟล์เอกสาร (สีฟ้า-สเลต พร้อม Live Badge X ไฟล์ • Y โฟลเดอร์) ]`
- **แถบเครื่องมือ & การตั้งค่า:**
  - **ปุ่ม Preset ตัวอย่าง:** ภาษาไทย ป.1, คณิตศาสตร์ ป.1, วิทยาศาสตร์ ม.1, ปฐมวัย อ.2
  - **Settings Modal (BYOK & Admin):** ตั้งค่า Gemini API Key ส่วนตัว (พร้อมไกด์ Carousel 4 ขั้นตอน GIF/MP4), จัดลำดับโมเดล BYOK และรหัสผ่านเปิดหน้าต่าง Admin ควบคุมโมเดลส่วนกลาง
  - **Footer Links:** ลิงก์ไปยัง `./privacy.html` สำหรับความโปร่งใสและการตรวจสอบของ Google OAuth

---

### 2.2 โมดูลที่ 1: ระบบสร้างแผนการจัดการเรียนรู้ (Lesson Plan Generator — วPA 11 หัวข้อ)
- **Dual-Mode Input:** สลับระหว่าง **Step-by-Step Wizard** กับ **All-in-One Form** โดยซิงก์ State กันแบบเรียลไทม์
- **ฐานข้อมูลหลักสูตร (`public/data/curriculum.json`):** ครอบคลุม 8 กลุ่มสาระ ป.1–ม.6 และพัฒนาการ 4 ด้านปฐมวัย (อ.1–อ.3) พร้อมระบบค้นหาและเลือกหลายตัวชี้วัด
- **AI Acceleration:** ปุ่มลัด AI Draft K-P-A ร่างจุดประสงค์ไวในโหมด `kpa` และรองรับวิธีสอนมาตรฐาน 9 รูปแบบ (`Active Learning`, `5E`, `PBL Project`, `STEM/STEAM`, `GPAS 5 Steps`, `PBL Problem`, `Game-Based Learning`, `Design Thinking`, `กำหนดเอง`)
- **Interactive A4 Preview, Vault & Export (`src/exporter.ts`):**
  - แสดงผลฟอนต์ `TH SarabunPSK` แท้ 16pt / 18pt, แก้ไขข้อความสด (`contenteditable`), และกล่อง **AI Refine** ปรับแต่งแผนเฉพาะจุด
  - ปุ่ม **`จัดเก็บไฟล์`** (`#btn-save-lesson-vault`) บันทึก Deep Clone พร้อมข้อความที่เพิ่งแก้สดลงคลังเอกสาร (`eduplan_vault_db`)
  - ส่งออก Rich-Text HTML ลง Microsoft Word (ทั้งแผนและทีละหัวข้อ 1–11), พิมพ์ PDF (`@media print`), และดาวน์โหลดไฟล์ `.docx` กว้าง 9,000 DXA ขอบ 1 นิ้วรอบด้าน

---

### 2.3 โมดูลที่ 2: ระบบสร้างเกณฑ์รูบริกสกอร์ (Rubric Score Generator)
- **Zero-Server Extraction:** อ่านและสกัดข้อความจากแผนการสอน `.docx` ในเบราว์เซอร์ด้วย `mammoth` ไฟล์ไม่ออกนอกเครื่อง
- **Scale Customization:** เลือกระดับคุณภาพได้ 3, 4 (มาตรฐาน วPA) หรือ 5 ระดับ แยกมิติ K (ความรู้), P (ทักษะ), A (เจตคติ)
- **จัดเก็บลงคลัง & ส่งออก Word (`src/rubricExporter.ts`):** ปุ่ม **`จัดเก็บไฟล์`** (`#btn-save-rubric-vault`), คัดลอก Rich-Text (ทั้งตารางและรายประเด็น/เกณฑ์คะแนนใน Viewer), และส่งออก `.docx` ตารางเกณฑ์รูบริก + ตารางเกณฑ์การให้คะแนนไร้เส้นขอบ

---

### 2.4 โมดูลที่ 3: ระบบสร้างโครงการจัดการเรียนรู้ / แผนระยะยาว (Course Syllabus Generator)
- **เอกสารราชการ 5 ส่วนมาตรฐาน (`src/longTermModule.ts`, `src/longTermTemplates.ts`, `src/longTermExporter.ts`):**
  1. คำอธิบายรายวิชา ตัวชี้วัด และจุดประสงค์ K-P-A
  2. โครงสร้างโครงการจัดการเรียนรู้ระยะยาว (ตาราง 6 คอลัมน์, 9,000 DXA)
  3. ตารางแผนการจัดการเรียนรู้รายสัปดาห์ (ตาราง 8 คอลัมน์ พร้อมแถวคั่นชื่อแผนสีพื้น `#F1F5F9`)
  4. ตารางวิธีจัดเก็บคะแนน (ระหว่างเรียน 80 / ปลายภาค 20 รวม 100 คะแนน)
  5. ตารางเกณฑ์การตัดสินผลการเรียน (เกรด 4 ถึง 0, ร, มส)
- **UI, Vault & Word Fidelity:** การ์ดเลือกกลุ่มสาระ + Modal Drawer เลือกตัวชี้วัด, คำนวณชั่วโมง/หน่วยกิตอัตโนมัติ, ปุ่ม **`จัดเก็บไฟล์`** (`#lt-btn-save-vault`), ล้างสระลอย/วรรคขาดด้วย `cleanThaiText()` (`normalize('NFC')`), คัดลอก Rich-Text ลง Word (ทั้งฉบับและแยกส่วนที่ 1–5 ใน Viewer), และส่งออก `.docx`

---

### 2.5 โมดูลที่ 4: ระบบสร้างแผนจากโครงสร้างรายวิชา `.docx` (Batch Lesson Plan Generator)
- **Strict BYOK Gatekeeper (`src/batchStructureView.ts`):** บังคับใช้ Gemini API Key ส่วนตัว (BYOK) ใน **โหมดด่วน (`callGeminiByokFastOnly`)** เพื่อไม่กินโควตาส่วนกลาง
- **Dual-Mode Parser (`src/structureParser.ts`):**
  - **ชั้นที่ 1 (Zero-Token DOM Parser):** แกะตารางแผนรายสัปดาห์จากไฟล์ `.docx`, ยุบรวมแผน `(ต่อ)` ข้ามสัปดาห์, นับชั่วโมงรวม, และเทียบฐานข้อมูลหลักสูตรโดยไม่เสีย AI Token
  - **ชั้นที่ 2 (AI Smart Extractor Fallback):** ใช้ AI โหมดด่วนสกัดโครงสร้างเมื่อตารางไฟล์ต้นฉบับไม่ตรงรูปแบบมาตรฐาน
- **Plan Inspector & Live A4 Preview:** ตรวจแก้รายละเอียด 9 หมวดต่อแผน (แยก K-P-A อิสระด้วย `splitKpaObjectives`) และเปิดดู A4 Preview พร้อมคัดลอก/แก้ไขรายแผน
- **Sequential Background Queue (`src/batchQueue.ts`):**
  - จัดเก็บ State ลง IndexedDB (`eduplan_batch_structure_db`) อัตโนมัติ กู้คืนงานค้างได้แม้รีเฟรชหน้า
  - ประมวลผลทีละ 1 แผน (พัก 2.5 วินาทีกัน Rate Limit), Auto-Resume นับถอยหลัง 15 วินาทีเมื่อติด HTTP 429, และแสดง Floating Status Bar มุมขวาล่างข้ามทุกหน้า
- **Batch Export & Vault Integration (`src/batchExporter.ts`, `src/batchStructureView.ts`):**
  - ซิงก์หัวกระดาษล่าสุดเข้าทุกแผน ดาวน์โหลดรายแผน `.docx` หรือรวมเป็น `.zip` ด้วย `PizZip`
  - ปุ่ม **`จัดเก็บไฟล์`** บนการ์ดรายแผนและหน้า A4 Modal + ปุ่ม **`จัดเก็บแผนที่เสร็จแล้วทั้งหมดเข้าคลัง`** สำหรับ Deep Clone ทุกแผนที่ `completed` ลงโฟลเดอร์ปลายทางรวดเดียว

---

### 2.6 โมดูลที่ 5: EduPlan Class (ระบบจัดการห้องเรียน — `classroom.html`)
ระบบเช็คชื่อและติดตามงานแบบ Offline-First ที่ทำงานคู่กับ Google Sheets แบบ Two-Way Live Sync:

#### 1) ฐานข้อมูลในเครื่อง (`src/classroom/db.ts`)
- ขับเคลื่อนด้วย Dexie IndexedDB ชื่อ `eduplan_classroom` โครงสร้าง **5 ตาราง:** `classrooms`, `students`, `sessions`, `assignments`, `tombstones`

#### 2) ExcelJS Engine & Multi-Color Column Mapper (`src/classroom/excelService.ts`, `ColumnMapperModal.ts`)
- นำเข้า 3 วิธี (พิมพ์เอง, `.xlsx`, Google Sheet), อ่าน Merged Cells (`buildMergeLayout`), เลือกแถวหัวตาราง 6 สี, และส่งออก `.xlsx` 3 แท็บฟอนต์ TH SarabunPSK

#### 3) เช็คชื่อ, ส่งงาน & Master Roster Sync (`AttendanceTab.ts`, `AssignmentsTab.ts`, `SettingsTab.ts`)
- เช็คชื่อรองรับ 3 โหมดหัวคอลัมน์, จัดสรรคอลัมน์ส่งงานจาก `assignmentStartCol` ผ่าน `findNextAvailableAssignmentColumn()` (โหมด 1 และ 2 คอลัมน์), และ `pushCustomRosterToSheet()` + `insertDimension` ไม่ทับเซลล์สูตร

#### 4) Google Sheets Source-of-Truth Live Sync (`googleSheets.ts`, `realtimeSync.ts`, `main.ts`, `TopBar.ts`)
- `pullRoomFromGoogleSheet()` ดึงทุกแท็บด้วย `values:batchGet` (`FORMATTED_VALUE`) พร้อมดึงสด 3 จังหวะ (คลิกเข้าห้อง / สลับแท็บ `visibilitychange` & `window focus` Debounce 3 วินาที + Polling 12 วินาที + Conflict Banner / ปุ่มซิงก์แบบ Pull-First)

#### 5) ผู้ร่วมสอน RBAC & Mobile Responsive (`CollaboratorModal.ts`, `classroom.css`, `TopBar.ts`)
- เชิญครูผู้ร่วมสอนสูงสุด 5 คนต่อห้อง (`owner`/`creator`/`assistant`/`viewer`), รับห้องเรียนร่วมผ่าน Google Picker (`eduplan_shared_rooms.json`), Mobile Card Layout (`<= 768px`), Zero-Emoji SVG (`icon()`), และ Spotlight Tour 23 ขั้นตอน

---

### 2.7 โมดูลที่ 6: EduPlan Local Document Vault (คลังจัดเก็บเอกสารในเครื่อง — `src/vault/*`)
ระบบจัดการไฟล์เอกสารออฟไลน์ 100% แยกฐานข้อมูลอิสระจาก Classroom และ Batch Queue:

#### 1) ฐานข้อมูลแยกอิสระ (`src/vault/vaultDb.ts`)
- Dexie IndexedDB ชื่อ **`eduplan_vault_db`** v1 โครงสร้าง **2 ตาราง:**
  - `folders: 'id, parentId, name, createdAt, updatedAt'` (รองรับโฟลเดอร์ซ้อนไม่จำกัดชั้น + โค้ดสี Hex)
  - `files: 'id, folderId, title, docType, sourceMenuId, createdAt, updatedAt'` (เก็บ Deep Clone ของ `LessonPlanData` / `RubricData` / `LongTermPlanData` + `summaryMeta` + `generatedAt`)
- **Data Safety & Integrity:** `deepClone()` ทุกครั้งก่อนเซฟ/อัปเดตแยกขาดจากหน้าเจนหลัก, `isDescendantFolder()` ป้องกัน Infinite Cycle ก่อนย้ายโฟลเดอร์ทุกจุด, `countFolderDescendants()` + `deleteFolder(id, deleteContents)` ภายใน Dexie Transaction, และ Pub/Sub `onVaultChange` ซิงก์ Badge หน้าหลักอัตโนมัติ

#### 2) Modal จัดเก็บไฟล์กลาง (`src/vault/saveModal.ts`)
- เรียกใช้ร่วมกันจากทั้ง 4 เมนูเจนเอกสาร (`openSaveToVaultModal`) และโหมดเก็บทั้งชุดจาก Batch (`openSaveBatchToVaultModal`)
- แก้ชื่อไฟล์, เลือกโฟลเดอร์ปลายทางแบบ Nested Tree (`หน้าหลัก (Root)` / `└─ ...`), สร้างโฟลเดอร์ใหม่พร้อมเลือกสีทันทีจากใน Modal, และแสดง Toast พร้อมปุ่มลัด `[ เปิดดูในคลังข้อมูล ]`

#### 3) หน้าจัดการคลังเอกสาร (`src/vault/vaultView.ts`, `folderModal.ts`, `contextMenu.ts`, `vault.css`)
- **Toolbar & Search:** ค้นหาแบบเรียลไทม์ข้ามทุกโฟลเดอร์ (จากชื่อไฟล์, โฟลเดอร์, รายวิชา, ระดับชั้น พร้อมแสดง Path โฟลเดอร์ผลลัพธ์), ตัวกรองเมนูต้นทาง 5 ปุ่ม (`ทั้งหมด`, `แผนการสอน 11 หัวข้อ`, `เกณฑ์รูบริก`, `โครงการระยะยาว`, `แผนจากโครงสร้างรายวิชา`), สร้างโฟลเดอร์ (10 สี Preset + Color Picker + Live Preview)
- **Step-by-Step Folder Back Navigation & Breadcrumb Drop Zones:**
  - ปุ่มย้อนกลับในหน้าคลัง, ปุ่ม Navbar `#btn-back-home`, และปุ่ม Back ของเบราว์เซอร์/มือถือ (`popstate`) จะถอยขึ้นโฟลเดอร์ต้นทาง (`parentId`) ทีละชั้นจนถึง `Root` ก่อน แล้วจึงออกไปยังหน้าหลัก (Home Hub)
  - แถบ Breadcrumb แสดงเส้นทางซ้อนไม่จำกัดชั้นและทำหน้าที่เป็น HTML5 Drop Zone สำหรับลากไฟล์/โฟลเดอร์ออกมาวางได้ทันที
- **Drag & Drop + Custom Context Menu (`contextMenu.ts`):**
  - HTML5 Drag & Drop ไฟล์เข้าโฟลเดอร์, โฟลเดอร์เข้าโฟลเดอร์ (พร้อม Infinite Cycle Guard), และลากวางบน Breadcrumb พร้อมกรอบไฮไลต์เส้นประสีน้ำเงิน
  - คลิกขวาหรือกดจุดสามจุด (`⋮`) บนไฟล์: `เปิดดู`, `ดาวน์โหลด (เป็น Word)` ทันที, `ข้อมูลไฟล์` (วันเวลา พ.ศ. + ป้ายเมนูต้นทาง + Full Path), `เปลี่ยนชื่อ / ย้ายโฟลเดอร์`, `ลบไฟล์`
  - คลิกขวาหรือกด `⋮` บนโฟลเดอร์: `เปิดโฟลเดอร์`, `แก้ไขชื่อและสี`, `ย้ายโฟลเดอร์`, `ลบโฟลเดอร์` (Modal เตือนจำนวนโฟลเดอร์ย่อย/ไฟล์ พร้อม Checkbox ลบข้อมูลข้างในถาวรที่ค่าเริ่มต้นไม่ติ๊ก)

#### 4) Unified Fullscreen A4 Viewer & Live Editor (`src/vault/vaultViewer.ts`)
- เปิดดูและแก้ไขข้อความสด (`contenteditable`) ในรูปแบบกระดาษ A4 (`TH SarabunPSK`) ครบทั้ง 3 ชนิดเอกสาร (`lesson_plan`, `rubric`, `long_term`)
- รองรับ **`คัดลอกทั้งหมด (สำหรับ Word)`**, **`คัดลอกทีละส่วน`** (แผน 11 หัวข้อ ข้อ 1–11 / รูบริกรายประเด็นและเกณฑ์คะแนน / โครงการระยะยาวส่วนที่ 1–5), **`พิมพ์ / PDF`** (`body.vault-viewer-printing`), **`ดาวน์โหลด Word (.docx)`** จากค่าที่เพิ่งแก้ไข, และ **`บันทึกทับไฟล์เดิม`** (อัปเดตเฉพาะ `eduplan_vault_db` ไม่กระทบหน้าเจนหลัก พร้อมเตือนหากมีแก้ไขค้างก่อนออก)

#### 5) ระบบสำรองและนำเข้าข้อมูล (`src/vault/vaultBackup.ts`)
- **Export `.json`:** ดาวน์โหลด `EduPlan_Vault_Backup_YYYY-MM-DD.json` (`app: "eduplan-vault"`, `schemaVersion: 1`)
- **Import `.json`:** ตรวจขนาดไฟล์ (สูงสุด 25 MB), ตรวจ Schema เข้มงวด, ล้าง Prototype Pollution (`__proto__`/`constructor`/`prototype`), แสดง Modal สรุปจำนวนโฟลเดอร์/ไฟล์ และเลือกได้ 2 โหมดคือ **Merge (แนะนำ — รีแมป UUID + `parentId`/`folderId` เมื่อชน)** และ **Replace (เตือนสีแดงก่อนล้างทับทั้งหมด)**

---

## 3. สถาปัตยกรรมความปลอดภัย และระบบ AI (Security & AI Architecture)

### 3.1 Cloudflare Worker AI Edge Gateway (`worker/worker.js`)
- **Tiered Model Routing (`src/config.ts` & `worker/worker.js`):** แยก Tier `kpa`, `fast`, `precision` พร้อม Zero-Wait Multi-Key Failover (คีย์ 1–10 ใน 0ms) และ Centralized Control ผ่าน Cloudflare KV (`CONFIG_KV`) ตรวจสิทธิ์ Admin ด้วย SHA-256 Hash

### 3.2 ความปลอดภัยเชิงลึกทั่วทั้งระบบ (End-to-End Security Hardening)
- **Public-Safe OAuth Scopes (5 Scopes):** `'openid'`, `'email'`, `'profile'`, `'drive.file'`, `'drive.appdata'` + `public/privacy.html` สองภาษา (TH/EN) + `public/googled1de89f0001188ac.html`
- **Zero Secret Leak:** ไม่เก็บ Client Secret หรือ API Key ในซอร์สโค้ด, `.env` กันใน `.gitignore`
- **XSS & Prototype Pollution Hardening:**
  - กรองเนื้อหาที่เรนเดอร์เข้า HTML ด้วย `escapeHtml()` ครบทุกจุดรวมถึง `formatActivitiesToHtml()` (`src/templates.ts`), `renderRubricPreview()` (`src/main.ts`), `renderPreview()` (`src/longTermModule.ts`), `buildEvaluationHtmlTable()` (`src/exporter.ts`), `src/vault/*` และ `src/classroom/*`
  - กรองสีโฟลเดอร์ด้วย `sanitizeHexColor()` (`/^#[0-9A-Fa-f]{6}$/`) กัน CSS/HTML Injection
  - ป้องกัน Prototype Pollution และ Memory DoS ใน `vaultBackup.ts` ด้วย `stripDangerousKeys()` และจำกัดขนาดไฟล์ Backup สูงสุด 25 MB
  - บังคับ `valueInputOption: 'RAW'` (กัน Formula Injection ใน Google Sheets), กรองลิงก์ด้วย `safeHttpsUrl()`, และใส่ `rel="noopener noreferrer"` ทุกจุดที่มี `target="_blank"`

---

## 4. แผนผังและสารบัญไฟล์ในโปรเจกต์ (Project Directory & Inventory)

```
Eduplan/
├── .github/workflows/
│   └── deploy.yml                    # CI/CD: Multi-Page Build & Deploy สู่ GitHub Pages
├── public/
│   ├── data/
│   │   └── curriculum.json           # [สำคัญสูงสุด] ฐานข้อมูลหลักสูตรแกนกลาง 2551/2560
│   ├── fonts/                        # ฟอนต์ TH Sarabun (4 สไตล์)
│   ├── guides/                       # ภาพ/วิดีโอแนะนำตั้งค่า BYOK 4 ขั้นตอน (.gif/.mp4)
│   ├── icons/
│   │   ├── icon.png                  # ไอคอนหลักแอป EduPlan
│   │   └── ICON_Name.jpg             # แอสเซตโลโก้พร้อมชื่อแบรนด์
│   ├── templates/
│   │   └── Template_EDUPlan.docx     # แม่แบบเอกสาร Word แผนการสอน
│   ├── googled1de89f0001188ac.html   # ไฟล์ยืนยัน Google Search Console
│   ├── privacy.html                  # นโยบายความเป็นส่วนตัว (TH/EN) สำหรับ Google Verification
│   └── .nojekyll                     # ปิด Jekyll processing บน GitHub Pages
├── src/
│   ├── classroom/                    # โมดูล EduPlan Class (classroom.html)
│   │   ├── components/
│   │   │   ├── AssignmentsTab.ts     # จัดการงาน, คะแนน และคำนวณ startCol
│   │   │   ├── AttendanceTab.ts      # เช็คชื่อรายวัน/คาบ และโหมดหัวคอลัมน์
│   │   │   ├── ClassroomHub.ts       # คลังห้องเรียน, Wizard สร้างห้อง, รับห้องเรียนร่วม
│   │   │   ├── CollaboratorModal.ts  # จัดการผู้ร่วมสอนสูงสุด 5 คน (RBAC)
│   │   │   ├── ColumnMapperModal.ts  # แมปคอลัมน์ 6 สี + Merged Cells Preview
│   │   │   ├── SettingsTab.ts        # แก้ไขห้อง, Master Roster Sync, Mapping Preview
│   │   │   └── TopBar.ts             # Two-Tier TopBar, Pull-First Sync & Spotlight Tour 23 สเต็ป
│   │   ├── classroom.css             # สไตล์ EduPlan Class + Mobile Card Responsive + Tour Spotlight
│   │   ├── db.ts                     # Dexie IndexedDB (eduplan_classroom 5 ตาราง + Tombstones)
│   │   ├── excelService.ts           # ExcelJS Import/Export .xlsx 3 แท็บ
│   │   ├── googleAuth.ts             # Google Identity Services (5 Public Scopes)
│   │   ├── googleSheets.ts           # Sheets batchGet Live Pull, Custom Roster Sync, Picker, AppData
│   │   ├── main.ts                   # Router, Auto-Pull เข้าห้องเรียน และ Lifecycle Controller
│   │   ├── realtimeSync.ts           # Smart Polling (12s), Visibility/Focus Sync (3s Debounce) & Conflict Banner
│   │   └── types.ts                  # Types, Column Parser, Merge Layout & Vector SVG Icons
│   ├── vault/                        # โมดูล EduPlan Local Document Vault (#vault-view)
│   │   ├── vaultDb.ts                # Dexie eduplan_vault_db (folders, files), Deep Clone, Cycle Guard, Delete
│   │   ├── vaultBackup.ts            # Export / Import Backup .json (Merge UUID Remap, Replace, Prototype Guard)
│   │   ├── saveModal.ts              # Modal จัดเก็บไฟล์รายชิ้น & Batch Save All + สร้างโฟลเดอร์ใน Modal
│   │   ├── folderModal.ts            # Modal สร้าง/ตกแต่งสีโฟลเดอร์ + Safe Delete Modal + SVG Icons & Toast
│   │   ├── contextMenu.ts            # Custom Right-Click / Kebab Context Menu + File Info / Rename / Move Modals
│   │   ├── vaultViewer.ts            # Unified Fullscreen A4 Viewer & Live Editor (lesson_plan, rubric, long_term)
│   │   ├── vaultView.ts              # Workspace คลังเอกสาร (Search, Filter, Breadcrumb Drop Zone, Drag & Drop, Back Nav)
│   │   └── vault.css                 # สไตล์ Vault, Drag Highlight, Context Menu & @media print Viewer Isolation
│   ├── batchExporter.ts              # ส่งออก Batch .docx และ .zip (PizZip)
│   ├── batchQueue.ts                 # คิวสร้างแผนเบื้องหลัง (Dexie eduplan_batch_structure_db) & Auto-Resume 429
│   ├── batchStructureView.ts         # Workspace โครงสร้างรายวิชา, BYOK Gatekeeper, Inspector, A4 Preview & Vault Save
│   ├── config.ts                     # Worker Endpoint, Tiered Models (kpa/fast/precision), Admin Hash
│   ├── curriculum.ts                 # ค้นหาและคัดกรองตัวชี้วัดจาก curriculum.json
│   ├── exporter.ts                   # ส่งออก Word (.docx) แผน 11 หัวข้อ & Rich-Text HTML
│   ├── gemini.ts                     # Gemini API Client (Worker Proxy + BYOK + callGeminiByokFastOnly)
│   ├── longTermExporter.ts           # ส่งออก Word (.docx) โครงการระยะยาว 5 ส่วน & คัดลอกแยกรายส่วน 1–5
│   ├── longTermModule.ts             # Controller โครงการระยะยาว 5 ส่วน, A4 Preview & Vault Save
│   ├── longTermTemplates.ts          # Prompts & Fallback ของโครงการระยะยาว
│   ├── main.ts                       # Controller หลักหน้า index.html (Hub, Lesson Plan, Rubric, Vault Routing)
│   ├── mammoth.d.ts                  # Type declaration สำหรับ mammoth
│   ├── rubricExporter.ts             # ส่งออก Word (.docx) เกณฑ์รูบริก K-P-A & คัดลอกแยกรายประเด็น
│   ├── structureParser.ts            # Dual-Mode Parser แกะไฟล์โครงสร้างรายวิชา .docx
│   ├── style.css                     # Tailwind CSS, TH Sarabun @font-face & Print Media
│   ├── telemetry.ts                  # ส่งสถิติการใช้งานเพื่อการวิจัยไปยัง Google Apps Script
│   ├── templates.ts                  # Prompts, Fallback แผน 11 หัวข้อ/รูบริก & XSS-Safe Activities Formatter
│   └── types.ts                      # TypeScript Interfaces ของระบบหลัก
├── worker/
│   ├── worker.js                     # Cloudflare Worker Edge Proxy (Multi-Key, KV & Waterfall)
│   └── wrangler.toml                 # คอนฟิก Cloudflare Worker & KV Binding
├── index.html                        # หน้าหลัก EduPlan AI (Home Hub + 4 Generators + Local Document Vault)
├── classroom.html                    # หน้าแอปพลิเคชัน EduPlan Class (Standalone MPA)
├── package.json                      # Dependencies & Scripts (`npm.cmd run build`)
├── tailwind.config.js                # คอนฟิก Tailwind CSS
├── tsconfig.json                     # คอนฟิก TypeScript
├── vite.config.ts                    # คอนฟิก Vite Multi-Page Build (`index.html` + `classroom.html`)
├── can.md                            # [เอกสารนี้] สรุปความสามารถ โครงสร้าง และสถาปัตยกรรมทั้งระบบ
├── ReviewIDE.md                      # บันทึกประวัติการพัฒนาและผลตรวจสอบทุกรอบ
└── README.md                         # คู่มือเริ่มต้นใช้งานโปรเจกต์
```

---

## 5. การวิเคราะห์ทางเทคนิค: ข้อดี ข้อเสีย และข้อเสนอแนะ (Pros, Cons & Recommendations)

### ข้อดีของระบบ (Key Advantages)
1. **ระบบนิเวศการศึกษาครบวงจร 6 โมดูล:** ตั้งแต่แผนระยะยาว -> เจนแผนทั้งเทอมเป็น `.zip` -> แผนรายชั่วโมง วPA -> รูบริก -> จัดเก็บและแก้ไขเอกสารทั้งหมดในคลังส่วนตัว -> เช็คชื่อและเก็บคะแนนจริงบนมือถือพร้อมซิงก์ Google Sheets
2. **ต้นทุนโครงสร้างพื้นฐาน 0 บาท (Zero Server Cost):** โฮสต์บน GitHub Pages, ฐานข้อมูลฝั่งเบราว์เซอร์ 3 ก้อนแยกอิสระ (`eduplan_vault_db`, `eduplan_classroom`, `eduplan_batch_structure_db`), คลาวด์บน Google Drive/Sheets ของครู, และ Edge Proxy บน Cloudflare Worker Free Tier
3. **Local Document Vault แยกอิสระและพกพาได้:** Deep Clone แยกขาดจากหน้าเจนหลัก, โฟลเดอร์ซ้อนไม่จำกัดชั้นพร้อม Cycle Guard และย้อนกลับทีละขั้น, แก้ไขสด A4 + คัดลอกทีละส่วน + โหลด `.docx`, และย้ายเครื่องได้ด้วยไฟล์สำรอง `.json` (Merge/Replace)
4. **ความถูกต้องตามระเบียบงานสารบรรณ:** ส่งออก `.docx` 9,000 DXA ขอบ 1 นิ้ว ฟอนต์ `TH SarabunPSK` แท้ พร้อมล้างสระลอยวรรคขาด
5. **ความปลอดภัยระดับ Production:** Zero Secret Leak, XSS Escaping ครบทุกพรีวิว, Prototype Pollution Guard สำหรับ Backup Import, `valueInputOption: 'RAW'`, `safeHttpsUrl()`, และ Public OAuth Scopes + Privacy Policy

### ข้อเสียและข้อควรระวัง (Limitations & Caveats)
1. **ข้อจำกัด Google OAuth Branding บน `github.io`:** แม้ 5 Scopes ปัจจุบันเปิดใช้โหมด Public ได้ไม่จำกัดผู้ใช้ แต่ Google มักปฏิเสธการยืนยัน Brand/Logo บน Public Suffix Domain (`*.github.io`) จนกว่าจะผูก Custom Domain ของตัวเอง
2. **ข้อจำกัดพื้นที่ IndexedDB ของแต่ละเบราว์เซอร์:** ข้อมูลคลังเอกสารอยู่ในเครื่องผู้ใช้ แนะนำกด "สำรองข้อมูล (Export `.json`)" เก็บไว้เป็นระยะก่อนล้างข้อมูลเบราว์เซอร์หรือย้ายเครื่อง
3. **ขนาดไฟล์ `curriculum.json` (~970 KB):** การโหลดครั้งแรกบนเครือข่ายช้าอาจใช้เวลาเพิ่ม 1–2 วินาที
4. **ข้อจำกัดของ ExcelJS + `uuid`:** `npm audit --omit=dev` รายงาน 2 moderate vulnerabilities ใน transitive package `uuid` ของ `exceljs` (ฝั่ง client-side export เท่านั้น ไม่มีผลกระทบฝั่ง server และไม่สั่ง `--force` เพื่อหลีกเลี่ยง breaking downgrade ของ `exceljs`)

### ข้อเสนอแนะสำหรับการพัฒนาต่อ (Actionable Recommendations)
1. **ผูก Custom Domain + อัปเดตโลโก้แบรนด์:** จดโดเมนส่วนตัวผูกกับ GitHub Pages + ยืนยัน Search Console (DNS TXT) และนำโลโก้ `ICON_Name.jpg` ตั้งค่าเป็นโลโก้หลักของเว็บและ GCP Branding
2. **รองรับ PWA (Offline Installable App):** เพิ่ม `manifest.json` และ Service Worker เพื่อให้ใช้งานคลังเอกสารและห้องเรียนแบบออฟไลน์เต็มรูปแบบได้จากหน้าจอโฮมมือถือ
3. **แยก Chunk `curriculum.json` ตามระดับชั้น:** โหลดเฉพาะช่วงชั้นที่ครูเลือกเพื่อลด Initial Payload
4. **ระบบสรุปผลการเรียน/ตัดเกรดอัตโนมัติ + ซิงก์ Vault ขึ้น Google Drive (Optional):** คำนวณคะแนนเก็บเป็นเกรด 4–0 ใน EduPlan Class และเพิ่มตัวเลือกสำรองไฟล์ Backup `.json` ของ Vault ขึ้น Google Drive AppData

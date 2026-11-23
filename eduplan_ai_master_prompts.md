# PROMPT: สร้างระบบจัดเก็บไฟล์เอกสารทั้งหมดไว้ในเว็บ (EduPlan Local Document Vault)

## 0. ขั้นตอนบังคับก่อนเขียนโค้ด (STEP 0 — MANDATORY CODEBASE INSPECTION)
ก่อนสร้างหรือแก้ไขไฟล์ใดๆ ให้ตรวจสอบและอ่านโค้ดจริงในโปรเจกต์ก่อนเพื่อดึง Type, ชื่อฟังก์ชัน Export, ตัวเรนเดอร์ A4 Preview และ DOM IDs ที่ใช้งานอยู่จริง 100%:
1. อ่าน `index.html`, `src/types.ts`, `src/style.css`, `package.json`
2. อ่านจุดเรนเดอร์ A4 Preview, การซิงก์ค่าที่แก้ไขจาก `contenteditable`, ปุ่มคัดลอกทั้งหมด/ทีละส่วน และฟังก์ชัน Export `.docx` ของทั้ง 4 โมดูล:
   - โมดูลที่ 1 (แผนการจัดการเรียนรู้ 11 หัวข้อ): `src/main.ts`, `src/exporter.ts`
   - โมดูลที่ 2 (เกณฑ์รูบริกสกอร์): `src/main.ts`, `src/rubricExporter.ts`
   - โมดูลที่ 3 (โครงการจัดการเรียนรู้ / แผนระยะยาว 5 ส่วน): `src/longTermModule.ts`, `src/longTermExporter.ts`
   - โมดูลที่ 4 (สร้างแผนจากโครงสร้างรายวิชา `.docx`): `src/batchStructureView.ts`, `src/batchQueue.ts`, `src/batchExporter.ts`

**กฎเหล็กด้านความปลอดภัยและขอบเขต (ISOLATION RULES):**
- ห้ามแก้ไขหรือแตะต้อง `classroom.html`, `src/classroom/*`, `worker/*`, `public/data/curriculum.json`, `public/templates/*`
- ห้ามแก้ไขโค้ดระบบ AI Gateway, BYOK, Cloudflare Worker หรือ Telemetry เดิมจนกระทบการทำงานปกติ
- ห้ามนำข้อมูลใน `eduplan_vault_db` ไปผูกกับ `eduplan_classroom` หรือ `eduplan_batch_structure_db` ให้แยกเป็นฐานข้อมูล Dexie ก้อนใหม่โดยเฉพาะ
- ป้องกัน XSS ทุกจุดที่แสดงชื่อไฟล์ ชื่อโฟลเดอร์ หรือเนื้อหาเอกสารด้วยการกรองผ่าน `escapeHtml()` เสมอ
- ใช้ Vector SVG Icons ให้สอดคล้องกับ Design System ของเว็บ (`'Sarabun', sans-serif` สำหรับ UI, `TH SarabunPSK` สำหรับ A4 Preview, พื้นหลัง `#F8FAFC`, การ์ด `#FFFFFF`, ขอบ `#E2E8F0`, ปุ่มหลัก `#2563EB` Hover `#1D4ED8`, ขอบมนปุ่ม/Input `8.5px`, ขอบมนการ์ด/Modal `20px`)

---

## 1. สถาปัตยกรรมฐานข้อมูล Local IndexedDB (`src/vault/vaultDb.ts`)
สร้างฐานข้อมูลใหม่ผ่าน `dexie` (ติดตั้งอยู่ในโปรเจกต์แล้ว) ชื่อ **`eduplan_vault_db`** ทำงานแบบ Local 100% ไม่ต้องล็อกอิน โดยมี 2 ตารางหลัก:

```typescript
export type VaultDocType = 'lesson_plan' | 'rubric' | 'long_term';

export type VaultSourceMenuId =
  | 'lesson_plan'      // สร้างแผนการจัดการเรียนรู้ (11 หัวข้อ)
  | 'rubric'           // สร้างเกณฑ์รูบริกสกอร์
  | 'long_term'        // สร้างโครงการจัดการเรียนรู้ (แผนระยะยาว)
  | 'batch_structure'; // สร้างแผนจากโครงสร้างรายวิชา (.docx)

export interface VaultFolder {
  id: string;                 // UUID (crypto.randomUUID())
  name: string;               // ชื่อโฟลเดอร์
  color: string;              // โค้ดสี Hex เช่น '#2563EB'
  parentId: string | null;    // null = อยู่ที่หน้าหลัก (Root), รองรับซ้อนไม่จำกัดชั้น
  createdAt: string;          // ISO timestamp
  updatedAt: string;          // ISO timestamp
}

export interface VaultFileSummaryMeta {
  subject?: string;
  grade?: string;
  courseCode?: string;
  topic?: string;
}

export interface VaultFile {
  id: string;                         // UUID
  folderId: string | null;            // null = อยู่ที่หน้าหลัก (Root)
  title: string;                      // ชื่อไฟล์ที่ผู้ใช้ตั้ง (แก้ได้ตอนกดจัดเก็บและในคลัง)
  docType: VaultDocType;              // ชนิดเอกสารสำหรับเลือกตัวเรนเดอร์ Preview & Exporter
  sourceMenuId: VaultSourceMenuId;    // เมนูต้นทางที่สั่งเจน
  sourceMenuLabel: string;            // ชื่อเมนูภาษาไทยสำหรับแสดงใน "ข้อมูลไฟล์"
  payload: unknown;                   // Deep Clone ของ JSON เอกสารต้นฉบับ (LessonPlanData / RubricData / LongTermPlanData)
  summaryMeta: VaultFileSummaryMeta;  // ข้อมูลย่อสำหรับแสดงบนการ์ดและค้นหา
  generatedAt: string;                // วันเวลาที่เจนเอกสาร (ISO)
  createdAt: string;                  // วันเวลาที่กดจัดเก็บลงคลัง (ISO)
  updatedAt: string;                  // วันเวลาที่แก้ไข/บันทึกทับล่าสุด (ISO)
}
```

**IndexedDB Schema (Dexie v1):**
- `folders: 'id, parentId, name, createdAt, updatedAt'`
- `files: 'id, folderId, title, docType, sourceMenuId, createdAt, updatedAt'`

**Helper Functions ที่ต้องมีใน `src/vault/vaultDb.ts`:**
- `deepClone<T>(data: T): T` (ใช้ `structuredClone` พร้อม fallback `JSON.parse(JSON.stringify(data))`)
- `createFolder(name, color, parentId)` / `updateFolder(id, { name, color })`
- `isDescendantFolder(candidateTargetId, draggedFolderId): Promise<boolean>` — **บังคับใช้ตรวจสอบก่อนย้ายโฟลเดอร์ทุกครั้ง** เพื่อป้องกันการลากโฟลเดอร์แม่เข้าไปอยู่ในโฟลเดอร์ลูก/หลานของตัวเอง (Infinite Cycle Guard)
- `moveFileToFolder(fileId, targetFolderId)` / `moveFolderToFolder(folderId, targetParentId)`
- `getFolderFullPath(folderId): Promise<VaultFolder[]>` — คืนอาร์เรย์ลำดับโฟลเดอร์ตั้งแต่ Root จนถึงโฟลเดอร์ปัจจุบัน สำหรับ Breadcrumb และหน้า "ข้อมูลไฟล์"
- `countFolderDescendants(folderId): Promise<{ folderCount: number; fileCount: number }>` — นับจำนวนโฟลเดอร์ย่อยและไฟล์ทั้งหมดทุกชั้นข้างในก่อนลบ
- `deleteFolder(folderId, deleteContents: boolean): Promise<void>`:
  - รันภายใน Dexie Transaction (`db.transaction('rw', db.folders, db.files, ...)`)
  - ถ้า `deleteContents === true`: ลบโฟลเดอร์นี้ + โฟลเดอร์ย่อยทุกชั้นข้างใน + ไฟล์ทั้งหมดที่อยู่ในโฟลเดอร์เหล่านั้นทิ้งถาวร
  - ถ้า `deleteContents === false`: ลบเฉพาะโฟลเดอร์นี้ แล้วย้ายไฟล์และโฟลเดอร์ลูกชั้นแรกที่อยู่ข้างในขึ้นไปไว้ที่ `targetFolder.parentId` (หรือ `null` Root)
- `saveFileToVault(input)` — ทำ `deepClone(input.payload)` เสมอก่อนบันทึกลง DB
- `updateVaultFilePayload(fileId, newPayload, newTitle?)` — ทำ `deepClone(newPayload)` และอัปเดต `updatedAt`

---

## 2. ปุ่ม "จัดเก็บไฟล์" และ Modal ถามก่อนเซฟในทุกเมนูเจนเอกสาร (`src/vault/saveModal.ts`)
1. **สร้าง Modal กลาง `openSaveToVaultModal(options)`:**
   - แสดงช่องแก้ไข **ชื่อไฟล์** (ใส่ค่าเริ่มต้นอัตโนมัติจากชื่อเรื่อง/รายวิชาของเอกสารที่เจน)
   - แสดงตัวเลือก **เลือกโฟลเดอร์ปลายทาง** แบบ Nested Tree / Indented Select แสดงโครงสร้างโฟลเดอร์ทุกระดับชั้น (เริ่มจาก `หน้าหลัก (Root)` และย่อหน้าตามระดับชั้น เช่น `└─ ม.2 / เทอม 1`)
   - มีปุ่มลัด **`+ สร้างโฟลเดอร์ใหม่`** ภายใน Modal เพื่อให้ผู้ใช้สร้างโฟลเดอร์ใหม่ (ตั้งชื่อ + เลือกสี) แล้วเลือกเก็บเข้าโฟลเดอร์นั้นได้ทันทีโดยไม่ต้องสลับหน้า
   - เมื่อกด **"ยืนยันการจัดเก็บ"**:
     - ระบบทำ **Deep Clone** ก้อนข้อมูลล่าสุด (รวมถึงข้อความที่ผู้ใช้เพิ่งแก้สดบนหน้าพรีวิว `contenteditable`) แล้วบันทึกลง `eduplan_vault_db`
     - แยกเป็นคนละไฟล์/คนละ Object กับไฟล์ตัวอย่างในหน้าเจนโดยสิ้นเชิง (แก้ไขไฟล์ในคลังทีหลังจะไม่กระทบหน้าเจน และแก้หน้าเจนต่อก็ไม่ทับไฟล์ที่เซฟไว้แล้ว)
     - แสดง Toast แจ้งเตือนสำเร็จพร้อมปุ่มลัด `[ เปิดดูในคลังข้อมูล ]`

2. **ติดตั้งปุ่ม `จัดเก็บไฟล์` ในทั้ง 4 เมนูเจนเอกสาร:**
   - **เมนูที่ 1 (แผนการจัดการเรียนรู้ 11 หัวข้อ — `src/main.ts`):** เพิ่มปุ่ม `จัดเก็บไฟล์` บนแถบ Action ของหน้า A4 Preview (ข้างๆ ปุ่มคัดลอกทั้งแผน / ดาวน์โหลด `.docx`) -> บันทึกด้วย `docType: 'lesson_plan'`, `sourceMenuId: 'lesson_plan'`, `sourceMenuLabel: 'สร้างแผนการจัดการเรียนรู้ (11 หัวข้อ)'`
   - **เมนูที่ 2 (เกณฑ์รูบริกสกอร์ — `src/main.ts`):** เพิ่มปุ่ม `จัดเก็บไฟล์` บนแถบ Action ของผลลัพธ์รูบริก -> บันทึกด้วย `docType: 'rubric'`, `sourceMenuId: 'rubric'`, `sourceMenuLabel: 'สร้างเกณฑ์รูบริกสกอร์'`
   - **เมนูที่ 3 (โครงการจัดการเรียนรู้ / แผนระยะยาว — `src/longTermModule.ts`):** เพิ่มปุ่ม `จัดเก็บไฟล์` บนแถบ Action ของหน้า A4 Preview 5 ส่วน -> บันทึกด้วย `docType: 'long_term'`, `sourceMenuId: 'long_term'`, `sourceMenuLabel: 'สร้างโครงการจัดการเรียนรู้ (แผนระยะยาว)'`
   - **เมนูที่ 4 (สร้างแผนจากโครงสร้างรายวิชา `.docx` — `src/batchStructureView.ts`):**
     - ในหน้าพรีวิวรายแผนที่เจนเสร็จแล้ว (และบนการ์ดแผนที่สถานะ `completed`): เพิ่มปุ่ม `จัดเก็บไฟล์` เพื่อเก็บรายแผนด้วย `docType: 'lesson_plan'`, `sourceMenuId: 'batch_structure'`, `sourceMenuLabel: 'สร้างแผนจากโครงสร้างรายวิชา (.docx)'`
     - เพิ่มปุ่ม **`จัดเก็บแผนที่เสร็จแล้วทั้งหมดเข้าคลัง`** ในหน้าสรุป Batch โดยเปิด Modal ให้เลือก/สร้างโฟลเดอร์ปลายทาง 1 ครั้ง แล้ว Deep Clone แผนที่ `completed` ทั้งหมดลงโฟลเดอร์นั้นรวดเดียว

---

## 3. จุดเข้า "การจัดเก็บข้อมูล" บนหน้าหลัก (`index.html`)
- บนหน้า Home Hub (`index.html`) เพิ่มการ์ดหรือปุ่มหลัก **"การจัดเก็บข้อมูล (คลังไฟล์เอกสาร)"** ที่มองเห็นชัดและกลมกลืนกับ Card Grid เดิม (เช่น วางเป็น Card เต็มความกว้างหรือจัด Grid ให้สมมาตร พร้อมไอคอน Folder SVG สีฟ้าคราม/สเลต และตัวเลข Badge แบบเรียลไทม์แสดงจำนวน `X ไฟล์ • Y โฟลเดอร์` ที่จัดเก็บอยู่ในเครื่อง)
- กดแล้วสลับเข้าสู่หน้า **Workspace การจัดเก็บข้อมูล (`#vault-view`)** ภายใน `index.html` พร้อมปุ่ม **"กลับหน้าหลัก"** และอัปเดตตัวเลข Badge บนหน้าหลักอัตโนมัติทุกครั้งที่มีการเพิ่ม/ลบไฟล์

---

## 4. หน้าจัดการไฟล์และโฟลเดอร์ (`src/vault/vaultView.ts`)

### 4.1 แถบควบคุมด้านบน (Vault Toolbar)
- ปุ่ม **`← กลับหน้าหลัก`** + หัวข้อ **"การจัดเก็บข้อมูล"**
- ช่องค้นหา (Search Input): ค้นหาแบบเรียลไทม์จาก `ชื่อไฟล์`, `ชื่อโฟลเดอร์`, `รายวิชา`, `ระดับชั้น` (เมื่อพิมพ์ค้นหา ให้ค้นข้ามทุกโฟลเดอร์พร้อมแสดง Path โฟลเดอร์ของผลลัพธ์แต่ละไฟล์)
- ตัวกรองตามเมนูต้นทาง (Filter Pills / Dropdown): `ทั้งหมด` | `แผนการสอน 11 หัวข้อ` | `เกณฑ์รูบริก` | `โครงการระยะยาว` | `แผนจากโครงสร้างรายวิชา`
- ปุ่ม **`+ สร้างโฟลเดอร์`** (สร้างภายในโฟลเดอร์ที่เปิดอยู่ปัจจุบัน)
- ปุ่ม **`สำรองข้อมูล (Export .json)`** และ **`นำเข้าข้อมูล (Import .json)`**

### 4.2 แถบเส้นทางโฟลเดอร์ (Breadcrumb Navigation & Drop Zone)
- แสดงเส้นทางโฟลเดอร์ซ้อนไม่จำกัดชั้น เช่น `หน้าหลัก > ม.2 > เทอม 1 > หน่วยที่ 1`
- คลิกที่ระดับใดก็ได้เพื่อกระโดดกลับไปยังโฟลเดอร์นั้นทันที
- **Drop Zone บน Breadcrumb:** ผู้ใช้สามารถลากไฟล์หรือโฟลเดอร์จากข้างในมาปล่อยลงบนชื่อโฟลเดอร์แม่หรือ `หน้าหลัก` บนแถบ Breadcrumb เพื่อย้ายไฟล์ออกมานอกโฟลเดอร์ได้ทันที

### 4.3 การสร้างและตกแต่งโฟลเดอร์ (`src/vault/folderModal.ts`)
- Modal สร้าง/แก้ไขโฟลเดอร์ ประกอบด้วย:
  - ช่องกรอก **ชื่อโฟลเดอร์**
  - **เลือกสีโฟลเดอร์:** จานสี Preset 10 สีมาตรฐานที่อ่านง่ายและสวย (น้ำเงิน `#2563EB`, ฟ้า `#0284C7`, เขียวมรกต `#059669`, เขียวมะนาว `#65A30D`, เหลืองอำพัน `#D97706`, ส้ม `#EA580C`, แดง `#DC2626`, ชมพู `#DB2777`, ม่วง `#7C3AED`, เทาสเลต `#475569`) **+** ช่อง `<input type="color">` ให้เลือกสีอิสระได้เอง
  - แสดง Live Preview ไอคอนโฟลเดอร์ตามชื่อและสีที่เลือก
- **การ์ดโฟลเดอร์:** แสดงไอคอนโฟลเดอร์ย้อมสีตามที่เลือก, แถบสี/Tint อ่อนๆ บนการ์ด, ชื่อโฟลเดอร์, จำนวนรายการข้างใน (`X โฟลเดอร์, Y ไฟล์`) และปุ่ม `⋮` มุมขวาบน (และรองรับคลิกขวาที่โฟลเดอร์ด้วยเมนู: `เปิดโฟลเดอร์`, `แก้ไขชื่อและสี`, `ย้ายโฟลเดอร์`, `ลบโฟลเดอร์`)

### 4.4 ระบบลากและวาง (Drag & Drop)
- ใช้ HTML5 Drag & Drop API (`draggable="true"`, `dragstart`, `dragover`, `dragleave`, `drop`):
  - **ลากไฟล์ -> วางบนการ์ดโฟลเดอร์:** อัปเดต `folderId` ของไฟล์ลง `eduplan_vault_db` ทันทีและรีเฟรชหน้าจอพร้อม Toast แจ้งว่าย้ายเข้าโฟลเดอร์ไหน
  - **ลากโฟลเดอร์ -> วางบนการ์ดโฟลเดอร์อื่น:** ตรวจสอบ `isDescendantFolder()` ก่อนย้าย ถ้าไม่เกิดลูปให้อัปเดต `parentId` ทันที (ถ้าลากเข้าตัวเองหรือโฟลเดอร์ลูกตัวเอง ให้ปฏิเสธและแจ้งเตือนสุภาพ)
  - **ลากไฟล์/โฟลเดอร์ -> วางบน Breadcrumb Item:** ย้ายไปยังโฟลเดอร์ระดับนั้น (หรือหน้าหลัก Root)
  - **Visual Feedback:** ขณะลากทับเป้าหมาย ให้แสดงกรอบเส้นประสีน้ำเงิน (`ring-2 ring-blue-500 bg-blue-50/60`) ชัดเจน

### 4.5 เมนูคลิกขวาบนไฟล์ (Custom Context Menu — `src/vault/contextMenu.ts`)
- ดักจับ `contextmenu` บนการ์ดไฟล์ (`e.preventDefault()`) และแสดงเมนู Custom ลอยตามพิกัดเมาส์ พร้อมคำนวณขอบจอ (`window.innerWidth` / `window.innerHeight`) ไม่ให้เมนูล้นตกขอบจอ และปิดอัตโนมัติเมื่อคลิกนอกเมนูหรือกด `Esc`
- เพิ่มปุ่มจุดสามจุด (`⋮`) ที่มุมขวาบนของการ์ดไฟล์เพื่อเปิดเมนูชุดเดียวกันนี้รองรับมือถือและแท็บเล็ต
- **รายการเมนูคลิกขวาบนไฟล์ (ครบทุกข้อตามสเปค):**
  1. **`เปิดดู`** — เปิดหน้าต่างตัวอย่างเอกสาร Word (Unified Document Viewer)
  2. **`ดาวน์โหลด (เป็น Word)`** — สั่งสร้างไฟล์ `.docx` จาก `file.payload` แล้วดาวน์โหลดลงเครื่องทันทีโดยไม่ต้องเปิดดู (เชื่อมกับ `exportToDocx` สำหรับ `lesson_plan`, `exportRubricDocx` สำหรับ `rubric`, และ `exportLongTermDocx` สำหรับ `long_term` โดยส่งชื่อไฟล์ตาม `file.title` หากฟังก์ชันรองรับหรือตั้งชื่อสอดคล้องกัน)
  3. **`ข้อมูลไฟล์`** — เปิด Modal แสดงรายละเอียดครบถ้วน:
     - ชื่อไฟล์
     - เจนเมื่อวันที่และเวลา (ฟอร์แมตไทย พ.ศ. อ่านง่าย เช่น `23 พ.ย. 2569 เวลา 10:15 น.`)
     - จัดเก็บลงคลังเมื่อ / แก้ไขล่าสุดเมื่อ
     - เจนจากเมนูไหน (`sourceMenuLabel` พร้อม Badge สีตามเมนู)
     - ตำแหน่งโฟลเดอร์ (แสดง Full Path เช่น `หน้าหลัก / ม.2 / เทอม 1`)
     - รายละเอียดย่อ (`รายวิชา`, `ระดับชั้น`)
  4. **`เปลี่ยนชื่อ / ย้ายโฟลเดอร์`** — Modal แก้ชื่อไฟล์หรือย้ายไปยังโฟลเดอร์อื่นได้สะดวก
  5. **`ลบไฟล์`** (สีแดง) — เปิด Confirmation Modal ยืนยันก่อนลบออกจาก `eduplan_vault_db`

### 4.6 การลบโฟลเดอร์แบบมีตัวเลือกเตือนไฟล์ข้างใน
- เมื่อผู้ใช้สั่งลบโฟลเดอร์ ระบบเรียก `countFolderDescendants(folderId)` ก่อนเสมอ
- หากโฟลเดอร์ว่างเปล่า: แสดงยืนยันลบปกติ
- หากโฟลเดอร์มีไฟล์หรือโฟลเดอร์ย่อยอยู่ข้างใน:
  - แสดง Modal เตือนชัดเจน: *"โฟลเดอร์ **[ชื่อโฟลเดอร์]** มีข้อมูลอยู่ข้างใน (X โฟลเดอร์ย่อย, Y ไฟล์) หากเลือกลบทั้งหมด ไฟล์ข้างในจะหายไปถาวร"*
  - แสดง Checkbox ให้ผู้ใช้ติ๊กเลือก:
    - `[ ] ลบไฟล์และโฟลเดอร์ย่อยข้างในทั้งหมดทิ้งถาวรด้วย` (ค่าเริ่มต้น: **ไม่ติ๊ก**)
    - พร้อมคำอธิบายใต้ Checkbox ชัดเจน:
      - *ถ้าไม่ติ๊ก:* จะลบเฉพาะตัวโฟลเดอร์นี้ และย้ายไฟล์/โฟลเดอร์ข้างในออกไปไว้ที่โฟลเดอร์แม่ (หรือหน้าหลัก) แทน
      - *ถ้าติ๊ก:* จะลบโฟลเดอร์นี้พร้อมไฟล์และโฟลเดอร์ย่อยข้างในทั้งหมดทิ้งถาวร (กู้คืนไม่ได้)

---

## 5. หน้าเปิดดูและแก้ไขเอกสารในคลัง (`src/vault/vaultViewer.ts`)
เมื่อผู้ใช้คลิกหรือกด `เปิดดู` ที่ไฟล์ในคลัง ให้เปิดหน้าต่างพรีวิวเต็มจอ (Document Viewer Overlay) ที่ทำงานเหมือนหน้าแสดงตัวอย่าง Word ตามปกติของเมนูต้นทางทุกประการ:

1. **แถบเครื่องมือด้านบนของ Viewer:**
   - ปุ่ม **`← กลับไปคลังไฟล์`** (หากมีข้อความที่แก้ไขค้างไว้แล้วไม่ได้กดบันทึก ให้เด้งเตือน *"มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการออกโดยไม่บันทึกหรือไม่?"*)
   - ชื่อไฟล์ (แสดงป้าย `• มีการแก้ไขยังไม่บันทึก` เมื่อมีการพิมพ์แก้) + ป้ายระบุเมนูต้นทาง
   - ปุ่ม **`บันทึกทับไฟล์เดิม`** (สีน้ำเงินหลัก — อัปเดต `payload` ที่แก้ไขแล้วลง `eduplan_vault_db` พร้อมอัปเดต `updatedAt` และแจ้งเตือนบันทึกสำเร็จ โดย **ห้ามกระทบ State ของหน้าเจนหลัก**)
   - ปุ่ม **`คัดลอกทั้งหมด (สำหรับ Word)`**
   - ปุ่ม **`พิมพ์ / PDF`** (`window.print()` พร้อม `@media print` ให้พิมพ์เฉพาะกระดาษ A4 ใน Viewer ไม่ติดพื้นหลังคลังไฟล์)
   - ปุ่ม **`ดาวน์โหลด Word (.docx)`** (ใช้ข้อมูลล่าสุดที่เพิ่งแก้ไขใน Viewer)

2. **การเรนเดอร์ตัวอย่างเอกสาร A4 ตาม `docType` (รองรับคัดลอกทีละส่วน + แก้ไขสด):**
   - **`docType === 'lesson_plan'` (รวมทั้งจากเมนูแผน 11 หัวข้อ และเมนูสร้างแผนจากโครงสร้างรายวิชา):**
     - แสดงกระดาษ A4 เสมือนจริงฟอนต์ `TH SarabunPSK` ครบส่วนหัว + หัวข้อ 1 ถึง 11 + ตารางข้อ 9 + บันทึกหลังสอนข้อ 11
     - ทุกหัวข้อแก้ไขข้อความสดได้ (`contenteditable="true"`) และซิงก์กลับเข้า `workingPayload` ของ Viewer เมื่อพิมพ์แก้ไข
     - มีปุ่ม **`คัดลอกหัวข้อนี้`** ประจำทุกหัวข้อ 1–11 (เรียกใช้ `getSectionCopyContent` + `copyRichText` จาก `src/exporter.ts`)
     - ปุ่มคัดลอกทั้งหมดเรียก `buildFullPlanHtml` + `buildFullPlanPlainText` + `copyRichText`
     - ปุ่มดาวน์โหลด Word เรียก `exportToDocx(workingPayload)`
   - **`docType === 'rubric'`:**
     - แสดงตารางเกณฑ์รูบริก K-P-A และตารางเกณฑ์การตัดสินในรูปแบบกระดาษ A4 ฟอนต์ `TH SarabunPSK` แบบแก้ไขข้อความสดได้
     - มีปุ่ม **`คัดลอกทั้งหมด`** และปุ่ม **`คัดลอกทีละส่วน`** (เช่น แยกคัดลอกเฉพาะมิติความรู้ K, มิติทักษะ P, มิติคุณลักษณะ A, หรือตารางเกณฑ์การตัดสิน) เป็น Rich-Text HTML Table สำหรับวางใน Word
     - ปุ่มดาวน์โหลด Word เรียกฟังก์ชัน Export `.docx` จาก `src/rubricExporter.ts`
   - **`docType === 'long_term'`:**
     - แสดงกระดาษ A4 เสมือนจริงครบทั้ง 5 ส่วนมาตรฐานราชการแบบแก้ไขสดได้ (`contenteditable`)
     - มีปุ่ม **`คัดลอกทั้งหมด`** และปุ่ม **`คัดลอกทีละส่วน`** (แยกปุ่มคัดลอกประจำส่วนที่ 1 ถึง ส่วนที่ 5 เป็น Rich-Text HTML ลง Word)
     - ปุ่มดาวน์โหลด Word เรียกฟังก์ชัน Export `.docx` จาก `src/longTermExporter.ts`
   - *หมายเหตุสำคัญด้านวิศวกรรม:* ให้ตรวจดูฟังก์ชันเรนเดอร์ HTML/DOM เดิมใน `src/main.ts` และ `src/longTermModule.ts` หากสามารถแยกเป็น Pure Helper Function ที่รับ `(containerEl, data, callbacks)` มาใช้ร่วมกันได้จะช่วยลดโค้ดซ้ำซ้อนและรับประกันว่าหน้าพรีวิวในคลังจะตรงกับหน้าเจน 100%

---

## 6. ระบบสำรองและนำเข้าข้อมูล (Export / Import Backup `.json` — `src/vault/vaultBackup.ts`)
- **Export Backup (`.json`):**
  - ดึงข้อมูลทั้งหมดจาก `eduplan_vault_db.folders` และ `eduplan_vault_db.files`
  - ห่อหุ้มเป็น JSON มาตรฐาน:
    ```json
    {
      "app": "eduplan-vault",
      "schemaVersion": 1,
      "exportedAt": "2026-11-23T...",
      "folders": [],
      "files": []
    }
    ```
  - สั่งดาวน์โหลดเป็นไฟล์ชื่อ `EduPlan_Vault_Backup_YYYY-MM-DD.json` ผ่าน `saveAs` (`file-saver`)
- **Import Backup (`.json`):**
  - เปิด File Picker รับเฉพาะ `.json` -> ตรวจสอบความถูกต้องของโครงสร้าง (`app === 'eduplan-vault'`, `Array.isArray(folders)`, `Array.isArray(files)`) หากไฟล์ไม่ถูกต้องให้แจ้งเตือนภาษาไทยชัดเจนโดยไม่ทำให้ข้อมูลเดิมเสียหาย
  - แสดง Modal สรุปไฟล์ที่พบ (`พบ X โฟลเดอร์ และ Y ไฟล์`) พร้อมให้เลือก 2 โหมด:
    1. **นำเข้าเพิ่มร่วมกับของเดิม (Merge — แนะนำ):** เพิ่มไฟล์และโฟลเดอร์จากไฟล์ Backup เข้ามาโดยไม่ลบของเดิม (หากพบ ID ซ้ำให้เจน UUID ใหม่และรีแมป `parentId` / `folderId` ให้สัมพันธ์กันครบถ้วน)
    2. **เขียนทับข้อมูลในคลังทั้งหมด (Replace):** ล้างข้อมูลเก่าใน `eduplan_vault_db` แล้วแทนที่ด้วยไฟล์ Backup ทั้งหมด (ขึ้นข้อความเตือนสีแดงก่อนยืนยัน)

---

## 7. โครงสร้างไฟล์ที่ต้องสร้างและแก้ไข
```text
src/
└── vault/
    ├── vaultDb.ts         # Dexie eduplan_vault_db (folders, files), Deep Clone, Cycle Guard, Recursive Delete
    ├── vaultBackup.ts     # Export / Import Backup .json (Merge & Replace modes + Schema Validation)
    ├── saveModal.ts       # Modal ถามชื่อไฟล์ + เลือก/สร้างโฟลเดอร์ปลายทาง (เรียกใช้จากทั้ง 4 เมนู + Batch)
    ├── folderModal.ts     # Modal สร้าง/ตกแต่งชื่อและสีโฟลเดอร์ + Modal ยืนยันลบโฟลเดอร์แบบมี Checkbox
    ├── contextMenu.ts     # Custom Right-Click Context Menu บนไฟล์และโฟลเดอร์ + File Info Modal
    ├── vaultViewer.ts     # Unified A4 Word Preview & Editor (คัดลอกทั้งหมด/ทีละส่วน, บันทึกทับ, โหลด .docx)
    ├── vaultView.ts       # หน้าคลังจัดเก็บข้อมูลหลัก (Breadcrumb, Drag & Drop, Search, Filter, Folder/File Grid)
    └── vault.css          # สไตล์เฉพาะคลังไฟล์, Drag Highlight, Context Menu & @media print สำหรับ Viewer
```
ไฟล์เดิมที่อนุญาตให้แก้ไขเฉพาะจุดเชื่อมต่อ:
- `index.html`: เพิ่มการ์ด/ปุ่ม "การจัดเก็บข้อมูล" บน Home Hub, Container `#vault-view` และปุ่ม "จัดเก็บไฟล์" ในแถบพรีวิวที่เกี่ยวข้อง
- `src/main.ts`, `src/longTermModule.ts`, `src/batchStructureView.ts`: ผูกปุ่ม "จัดเก็บไฟล์" (และ "จัดเก็บทั้งหมด" ใน Batch) เข้ากับ `openSaveToVaultModal` และอัปเดตตัวเลข Badge บนหน้าหลัก
- `src/exporter.ts`, `src/rubricExporter.ts`, `src/longTermExporter.ts`: (เฉพาะกรณีจำเป็น) Export ฟังก์ชันช่วยจัดรูปแบบ/ดาวน์โหลดเพื่อให้ `vaultViewer.ts` และ `contextMenu.ts` เรียกใช้ได้โดยตรงโดยไม่ซ้ำซ้อน

---

## 8. เกณฑ์การตรวจสอบและส่งมอบงาน (Verification Checklist)
1. รัน `npm.cmd run build` ต้องผ่าน 100% ปราศจาก TypeScript / Vite Error
2. ทดสอบครบทุก Flow:
   - เจนเอกสารจากทั้ง 4 เมนู -> กด `จัดเก็บไฟล์` -> แก้ชื่อ + เลือก/สร้างโฟลเดอร์ -> ตรวจสอบว่าเข้าคลังถูกต้อง
   - สร้างโฟลเดอร์ซ้อน 3 ชั้น + เปลี่ยนชื่อและสี + ลากไฟล์เข้าโฟลเดอร์ + ลากไฟล์ออกทาง Breadcrumb + ทดสอบลากโฟลเดอร์แม่ใส่โฟลเดอร์ลูกต้องถูกบล็อก
   - คลิกขวาไฟล์ทดสอบครบ 4 เมนูหลัก (`เปิดดู`, `ดาวน์โหลด Word`, `ข้อมูลไฟล์` แสดงวันที่และเมนูต้นทางถูก, `ลบไฟล์`) + ทดสอบปุ่ม `⋮`
   - กด `เปิดดู` ไฟล์ในคลัง -> ทดสอบ `คัดลอกทั้งหมด`, `คัดลอกทีละส่วน`, `ดาวน์โหลด Word (.docx)` และแก้ไขข้อความแล้วกด `บันทึกทับไฟล์เดิม` -> กลับไปเช็กหน้าเจนเดิมต้องไม่โดนแก้ไขตาม
   - ทดสอบลบโฟลเดอร์ที่มีไฟล์ข้างในทั้งแบบ **ไม่ติ๊กลบไฟล์ข้างใน** (ไฟล์ต้องดีดออกมา) และแบบ **ติ๊กลบทั้งหมด** (ไฟล์และโฟลเดอร์ลูกต้องหายหมด)
   - ทดสอบ Export `.json` แล้ว Import กลับทั้งโหมด Merge และ Replace
3. บันทึกสรุปรายละเอียดการพัฒนาและผลตรวจสอบลงใน `ReviewIDE.md`
# EduPlan AI — คู่มือภาพรวมความสามารถ ฟังก์ชัน เครื่องมือ และสถาปัตยกรรมทั้งระบบ
> **เอกสารเวอร์ชัน:** 5.0.0 (ปรับปรุงล่าสุด: 10 ธันวาคม 2026)  
> **ชื่อระบบ:** EduPlan AI Suite (ระบบนิเวศช่วยจัดการเรียนรู้ครบวงจรสำหรับครูไทย — ตั้งแต่สร้างโครงการระยะยาว แผนการสอน 11 หัวข้อ รูบริกหลายเครื่องมือ เจนแผนทั้งเทอมจาก `.docx` คลังเก็บเอกสารในเครื่อง ไปจนถึงเช็คชื่อและเก็บคะแนนซิงก์ Google Sheets)  
> **เทคโนโลยีหลัก:** TypeScript, Vite (Multi-Page Application: `index.html` + `classroom.html`), Tailwind CSS, Dexie.js (IndexedDB), Docx.js, Mammoth.js, ExcelJS, PizZip, FileSaver, Google OAuth 2.0 (Authorization Code + AES-256-GCM Refresh Token), Cloudflare Worker & KV  
> **สถาปัตยกรรม:** 100% Client-Side Heavy (Offline-First / Zero-Database Backend) + 3 ฐานข้อมูล IndexedDB แยกอิสระ + Serverless Edge AI & Auth Gateway

---

## 1. ภาพรวมและสถาปัตยกรรมระบบ (System Overview & Architecture)

EduPlan AI Suite ถูกออกแบบเป็น **"All-in-One Education Ecosystem"** ที่รวมเครื่องมือทำงานจริงของครูไว้ครบ **6 โมดูลหลัก** ในหน้าเว็บเดียว (และหน้าแยกสำหรับห้องเรียน):

1. **ระบบสร้างแผนการจัดการเรียนรู้ 11 หัวข้อ (วPA)** — รองรับ Wizard / All-in-One, หัวแผนมาตรฐาน 5 แถว × 2 คอลัมน์, ข้อ 4 จุดประสงค์ `(K)/(P)/(A)`, ข้อ 9 ตาราง 3 แถวด้านละ 1 เครื่องมือ
2. **ระบบสร้างเกณฑ์รูบริกสกอร์แบบหลายเครื่องมือ (Multi-Instrument Rubric)** — แกะแผน `.docx` ในเครื่อง แยก 1 ตารางต่อ 1 เครื่องมือวัด พร้อมยุบรวม K+P อัตโนมัติเมื่อใช้เครื่องมือเดียวกัน
3. **ระบบสร้างโครงการจัดการเรียนรู้ระยะยาว 5 ส่วน (Course Syllabus & Long-Term Plan)** — ครบทั้งคำอธิบายรายวิชา โครงสร้างหน่วย 6 คอลัมน์ แผนรายสัปดาห์ 8 คอลัมน์ ตารางคะแนน 80/20 และเกณฑ์ตัดเกรด
4. **ระบบสร้างแผนแบบชุดจากโครงสร้างรายวิชา `.docx` (Batch Lesson Plan Generator)** — แกะโครงสร้างแบบ Two-Tier Priority + Smart Matching 3 ระดับ เจนทีละแผนเบื้องหลังด้วย BYOK Fast Mode แล้วโหลดรวมเป็น `.zip`
5. **ระบบจัดการห้องเรียน เช็คชื่อ และติดตามงาน (EduPlan Class — `classroom.html`)** — Offline-First + ล็อกอิน Google ครั้งเดียวค้างถาวร + ซิงก์สด 2 ทางกับ Google Sheets + ผู้ร่วมสอน RBAC สูงสุด 5 คน
6. **คลังจัดเก็บเอกสารในเครื่อง (EduPlan Local Document Vault)** — โฟลเดอร์ซ้อนไม่จำกัดชั้น, Drag & Drop, แก้ไขสดแบบกระดาษ A4 ทุกชนิดเอกสาร, และสำรอง/นำเข้าไฟล์ `.json`

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                     ผู้ใช้งาน (Browser Client)                                    │
└───────────────────────────────────────────────┬───────────────────────────────────────────────────┘
                                                │
  ┌──────────────┬───────────────┬──────────────┼───────────────┬──────────────────┬────────────────┐
  ▼              ▼               ▼              ▼               ▼                  ▼                │
┌────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────────┐ ┌───────────────┐ │
│ Home Hub   │ │ แผน 11 หัวข้อ│ │ Multi-Rubric│ │ Batch .docx │ │ Document Vault │ │ EduPlan Class │ │
│ index.html │ │ Wizard/AIO  │ │ & โครงการ   │ │ Two-Tier    │ │ (#vault-view)  │ │ classroom.html│ │
│ - 6 Cards  │ │ - 8 กลุ่มฯ  │ │   5 ส่วน    │ │   Parser    │ │ - โฟลเดอร์ซ้อน │ │ - เช็คชื่อ/งาน│ │
│ - BYOK Key │ │ - 5 แถวหัวฯ │ │ - ยุบ K+P   │ │ - Queue DB  │ │ - Drag & Drop  │ │ - Roster Sync │ │
│ - Admin KV │ │ - ข้อ 9: 3แถว│ │ - A4 & docx │ │ - ZIP/Vault │ │ - A4 Viewer    │ │ - RBAC 5 คน   │ │
└─────┬──────┘ └──────┬──────┘ └──────┬──────┘ └──────┬──────┘ └───────┬────────┘ └───────┬───────┘ │
      │               │               │               │                │                  │         │
      └───────────────┴───────────────┴───────┬───────┘                │                  │         │
                                              ▼                        ▼                  ▼         │
                            [ AI & Auth Edge Layer ]       [ Isolated Local Vault ]  [ Classroom Sync ]
                            ├── BYOK: ยิงตรง Gemini        ├── Dexie: eduplan_vault_db├── Dexie: eduplan_classroom
                            │   (Persistent LocalStorage)  │   (folders, files)      │   (5 ตาราง + Tombstones)
                            └── Cloudflare Worker          ├── Deep Clone Isolation  ├── OAuth Code + AES-256-GCM
                                ├── Shared Keys 1–10 (0ms) ├── Infinite Cycle Guard  │   Refresh Token ผ่าน Worker
                                ├── Central Model KV       └── Backup .json (25 MB)  ├── ExcelJS (.xlsx 3 แท็บ)
                                └── OAuth Token Exchange                             └── Sheets batchGet Live Pull
```

### ฐานข้อมูลฝั่งเบราว์เซอร์ (3 ก้อนแยกอิสระ 100%)
| ฐานข้อมูล (IndexedDB / Dexie) | โมดูลที่ใช้ | ตารางภายใน | หน้าที่หลัก |
| :--- | :--- | :--- | :--- |
| **`eduplan_vault_db`** | Local Document Vault | `folders`, `files` | เก็บไฟล์แผน 11 หัวข้อ, รูบริก (Multi & Legacy), โครงการระยะยาวแบบ Deep Clone พร้อมโครงสร้างโฟลเดอร์ซ้อนไม่จำกัดชั้น |
| **`eduplan_batch_structure_db`** | Batch Structure Generator | `batch_jobs` | เก็บสถานะงานคิวเจนแผนทั้งเทอม กู้คืนงานค้างได้อัตโนมัติแม้รีเฟรชหน้าหรือปิดเบราว์เซอร์ |
| **`eduplan_classroom`** | EduPlan Class | `classrooms`, `students`, `sessions`, `assignments`, `tombstones` | เก็บข้อมูลห้องเรียน รายชื่อนักเรียน ประวัติเช็คชื่อ งาน/คะแนน และบันทึกการลบเพื่อซิงก์กับ Google Sheets |

---

## 2. เจาะลึกทุกหน้าจอ ฟังก์ชัน และเครื่องมือในระบบ (Feature-by-Feature Guide)

### 2.1 หน้าหลัก Home Hub & เครื่องมือตั้งค่าส่วนกลาง (`index.html`, `src/main.ts`, `src/gemini.ts`)
- **หน้าหลัก 6 เมนูการ์ด (Card Grid 3 แถวสมมาตร `grid-cols-1 md:grid-cols-2`):**
  1. **สร้างแผนการจัดการเรียนรู้** (สีฟ้า) — เข้าสู่โหมด Wizard / All-in-One
  2. **สร้างเกณฑ์รูบริกสกอร์** (สีม่วง) — อัปโหลด `.docx` เพื่อสร้างเกณฑ์ประเมินหลายเครื่องมือ
  3. **สร้างโครงการจัดการเรียนรู้** (สีเขียวมรกต) — สร้างเอกสารโครงสร้างรายวิชา 5 ส่วน
  4. **สร้างแผนจากโครงสร้างรายวิชา (`.docx`)** (สีคราม Indigo · BYOK โหมดด่วน) — เจนแผนทั้งเทอมทีเดียว
  5. **EduPlan Class (เบต้า)** (สีส้มทอง Amber) — เปิด `./classroom.html` จัดการห้องเรียนและเช็คชื่อ
  6. **การจัดเก็บข้อมูล / คลังไฟล์เอกสาร** (สีฟ้า-สเลต) — แสดง **Live Badge** นับจำนวน `X ไฟล์ • Y โฟลเดอร์` อัปเดตทันทีเมื่อมีการเซฟหรือลบ
- **ปุ่ม Preset ตัวอย่างรวดเร็ว:** 4 ตัวอย่างพร้อมกรอกฟอร์มทันที (ภาษาไทย ป.1, คณิตศาสตร์ ป.1, วิทยาศาสตร์ ม.1, ปฐมวัย อ.2)
- **ระบบจัดการ API Key ส่วนตัว — BYOK (`#settings-modal-overlay`):**
  - **Persistent Single Source of Truth (`src/gemini.ts`):** ใช้ Canonical Keys ใน `localStorage` ได้แก่ `EDUPLAN_BYOK_API_KEY`, `EDUPLAN_BYOK_ENABLED`, `EDUPLAN_BYOK_VERIFIED` พร้อมระบบ **Auto-Migration** ย้ายค่าจาก Key รุ่นเก่าอัตโนมัติ
  - **Hydrate อัตโนมัติ:** โหลดหน้าเว็บหรือเปิด Modal จะเติมคีย์และสถานะสวิตช์ที่บันทึกไว้ทันที พร้อม Badge `บันทึกคีย์ไว้ในเครื่องแล้ว • พร้อมใช้งาน` โดยไม่ยิง API ตรวจสอบซ้ำ และ **ไม่ล้างคีย์ทิ้ง** เมื่อเจอ Error ชั่วคราว (429/503/เน็ตหลุด)
  - **ปุ่มล้างคีย์โดยตั้งใจ (`#byok-clear-key-btn`):** ใช้ไอคอน Vector SVG (Trash2 ไร้ Emoji) สำหรับลบคีย์ออกจากเครื่องเองเมื่อต้องการ
  - **คู่มือ Carousel 4 ขั้นตอน:** แสดงภาพ/วิดีโอ (`.gif`/`.mp4`) สอนขอ Gemini API Key ฟรีจาก Google AI Studio
  - **BYOK Model Inspector:** ดึงรายชื่อโมเดลที่คีย์ของผู้ใช้เรียกได้จริง ทดสอบทีละโมเดล และจัดลำดับโมเดลสำหรับโหมด `fast` / `precision`
- **หน้าต่างผู้ดูแลระบบ (`#admin-modal`):** ปลดล็อกด้วยรหัสผ่านที่ตรวจแบบ SHA-256 Hash สำหรับปรับลำดับโมเดลส่วนกลาง (`kpa` / `fast` / `precision`) และจัดเก็บลง Cloudflare KV (`CONFIG_KV`) พร้อมปุ่ม Reset กลับค่าเริ่มต้น
- **Telemetry & Privacy:** ส่งสถิติการใช้งานเชิงวิจัยไปยัง Google Apps Script (`src/telemetry.ts`) และมีลิงก์ไปยัง `./privacy.html` (นโยบายความเป็นส่วนตัว TH/EN)

---

### 2.2 โมดูลที่ 1: ระบบสร้างแผนการจัดการเรียนรู้ 11 หัวข้อ วPA (`src/main.ts`, `src/templates.ts`, `src/exporter.ts`)

#### การกรอกข้อมูลและฐานข้อมูลหลักสูตร
- **Dual-Mode Form:** สลับไปมาระหว่าง **Step-by-Step Wizard** (ทีละขั้น) กับ **All-in-One Form** (หน้าเดียวครบ) โดยซิงก์ค่าทุกช่องและบันทึก Draft ลง `localStorage` (`eduplan_ai_draft`) อัตโนมัติ
- **ช่องกรอกครบหัวแผน:** ระดับชั้น, กลุ่มสาระการเรียนรู้, รหัสวิชา, ชื่อรายวิชา, ชื่อหน่วยการเรียนรู้, **จำนวนชั่วโมงต่อหน่วยการเรียนรู้** (`#wizard-unit-hours` / `#aio-unit-hours`), ชื่อแผน, เรื่องที่สอน, เวลาเรียนต่อแผน, ภาคเรียน, ปีการศึกษา, วันที่สอน, ชื่อโรงเรียน, ชื่อ-ตำแหน่งผู้สอน
- **ฐานข้อมูลหลักสูตร (`public/data/curriculum.json`):** ครอบคลุมครบ 8 กลุ่มสาระ ป.1–ม.6 (กว่า 2,598 ตัวชี้วัด) และพัฒนาการ 4 ด้านระดับปฐมวัย (อ.1–อ.3) พร้อมช่องค้นหาและเลือกหลายตัวชี้วัด/มาตรฐานได้ทันที
- **ตัวช่วยร่างอัจฉริยะ:**
  - ปุ่ม **AI Draft K-P-A** ร่างจุดประสงค์ความรู้ (K), ทักษะกระบวนการ (P), คุณลักษณะ (A) ให้อัตโนมัติในโหมด `kpa`
  - เลือกวิธีสอนมาตรฐานได้ 9 รูปแบบ (`Active Learning`, `5E`, `PBL Project`, `STEM/STEAM`, `GPAS 5 Steps`, `PBL Problem`, `Game-Based Learning`, `Design Thinking`, หรือ `กำหนดเอง`) + สมรรถนะสำคัญ 5 ด้าน + แนวทางแผน
  - เลือกระดับความละเอียดการสร้างได้ 2 โหมด: **โหมดด่วน (`fast`)** และ **โหมดละเอียดสูง (`precision`)**

#### กฎภาษาและโครงสร้างเอกสารที่ล็อกไว้ใน Prompt ทุกโหมด (`src/templates.ts`)
1. **`STRICT_KPA_RULES` (จุดประสงค์ K-P-A):**
   - ทุกข้อต้องเป็นประโยคสมบูรณ์ขึ้นต้นด้วย **`"นักเรียน..."`** เสมอ (`ประธาน + กริยา + กรรม (+ เกณฑ์)`)
   - **ห้ามใช้คำว่า `"และ"`** ในประโยคจุดประสงค์เด็ดขาด หากมีหลายพฤติกรรม/คุณลักษณะต้องแยกเป็นข้อย่อย `1.`, `2.`, `3.`
2. **`STRICT_ACTIVITY_SUBJECT_RULES` (กิจกรรมการเรียนรู้ข้อ 7):**
   - ระบุประธานชัดเจนทุกขั้นตอน ห้ามเขียนประโยคลอยๆ
   - ยึด **`"นักเรียน"`** เป็นประธานหลัก (Student-Centered Learning) และใช้ **`"ครู"`** นำเฉพาะขั้นนำเข้าสู่บทเรียน อธิบายเนื้อหาหลัก ตั้งคำถามกระตุ้น หรือมอบหมาย/ประเมินผล
3. **`STRICT_EVALUATION_TABLE_RULES` + `normalizeEvaluationRows()` (ข้อ 9 การวัดผลประเมินผล):**
   - **ล็อกตารางเป็น 3 แถวพอดีเสมอ:** แถว 1 `ด้านความรู้ (K)`, แถว 2 `ด้านทักษะและกระบวนการ (P)`, แถว 3 `ด้านคุณลักษณะอันพึงประสงค์ (A)` (ด้านละ 1 วิธีการวัด + 1 เครื่องมือวัด + 1 เกณฑ์การวัด)
   - รวมจุดประสงค์หลายข้อของด้านเดียวกันไว้ในเซลล์เดียวกันโดยขึ้นบรรทัดใหม่ (`\n`) ตรงตามข้อ 4 ทุกข้อ
   - **รองรับ 2 กรณี:** กรณี K และ P วัดด้วยชิ้นงาน/ใบงานเดียวกันให้ระบุ `วิธีการวัด` และ `เครื่องมือวัด` ข้อความตรงกันเป๊ะเพื่อให้ระบบสร้าง Rubric ยุบรวมอัตโนมัติ และกรณีแยก 3 เครื่องมือชัดเจน
   - **ตัวกรองกันหลุดฝั่ง Client (`normalizeEvaluationRows`):** หาก AI แตกแถวเกิน 3 แถว ระบบจะตรวจจับด้านแล้วยุบรวมกลับเป็น 3 แถวมาตรฐานพร้อม Deduplicate บรรทัดจุดประสงค์ให้อัตโนมัติ

#### รูปแบบเอกสาร A4 Preview, แก้ไขสด และการส่งออก (`src/exporter.ts`)
- **ส่วนหัวแผนมาตรฐานใหม่:** หัวเรื่อง `แผนจัดการเรียนรู้` กึ่งกลาง ตัวหนา `TH SarabunPSK` 18pt + ตารางไร้ขอบ **5 แถว × 2 คอลัมน์** (`FIXED` กว้าง 9,000 DXA: ซ้าย 5,400 / ขวา 3,600) + เส้นประคั่นกึ่งกลาง พร้อม **Smart Sanitization** ป้องกันคำนำหน้า/คำลงท้ายซ้ำ (เช่น ไม่เกิด `หน่วยการเรียนรู้ที่ หน่วยการเรียนรู้ที่ 1` หรือ `จำนวน 7 ชั่วโมง ชั่วโมง`)
- **ครบ 11 หัวข้อมาตรฐานราชการ:** (1) มาตรฐานฯ (2) ตัวชี้วัด (3) สาระสำคัญ (4) **`4. จุดประสงค์การเรียนรู้`** แบบรวมเรียงเลขต่อเนื่อง `1., 2., 3.` ต่อท้ายวงเล็บ `(K)`, `(P)`, `(A)` โดยไม่แยกหัวข้อย่อยด้าน (5) สาระการเรียนรู้ (6) สมรรถนะสำคัญฯ (7) กิจกรรมการเรียนรู้แบบย่อหน้าตามระเบียบสารบรรณ (8) สื่อและแหล่งเรียนรู้ (9) ตารางการวัดผล 3 แถวรองรับหลายบรรทัด (10) กิจกรรมเสนอแนะ/งานที่มอบหมาย (11) บันทึกหลังสอนพร้อมระยะ Tab มาตรฐานและช่องลงชื่อ
- **เครื่องมือหน้าพรีวิว:** แก้ไขข้อความสดทุกจุด (`contenteditable`), กล่อง **AI Refine** สั่งปรับแก้แผนเฉพาะจุด, คัดลอก Rich-Text ลง Word (ทั้งแผนหรือแยกทีละส่วน ข้อ 0–11), พิมพ์ PDF (`@media print`), ดาวน์โหลดไฟล์ **`.docx`** ฟอนต์ `TH SarabunPSK` แท้ (ล้างสระลอยด้วย `cleanThaiText()`), และปุ่ม **`จัดเก็บไฟล์`** ลง Local Document Vault

---

### 2.3 โมดูลที่ 2: ระบบสร้างเกณฑ์รูบริกสกอร์แบบหลายเครื่องมือ (`src/main.ts`, `src/templates.ts`, `src/rubricExporter.ts`)
- **Zero-Server `.docx` Extraction (`extractRubricContextFromDocxHtml`):** อ่านไฟล์แผนการสอน `.docx` ในเบราว์เซอร์ด้วย `mammoth` แบบ 2 ชั้น (จับตารางข้อ 9 `section_9` ก่อน หากไม่พบจะสลับไปอ่านทั้งแผน `full_plan_fallback`) รองรับข้อ 4 แบบเรียงข้อต่อเนื่องที่ลงท้ายด้วย `(K)`, `(P)`, `(A)`
- **Multi-Instrument Auto-Grouping (`MultiRubricData` + `normalizeAndMergeRubrics`):**
  - สร้างเกณฑ์รูบริกแยก **1 ตารางต่อ 1 เครื่องมือการวัด** ครอบคลุมครบทั้ง K, P, A
  - หากด้าน K และ P ใช้เครื่องมือวัดเดียวกัน (ชื่อเครื่องมือตรงกันจากข้อ 9) ระบบจะยุบรวมเป็นตารางเดียวและระบุ `domains: ['K', 'P']` อัตโนมัติ
  - แยกประเด็นการประเมิน (`aspect`) เป็นคำสั้นกระชับทีละประเด็นเดี่ยว พร้อมเกณฑ์คำอธิบายระดับคุณภาพชัดเจน
- **การปรับแต่งและส่งออก:** เลือกระดับคุณภาพได้ **3, 4 (มาตรฐาน วPA), หรือ 5 ระดับ**, แก้ไขข้อความสดทุกช่อง, กล่อง **AI Refine** ปรับแก้เฉพาะจุดพร้อมปุ่มย้อนกลับเวอร์ชันก่อนหน้า, คัดลอกรายตาราง / คัดลอกทั้งหมด (Rich-Text ลง Word), ดาวน์โหลด `.docx` (ตารางเกณฑ์รูบริก + ตารางเกณฑ์การให้คะแนนไร้เส้นขอบ), และจัดเก็บลง Local Document Vault (รองรับทั้ง `MultiRubricData` รุ่นใหม่และ `RubricData` รุ่นเก่าในคลัง)

---

### 2.4 โมดูลที่ 3: ระบบสร้างโครงการจัดการเรียนรู้ระยะยาว 5 ส่วน (`src/longTermModule.ts`, `src/longTermTemplates.ts`, `src/longTermExporter.ts`)
- **การกรอกข้อมูล & หลักสูตร:** เลือกกลุ่มสาระผ่านการ์ด + Modal Drawer เลือกตัวชี้วัดจาก `curriculum.json`, คำนวณจำนวนชั่วโมงรวมและหน่วยกิตอัตโนมัติ, มีปุ่ม AI Draft K-P-A ที่ล็อกตาม `STRICT_KPA_RULES` และบันทึก Draft อัตโนมัติ (`eduplan_longterm_draft`)
- **เอกสารราชการครบ 5 ส่วนมาตรฐาน:**
  1. **ส่วนที่ 1:** คำอธิบายรายวิชา มาตรฐาน/ตัวชี้วัด และจุดประสงค์การเรียนรู้ K-P-A
  2. **ส่วนที่ 2:** โครงสร้างโครงการจัดการเรียนรู้ระยะยาว (ตาราง 6 คอลัมน์ กว้าง 9,000 DXA: `หน่วยที่ | ชื่อหน่วยการเรียนรู้ | สาระสำคัญ / สาระการเรียนรู้ | มาตรฐาน / ตัวชี้วัด | เวลา (ชม.) | คะแนน` พร้อมแถวปฐมนิเทศ, จิตพิสัย, สอบปลายภาค และแถวรวม)
  3. **ส่วนที่ 3:** ตารางแผนการจัดการเรียนรู้รายสัปดาห์ (ตาราง 8 คอลัมน์ พร้อมแถวคั่นกลุ่มแผนสีพื้น `#F1F5F9` และกิจกรรมตาม `STRICT_ACTIVITY_SUBJECT_RULES`)
  4. **ส่วนที่ 4:** ตารางวิธีจัดเก็บคะแนน (คะแนนระหว่างเรียน 80 / สอบปลายภาค 20 รวม 100 คะแนน)
  5. **ส่วนที่ 5:** ตารางเกณฑ์การตัดสินผลการเรียน (ระดับเกรด 4, 3.5, 3, 2.5, 2, 1.5, 1, 0, ร, มส)
- **การส่งออก & Vault:** แก้ไขสดบน A4 Preview, ล้างสระลอย/วรรคขาดด้วย `cleanThaiText()` (`NFC`), คัดลอก Rich-Text ลง Word (ทั้งฉบับหรือแยกส่วนที่ 1–5), พิมพ์ PDF, ดาวน์โหลด `.docx`, และปุ่ม **`จัดเก็บไฟล์`** ลงคลังเอกสาร

---

### 2.5 โมดูลที่ 4: ระบบสร้างแผนจากโครงสร้างรายวิชา `.docx` แบบชุด (`src/structureParser.ts`, `src/batchQueue.ts`, `src/batchStructureView.ts`, `src/batchExporter.ts`)
- **Strict BYOK Gatekeeper:** ตรวจสิทธิ์ API Key ส่วนตัวผ่าน `getByokConfig()` จากแหล่งเดียว บังคับรันเฉพาะ **BYOK โหมดด่วน (`callGeminiByokFastOnly`)** เพื่อไม่กินโควตาส่วนกลาง
- **Dual-Mode Parser + Two-Tier Unit & Unit Hours Extractor (`src/structureParser.ts`):**
  - **ชั้นที่ 1 (Zero-Token DOM Parser):** แปลง `.docx` ด้วย `mammoth` (ตัดรูปภาพออก), แกะตารางแผนรายสัปดาห์ 8 คอลัมน์, ยุบรวมแผน `(ต่อ)` ข้ามสัปดาห์, นับชั่วโมงต่อแผน, ทำความสะอาดชื่อรายวิชาและชื่อผู้สอนไม่ให้ติดข้อมูลส่วนเกิน (`cleanExtractedCourseName` / `cleanExtractedTeacherName`), และเติมคำอธิบายมาตรฐาน/ตัวชี้วัดจาก `curriculum.json` โดยไม่เสีย Token AI
  - **ระบบสกัด "ชื่อหน่วยการเรียนรู้" และ "ชั่วโมงต่อหน่วย" แบบ 2 ลำดับความสำคัญ (`extractUnitCatalogFromDom`):**
    - **ลำดับที่ 1 (`eduplan-standard`):** ตรวจจับตารางโครงสร้างหน่วย 6 คอลัมน์ของเว็บ EDUPLAN (`หน่วยที่ | ชื่อหน่วยการเรียนรู้ | ... | เวลา (ชม.)`) เป็นอันดับแรก ข้ามแถวที่ไม่ใช่หน่วย (`colspan >= 4`, `ปฐมนิเทศ`, `การเข้าชั้นเรียน`, `จิตพิสัย`, `สอบกลางภาค`, `สอบปลายภาค`, `รวม`)
    - **ลำดับที่ 2 (`general-fallback`):** เมื่อไม่ใช่ไฟล์ EDUPLAN จะสแกนตารางโครงสร้างภายนอกและข้อความ/Key-Value ที่มีคำสำคัญ `ชื่อหน่วยการเรียนรู้` / `หน่วยการเรียนรู้` / `ชั่วโมงต่อหน่วย` / `เวลาเรียน (ชม.)` / `เวลา (ชั่วโมง)`
    - **Smart Matching 3 ระดับ (`matchPlanToUnitCatalog`):** จับคู่เข้าแต่ละแผนตามลำดับความแม่นยำ (1) เลขหน่วยชัดเจน (`หน่วยที่ X` ไม่สับสนกับ `แผนที่ X`) -> (2) ชื่อหน่วย Exact/Substring -> (3) Keyword Overlap (`Intl.Segmenter('th')` + 4-gram + รหัสตัวชี้วัด Tie-breaker) + Fallback แถวคั่นกลุ่มแผนสำหรับสัปดาห์ต่อเนื่อง ส่วนแผนพิเศษ (`ปฐมนิเทศ`, `สอบกลางภาค`, `สอบปลายภาค`) จะล็อก `unitHours = "......"` เสมอ
  - **ชั้นที่ 2 (AI Smart Extractor Fallback):** หากไฟล์ต้นฉบับไม่มีตาราง 8 คอลัมน์มาตรฐาน จะใช้ AI โหมดด่วนสกัดโครงสร้างตาม `STRICT_KPA_RULES` พร้อม Post-Enrichment ด้วย DOM `UnitCatalog`
- **Workspace & Plan Inspector Modal:**
  - การ์ดตั้งค่าข้อมูลรายวิชาและค่าเริ่มต้นส่วนหัวแผน (ซิงก์อัตโนมัติเข้าทุกแผน)
  - การ์ดรายแผนแสดงชัดเจนทั้ง `แผนที่`, `สัปดาห์`, `ชม./แผน`, ป้าย **`ชั่วโมงต่อหน่วย: X ชม.`**, `ชื่อหน่วยการเรียนรู้`, `ตัวชี้วัด`, ปุ่มเลือกทั้งหมด / ยกเลิกทั้งหมด / **ข้ามแผนปฐมนิเทศและสอบอัตโนมัติ**
  - **Plan Inspector Modal (`#bs-inspector-modal`):** หน้าต่างขนาดกว้าง (`max-w-6xl`, Auto-Grow Textarea) ดูและแก้ไขข้อมูลตั้งต้นครบ **9 หมวด** (มาตรฐาน/ตัวชี้วัด, หน่วยการเรียนรู้, ชั่วโมงต่อหน่วย, ชื่อเรื่อง, ชั่วโมงต่อแผน, K/P/A แยก 3 ช่องอิสระ, สาระสำคัญ, วิธีสอน, สื่อ, การวัดผล) ซิงก์ค่าลง `generatedPlan` ทันทีที่บันทึก
- **Sequential Background Queue (`src/batchQueue.ts`):**
  - จัดเก็บ State ลง IndexedDB (`eduplan_batch_structure_db`) อัตโนมัติ กู้คืนงานค้างได้แม้รีเฟรชหน้า
  - ประมวลผลทีละ 1 แผน (พัก 2.5 วินาทีกัน Rate Limit), Auto-Resume นับถอยหลัง 15 วินาทีเมื่อติด HTTP 429 (หรือ 8 วินาทีเมื่อติด 503/Network), และแสดง **Floating Status Bar** มุมขวาล่างข้ามทุกหน้า
- **Batch A4 Preview, Export & Vault:** พรีวิว A4 แก้ไขสด/คัดลอกแยกหัวข้อ 1–11 รายแผน, ดาวน์โหลดรายแผน `.docx` หรือดาวน์โหลดรวมเป็น **`.zip`** ด้วย `PizZip`, ปุ่ม **`จัดเก็บไฟล์`** รายแผน และปุ่ม **`จัดเก็บแผนที่เสร็จแล้วทั้งหมดเข้าคลัง`** ทีเดียวลงโฟลเดอร์ปลายทาง

---

### 2.6 โมดูลที่ 5: EduPlan Class — ระบบจัดการห้องเรียน (`classroom.html`, `src/classroom/*`)
- **ฐานข้อมูล Offline-First (`src/classroom/db.ts`):** Dexie IndexedDB ชื่อ `eduplan_classroom` 5 ตาราง (`classrooms`, `students`, `sessions`, `assignments`, `tombstones`) ใช้งานได้แม้ไม่มีอินเทอร์เน็ต
- **Persistent Google Login (`src/classroom/googleAuth.ts` + `worker/worker.js`):**
  - ใช้ **Google OAuth 2.0 Authorization Code Flow** ร่วมกับ **AES-256-GCM Stateless Refresh Token** ผ่าน Cloudflare Worker (ไม่เก็บ `client_secret` หรือ Plaintext `refresh_token` บน Client)
  - ล็อกอินครั้งเดียวค้างถาวร ต่ออายุ Access Token อัตโนมัติแบบไร้รอยต่อภายใต้ **5 Public-Safe Scopes** (`openid`, `email`, `profile`, `drive.file`, `drive.appdata`)
- **ExcelJS Engine & Multi-Color Column Mapper (`excelService.ts`, `ColumnMapperModal.ts`):**
  - สร้างห้องได้ 3 วิธี: พิมพ์รายชื่อเอง, นำเข้าไฟล์ `.xlsx`, หรือเชื่อม Google Sheet ที่มีอยู่แล้ว
  - อ่าน Merged Cells (`buildMergeLayout`), เลือกแถวหัวตารางและแมปคอลัมน์ 6 สีแบบเห็นภาพจริง, และส่งออกไฟล์ `.xlsx` 3 แท็บฟอนต์ `TH SarabunPSK`
- **เช็คชื่อ, ติดตามงาน & Master Roster Sync (`AttendanceTab.ts`, `AssignmentsTab.ts`, `SettingsTab.ts`):**
  - เช็คชื่อรายวัน/คาบ รองรับ 3 โหมดหัวคอลัมน์ (วันที่, ครั้งที่, กำหนดเอง)
  - จัดการงานและคะแนน จัดสรรคอลัมน์จาก `assignmentStartCol` ผ่าน `findNextAvailableAssignmentColumn()` รองรับทั้งโหมด 1 คอลัมน์และ 2 คอลัมน์ (สถานะ + คะแนน)
  - เพิ่ม/แก้ไขรายชื่อนักเรียนแล้วซิงก์เข้าชีตต้นฉบับ (`pushCustomRosterToSheet` + `insertDimension`) โดยไม่ทับเซลล์สูตรคำนวณ
- **Google Sheets Source-of-Truth Live Sync (`googleSheets.ts`, `realtimeSync.ts`, `TopBar.ts`):**
  - `pullRoomFromGoogleSheet()` ดึงข้อมูลทุกแท็บด้วย `values:batchGet` (`FORMATTED_VALUE`)
  - ดึงสด 3 จังหวะ: (1) คลิกเข้าห้องเรียน (2) สลับแท็บ/กลับมาโฟกัสหน้าจอ (`visibilitychange` & `focus` Debounce 3 วิ) + Smart Polling ทุก 12 วินาที (3) ปุ่มซิงก์แบบ Pull-First พร้อม Conflict Banner แจ้งเตือนเมื่อข้อมูลในชีตมีการเปลี่ยนแปลง
- **ผู้ร่วมสอน RBAC & Mobile UX (`CollaboratorModal.ts`, `classroom.css`, `TopBar.ts`):**
  - เชิญครูผู้ร่วมสอนได้สูงสุด 5 คนต่อห้อง แบ่งสิทธิ์ `owner`, `creator`, `assistant`, `viewer` และรับห้องเรียนร่วมผ่าน Google Picker (`eduplan_shared_rooms.json`)
  - หน้าจอมือถือ (`<= 768px`) ปรับเป็น Mobile Card Layout อ่านชื่อนักเรียนเต็มบรรทัด, ใช้ Vector SVG 100% ไร้ Emoji, และมี **Spotlight Tour แนะนำการใช้งาน 23 ขั้นตอน**

---

### 2.7 โมดูลที่ 6: EduPlan Local Document Vault — คลังจัดเก็บเอกสารในเครื่อง (`src/vault/*`)
- **ฐานข้อมูลแยกอิสระ (`vaultDb.ts`):** Dexie IndexedDB ชื่อ `eduplan_vault_db` 2 ตาราง (`folders`, `files`) เก็บ Deep Clone แยกขาดจากหน้าเจนหลัก, มี `isDescendantFolder()` ป้องกัน Infinite Cycle เมื่อย้ายโฟลเดอร์, มี `deleteFolder(id, deleteContents)` ภายใน Transaction, และ Pub/Sub `onVaultChange` อัปเดต Badge หน้าหลักทันที
- **Modal จัดเก็บไฟล์กลาง (`saveModal.ts`):** ใช้ร่วมกันทั้ง 4 เมนูเจนเอกสาร (`openSaveToVaultModal`) และโหมดเก็บทั้งชุด (`openSaveBatchToVaultModal`) แก้ชื่อไฟล์ เลือกโฟลเดอร์แบบ Nested Tree หรือสร้างโฟลเดอร์ใหม่พร้อมเลือกสีได้ทันทีจากใน Modal
- **หน้าจัดการคลัง (`vaultView.ts`, `folderModal.ts`, `contextMenu.ts`, `vault.css`):**
  - **ค้นหา & กรอง:** ค้นหาแบบเรียลไทม์ข้ามทุกโฟลเดอร์ (ชื่อไฟล์/โฟลเดอร์/รายวิชา/ระดับชั้น พร้อมแสดง Path) + ตัวกรองเมนูต้นทาง 5 ปุ่ม (`ทั้งหมด`, `แผน 11 หัวข้อ`, `เกณฑ์รูบริก`, `โครงการระยะยาว`, `แผนจากโครงสร้างรายวิชา`)
  - **โฟลเดอร์ & การนำทาง:** โฟลเดอร์ซ้อนไม่จำกัดชั้น (10 สี Preset + Color Picker + Live Preview), แถบ Breadcrumb ที่ทำหน้าที่เป็น Drop Zone, และระบบย้อนกลับทีละขั้น (Step-by-Step Back ทั้งปุ่ม UI และปุ่ม Back เบราว์เซอร์/มือถือผ่าน `popstate`)
  - **Drag & Drop + Context Menu:** ลากไฟล์/โฟลเดอร์ย้ายได้ทันทีพร้อมกรอบเส้นประสีน้ำเงิน และคลิกขวา/ปุ่ม `⋮` สำหรับ `เปิดดู`, `ดาวน์โหลด (.docx)`, `ข้อมูลไฟล์` (วันเวลา พ.ศ. + ป้ายต้นทาง + Full Path), `เปลี่ยนชื่อ/สี`, `ย้ายโฟลเดอร์`, `ลบ` (Modal เตือนจำนวนโฟลเดอร์ย่อย/ไฟล์ พร้อม Checkbox ลบข้างในถาวรที่ค่าเริ่มต้นไม่ติ๊ก)
- **Unified Fullscreen A4 Viewer & Live Editor (`vaultViewer.ts`):**
  - เปิดดูและแก้ไขสด (`contenteditable`) ในรูปแบบกระดาษ A4 (`TH SarabunPSK`) ครบทั้ง 3 ชนิดเอกสาร (`lesson_plan`, `rubric` ทั้ง Multi & Legacy, `long_term`)
  - คัดลอกทั้งหมด (สำหรับ Word), คัดลอกทีละส่วน (แผนข้อ 1–11 / รูบริกรายตารางและประเด็น / โครงการส่วนที่ 1–5), พิมพ์ PDF (`body.vault-viewer-printing`), ดาวน์โหลด `.docx` จากค่าที่เพิ่งแก้, และปุ่ม **`บันทึกทับไฟล์เดิม`** ลง `eduplan_vault_db` พร้อมเตือนหากมีแก้ไขค้างก่อนปิด
- **Backup & Restore (`vaultBackup.ts`):**
  - **Export `.json`:** ดาวน์โหลด `EduPlan_Vault_Backup_YYYY-MM-DD.json` (`app: "eduplan-vault"`, `schemaVersion: 1`)
  - **Import `.json`:** ตรวจขนาดไม่เกิน 25 MB, ตรวจ Schema เข้มงวด, ล้าง Prototype Pollution (`stripDangerousKeys`), เลือกได้ 2 โหมดคือ **Merge (แนะนำ — รีแมป UUID + `parentId`/`folderId` อัตโนมัติ)** และ **Replace (เตือนสีแดงก่อนล้างทับทั้งหมด)**

---

## 3. สถาปัตยกรรม AI, ความปลอดภัย และ CI/CD (AI, Security & Deployment)

### 3.1 Tiered AI Gateway (`src/config.ts`, `src/gemini.ts`, `worker/worker.js`)
- **Tiered Model Routing:** แยกชุดโมเดลตามลักษณะงานเป็น 3 ระดับ (`kpa` สำหรับร่างจุดประสงค์ไว, `fast` สำหรับเจนแผนทั่วไป/Batch, `precision` สำหรับแผนละเอียดสูง) พร้อมระบบ Waterfall Cascade ข้ามโมเดลอัตโนมัติเมื่อติดโควตา
- **Zero-Wait Multi-Key Failover (`worker/worker.js`):** หมุนเวียนคีย์ส่วนกลาง 1–10 ภายใน 0ms เมื่อเจอ HTTP 429 และคุมลำดับโมเดลส่วนกลางผ่าน Cloudflare KV (`CONFIG_KV`)
- **BYOK Dual-Path:** ผู้ใช้ที่ใส่คีย์ส่วนตัวจะยิงตรงเข้า Google Gemini REST API โดยไม่ผ่านคีย์ส่วนกลาง (ในโหมดทั่วไปมี Auto-Fallback กลับ Worker เมื่อคีย์ส่วนตัวติด 429 ส่วนโหมด Batch บังคับ `callGeminiByokFastOnly`)

### 3.2 ความปลอดภัยเชิงลึกทั่วทั้งระบบ (Security Hardening)
- **Zero Secret Leak:** ไม่มี API Key หรือ Google Client Secret ในซอร์สโค้ดฝั่ง Frontend; Refresh Token ถูกเข้ารหัสด้วย AES-256-GCM ฝั่ง Cloudflare Worker
- **XSS & Injection Defense:** กรอง HTML ด้วย `escapeHtml()` ทุกจุดเรนเดอร์พรีวิว/ตาราง/กิจกรรม, กรองสีโฟลเดอร์ด้วย `sanitizeHexColor()`, ล้าง Prototype Pollution (`__proto__`/`constructor`/`prototype`) ตอนนำเข้า Backup, ใช้ `valueInputOption: 'RAW'` กัน Formula Injection ใน Google Sheets, กรอง URL ด้วย `safeHttpsUrl()`, และใส่ `rel="noopener noreferrer"` ทุกลิงก์ภายนอก

### 3.3 CI/CD Deployment (`.github/workflows/deploy.yml`)
- **Multi-Page Build & Deploy สู่ GitHub Pages:** แยกเป็น 2 Job (`build` -> `deploy` ด้วย `needs: build`, `cancel-in-progress: false`), รัน `npm ci` + `npm run build` (`tsc && vite build`), อัปโหลด Artifact ด้วย `actions/upload-pages-artifact@v4`, และ Deploy ด้วย `actions/deploy-pages@v4`

---

## 4. แผนผังและสารบัญไฟล์ในโปรเจกต์ (Project Directory & File Inventory)

```text
Eduplan/
├── .github/workflows/
│   └── deploy.yml                    # CI/CD: 2-Job Build & Deploy GitHub Pages (upload-pages-artifact@v4 + deploy-pages@v4)
├── public/
│   ├── data/
│   │   └── curriculum.json           # [ห้ามแก้] ฐานข้อมูลหลักสูตรแกนกลาง 2551/2560 (8 กลุ่มสาระ + ปฐมวัย)
│   ├── fonts/                        # ฟอนต์ TH Sarabun (4 สไตล์: Regular/Bold/Italic/BoldItalic)
│   ├── guides/                       # ภาพ/วิดีโอแนะนำตั้งค่า BYOK 4 ขั้นตอน (.gif/.mp4)
│   ├── icons/                        # ไอคอนหลักแอป (icon.png, ICON_Name.jpg)
│   ├── templates/
│   │   └── Template_EDUPlan.docx     # [ห้ามแก้] แม่แบบเอกสาร Word แผนการสอน
│   ├── googled1de89f0001188ac.html   # ไฟล์ยืนยัน Google Search Console
│   ├── privacy.html                  # นโยบายความเป็นส่วนตัว (TH/EN) สำหรับ Google OAuth Verification
│   └── .nojekyll                     # ปิด Jekyll บน GitHub Pages
├── src/
│   ├── classroom/                    # โมดูล EduPlan Class (classroom.html)
│   │   ├── components/
│   │   │   ├── AssignmentsTab.ts     # จัดการงาน, คะแนน และคำนวณ assignmentStartCol
│   │   │   ├── AttendanceTab.ts      # เช็คชื่อรายวัน/คาบ และโหมดหัวคอลัมน์ 3 แบบ
│   │   │   ├── ClassroomHub.ts       # คลังห้องเรียน, Wizard สร้างห้อง, รับห้องเรียนร่วม
│   │   │   ├── CollaboratorModal.ts  # จัดการผู้ร่วมสอนสูงสุด 5 คน (RBAC)
│   │   │   ├── ColumnMapperModal.ts  # แมปคอลัมน์ 6 สี + Merged Cells Preview
│   │   │   ├── SettingsTab.ts        # แก้ไขห้อง, Master Roster Sync, Mapping Preview
│   │   │   └── TopBar.ts             # Two-Tier TopBar, Pull-First Sync & Spotlight Tour 23 ขั้นตอน
│   │   ├── classroom.css             # สไตล์ EduPlan Class + Mobile Card Responsive + Tour Spotlight
│   │   ├── db.ts                     # Dexie IndexedDB (eduplan_classroom 5 ตาราง + Tombstones)
│   │   ├── excelService.ts           # ExcelJS Import/Export .xlsx 3 แท็บฟอนต์ TH SarabunPSK
│   │   ├── googleAuth.ts             # OAuth 2.0 Authorization Code + AES-256-GCM Refresh Token ผ่าน Worker
│   │   ├── googleSheets.ts           # Sheets batchGet Live Pull, Roster Sync, Google Picker, AppData
│   │   ├── main.ts                   # Router, Auto-Pull เข้าห้องเรียน และ Lifecycle Controller
│   │   ├── realtimeSync.ts           # Smart Polling (12s), Visibility/Focus Sync (3s) & Conflict Banner
│   │   └── types.ts                  # Types, Column Parser, Merge Layout & Vector SVG Icons
│   ├── vault/                        # โมดูล EduPlan Local Document Vault (#vault-view)
│   │   ├── vaultDb.ts                # Dexie eduplan_vault_db (folders, files), Deep Clone, Cycle Guard
│   │   ├── vaultBackup.ts            # Export/Import Backup .json (Merge UUID Remap, Replace, Prototype Guard)
│   │   ├── saveModal.ts              # Modal จัดเก็บไฟล์รายชิ้น & Batch Save All + สร้างโฟลเดอร์ใน Modal
│   │   ├── folderModal.ts            # Modal สร้าง/ตกแต่งสีโฟลเดอร์ + Safe Delete Modal + SVG Icons & Toast
│   │   ├── contextMenu.ts            # Custom Right-Click / Kebab Context Menu + File Info / Rename / Move
│   │   ├── vaultViewer.ts            # Unified Fullscreen A4 Viewer & Live Editor (lesson_plan, rubric, long_term)
│   │   ├── vaultView.ts              # Workspace คลังเอกสาร (Search, Filter 5 เมนู, Breadcrumb Drop Zone, Drag & Drop)
│   │   └── vault.css                 # สไตล์ Vault, Drag Highlight, Context Menu & Print Isolation
│   ├── batchExporter.ts              # ซิงก์หัวแผนล่าสุดและส่งออก Batch .docx และ .zip (PizZip)
│   ├── batchQueue.ts                 # คิวสร้างแผนเบื้องหลัง (Dexie eduplan_batch_structure_db) & Auto-Resume 429
│   ├── batchStructureView.ts         # Workspace โครงสร้างรายวิชา, BYOK Gatekeeper, Inspector 9 หมวด, A4 Preview
│   ├── config.ts                     # Worker Endpoint, Tiered Models (kpa/fast/precision), Storage Keys, Admin Hash
│   ├── curriculum.ts                 # โหลด ค้นหา และคัดกรองตัวชี้วัดจาก curriculum.json
│   ├── exporter.ts                   # ส่งออก .docx & Rich-Text แผน 11 หัวข้อ (หัวแผน 5 แถว, ข้อ 4 รวม, ข้อ 9 ล็อก 3 แถว)
│   ├── gemini.ts                     # Gemini Client, Persistent BYOK Store (+Auto-Migration), Admin KV API
│   ├── longTermExporter.ts           # ส่งออก .docx โครงการระยะยาว 5 ส่วน, cleanThaiText & คัดลอกแยกรายส่วน 1–5
│   ├── longTermModule.ts             # Controller โครงการระยะยาว 5 ส่วน, A4 Preview & Vault Save
│   ├── longTermTemplates.ts          # Prompts & Fallback ของโครงการระยะยาว (ล็อก STRICT_KPA_RULES & ACTIVITY)
│   ├── main.ts                       # Controller หลักหน้า index.html (Home Hub, Lesson Plan, Multi-Rubric, BYOK, Vault)
│   ├── mammoth.d.ts                  # Type declaration สำหรับ mammoth
│   ├── rubricExporter.ts             # ส่งออก .docx & Rich-Text เกณฑ์รูบริก (รองรับ MultiRubricData & Legacy RubricData)
│   ├── structureParser.ts            # Dual-Mode Parser + Two-Tier Unit & UnitHours Extractor + Smart Matching 3 ระดับ
│   ├── style.css                     # Tailwind CSS, TH Sarabun @font-face & Print Media
│   ├── telemetry.ts                  # ส่งสถิติการใช้งานเพื่อการวิจัยไปยัง Google Apps Script
│   ├── templates.ts                  # Prompts, STRICT_KPA/ACTIVITY/EVALUATION Rules, normalizeEvaluationRows, Multi-Rubric
│   └── types.ts                      # TypeScript Interfaces ของระบบหลักทั้งหมด
├── worker/
│   ├── worker.js                     # Cloudflare Worker Edge Proxy (Multi-Key 1–10, KV, OAuth AES-256-GCM Refresh)
│   └── wrangler.toml                 # คอนฟิก Cloudflare Worker & KV Binding
├── index.html                        # หน้าหลัก EduPlan AI (Home Hub + 4 Generators + Local Document Vault)
├── classroom.html                    # หน้าแอปพลิเคชัน EduPlan Class (Standalone MPA)
├── package.json                      # Dependencies & Scripts (`npm.cmd run build`)
├── tailwind.config.js                # คอนฟิก Tailwind CSS
├── tsconfig.json                     # คอนฟิก TypeScript
├── vite.config.ts                    # คอนฟิก Vite Multi-Page Build (`index.html` + `classroom.html`)
├── can.md                            # [เอกสารนี้] คู่มือความสามารถ ฟังก์ชัน โครงสร้างไฟล์ และสถาปัตยกรรมทั้งระบบ
├── ReviewIDE.md                      # บันทึกประวัติการพัฒนาและผลตรวจสอบทุกรอบ
└── README.md                         # คู่มือเริ่มต้นใช้งานโปรเจกต์
```

---

## 5. การวิเคราะห์ทางเทคนิค: ข้อดี ข้อเสีย และข้อเสนอแนะ (Pros, Cons & Recommendations)

### ข้อดีของระบบ (Key Advantages)
1. **ครบวงจรงานครูทั้งเทอมในระบบเดียว (End-to-End Workflow):** วางโครงการระยะยาว -> เจนแผนทั้งเทอมจาก `.docx` เป็น `.zip` -> สร้างแผนรายชั่วโมง วPA -> แตกเกณฑ์รูบริกหลายเครื่องมืออัตโนมัติ -> เก็บ/แก้เอกสารทุกชนิดในคลังส่วนตัว -> เช็คชื่อและเก็บคะแนนจริงบนมือถือพร้อมซิงก์ Google Sheets
2. **มาตรฐานงานสารบรรณและคุณภาพ AI สูงมาก:** ล็อกกฎ `STRICT_KPA_RULES`, `STRICT_ACTIVITY_SUBJECT_RULES`, และ `STRICT_EVALUATION_TABLE_RULES` (3 แถว K/P/A) พร้อมตัวกรองกันหลุดฝั่ง Client (`normalizeEvaluationRows`), หัวแผน 5 แถวไร้คำซ้ำ, และ `.docx` 9,000 DXA ฟอนต์ `TH SarabunPSK` แท้
3. **ต้นทุนโครงสร้างพื้นฐาน 0 บาท (Zero Server Cost):** โฮสต์บน GitHub Pages, ฐานข้อมูลเบราว์เซอร์ 3 ก้อนแยกอิสระ, คลาวด์บน Google Drive/Sheets ของครู, และ Edge Proxy บน Cloudflare Worker Free Tier
4. **ประสบการณ์ใช้งานต่อเนื่องไร้รอยต่อ:** BYOK จำคีย์ถาวรในเครื่องไม่หายเมื่อรีเฟรช, EduPlan Class ล็อกอิน Google ครั้งเดียวค้างถาวรด้วย Encrypted Refresh Token, และ Batch Queue กู้คืนงานค้างอัตโนมัติ
5. **ความปลอดภัยระดับ Production:** Zero Secret Leak, XSS Escaping ครบทุกพรีวิว, Prototype Pollution Guard สำหรับ Backup Import, `RAW` Sheets Input, และ Public-Safe OAuth Scopes

### ข้อเสียและข้อควรระวัง (Limitations & Caveats)
1. **ข้อจำกัด Google OAuth Branding บน `*.github.io`:** แม้ 5 Scopes ปัจจุบันเปิดใช้แบบ Public ได้ แต่ Google มักไม่รับรอง Brand/Logo บน Public Suffix Domain จนกว่าจะผูก Custom Domain ส่วนตัว
2. **ข้อมูล Local Vault อยู่ในเครื่องผู้ใช้:** หากผู้ใช้ล้างข้อมูลเบราว์เซอร์หรือเปลี่ยนเครื่องโดยไม่ได้ Export ไฟล์ Backup `.json` ข้อมูลใน `eduplan_vault_db` จะหายไปได้
3. **ขนาดไฟล์ `curriculum.json` (~970 KB) และ Bundle หลัก (`main.js` ~1.5 MB):** การโหลดครั้งแรกบนเครือข่ายช้าอาจใช้เวลาเพิ่ม 1–2 วินาที เนื่องจากรวม Library ฝั่ง Client (`docx`, `mammoth`, `exceljs`)
4. **ความแตกต่างของโครงสร้างไฟล์ภายนอก:** ในโหมด Batch `.docx` หากไฟล์ภายนอกมีโครงสร้างตารางซับซ้อนมาก (Merge หลายชั้นไม่สม่ำเสมอ) จะเข้าสู่ Tier 2 / AI Fallback ซึ่งต้องใช้ BYOK API Key

### ข้อเสนอแนะสำหรับการพัฒนาต่อ (Actionable Recommendations)
1. **ผูก Custom Domain + ยืนยัน Brand OAuth:** จดโดเมนส่วนตัวผูกกับ GitHub Pages + ยืนยัน Search Console และตั้งค่า Logo แบรนด์ใน GCP
2. **ทำ Code-Splitting / Lazy Import สำหรับ `docx`, `mammoth`, `exceljs`:** ลดขนาด Initial Bundle ของ `main.js` ให้หน้าแรกเปิดเร็วขึ้นอย่างเห็นได้ชัด
3. **รองรับ PWA (Offline Installable App):** เพิ่ม `manifest.json` และ Service Worker เพื่อให้ครูติดตั้งลงหน้าจอมือถือและเปิดใช้งาน Vault/Classroom แบบออฟไลน์เต็มรูปแบบได้
4. **เพิ่มตัวเลือกสำรอง Vault `.json` ขึ้น Google Drive AppData (Optional):** ช่วยให้ครูซิงก์คลังเอกสารข้ามเครื่องได้อัตโนมัติโดยไม่ต้อง Export/Import เอง

# PROMPT: อัปเกรดระบบล็อกอิน EduPlan Class เป็นแบบล็อกอินครั้งเดียวค้างถาวร (OAuth Authorization Code + AES-256-GCM Refresh Token ผ่าน Cloudflare Worker)

โปรดทำงานแบบ Token-Saving (กระชับ ตรงประเด็น ไม่เกริ่นนำ และสรุปการแก้ไขลง `ReviewIDE.md` เมื่อเสร็จงาน)

## 1. กฎเหล็กด้านขอบเขตงาน (STRICT CONSTRAINTS)

1. **ห้ามแก้ไขระบบหลัก `EduPlan AI`** (`index.html`, `src/main.ts`, `src/gemini.ts`, `src/exporter.ts`, `public/data/curriculum.json` ฯลฯ)
2. **ใน `worker/worker.js`:** ห้ามลบหรือทำลายโค้ดเดิมของ Gemini AI Proxy (Waterfall Matrix / Multi-Key Failover) และ Admin KV endpoints (`/api/admin/config`, `/api/admin/reset`) ให้เพิ่มเฉพาะ Route `/api/auth/google/*` เข้าไปเท่านั้น
3. **ความปลอดภัยสูงสุด:**
   - ห้ามเก็บ `GOOGLE_CLIENT_SECRET` หรือ `refresh_token` แบบ Plaintext ไว้ในฝั่ง Frontend (`localStorage`) เด็ดขาด
   - ใน Worker ต้องตรวจสอบ `Origin` และ `redirect_uri` กับ Whitelist เสมอเพื่อป้องกันการนำ Worker ไปใช้แลก Token จากเว็บอื่น

## ขั้นที่ 0: อ่านโค้ดจริงก่อนแก้

ให้อ่าน `worker/worker.js`, `src/config.ts`, `src/classroom/googleAuth.ts` และ `src/classroom/main.ts` เพื่อใช้ชื่อฟังก์ชัน, URL ของ Worker (`WORKER_ENDPOINT`) และรูปแบบ Export เดิมให้เข้ากัน 100%

---

## 2. อัปเกรด `worker/worker.js` (เพิ่ม 3 Routes สำหรับ Google OAuth Stateless Refresh)

กำหนด Whitelist ไว้ใน Worker:

- `ALLOWED_ORIGINS`: `['https://thianrawit.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173']`
- `ALLOWED_REDIRECT_URIS`: `['https://thianrawit.github.io/EDUPlan/classroom.html', 'http://localhost:5173/classroom.html', 'http://127.0.0.1:5173/classroom.html']`

สร้าง Helper เข้ารหัส/ถอดรหัสด้วย **Web Crypto API (AES-256-GCM)** โดยแปลง `env.AUTH_ENC_SECRET` ผ่าน SHA-256 เพื่อสร้าง AES Key 256-bit และสุ่ม 12-byte IV ทุกครั้ง (ส่งออกเป็น Base64Url รูปแบบ `iv.ciphertext`):

### Route 1: `POST /api/auth/google/exchange`

- รับ JSON: `{ code: string, redirect_uri: string }`
- ตรวจสอบ `Origin` อยู่ใน `ALLOWED_ORIGINS` และ `redirect_uri` อยู่ใน `ALLOWED_REDIRECT_URIS` (หากไม่ตรงส่ง 403)
- ตรวจสอบว่ามี `env.GOOGLE_CLIENT_ID`, `env.GOOGLE_CLIENT_SECRET`, `env.AUTH_ENC_SECRET` ครบ (หากไม่ครบส่ง 500 พร้อมข้อความชัดเจน)
- ยิง `POST https://oauth2.googleapis.com/token` (form-urlencoded):
  - `code`, `client_id: env.GOOGLE_CLIENT_ID`, `client_secret: env.GOOGLE_CLIENT_SECRET`, `redirect_uri`, `grant_type: 'authorization_code'`
- นำ `access_token` ที่ได้ไปดึงโปรไฟล์จาก `GET https://www.googleapis.com/oauth2/v3/userinfo` (`name`, `email`, `picture`)
- หากได้ `refresh_token` มา ให้เข้ารหัสด้วย AES-256-GCM เป็น `encrypted_refresh_token`
- ตอบกลับ JSON: `{ access_token, expires_in, encrypted_refresh_token, user: { name, email, picture } }`

### Route 2: `POST /api/auth/google/refresh`

- รับ JSON: `{ encrypted_refresh_token: string }`
- ตรวจสอบ `Origin` อยู่ใน `ALLOWED_ORIGINS`
- ถอดรหัส `encrypted_refresh_token` ด้วย `env.AUTH_ENC_SECRET` เพื่อเอา `refresh_token` จริง (ถ้าถอดไม่ได้ส่ง 401)
- ยิง `POST https://oauth2.googleapis.com/token` (form-urlencoded):
  - `refresh_token`, `client_id: env.GOOGLE_CLIENT_ID`, `client_secret: env.GOOGLE_CLIENT_SECRET`, `grant_type: 'refresh_token'`
- หาก Google ตอบ `invalid_grant` (ผู้ใช้ถอนสิทธิ์เองจากบัญชี Google) ให้ส่ง HTTP `401` พร้อม `{ error: 'REFRESH_REVOKED' }`
- หากสำเร็จ ส่งกลับ JSON: `{ access_token, expires_in }` (หาก Google ส่ง `refresh_token` ใหม่มาด้วย ให้เข้ารหัสส่งกลับด้วย)

### Route 3: `POST /api/auth/google/revoke`

- รับ JSON: `{ encrypted_refresh_token?: string, access_token?: string }`
- ตรวจสอบ `Origin` อยู่ใน `ALLOWED_ORIGINS`
- ถอดรหัส `encrypted_refresh_token` (ถ้ามี) แล้วยิง `POST https://oauth2.googleapis.com/revoke?token=...` เพื่อยกเลิกสิทธิ์ที่ฝั่ง Google
- ตอบกลับ `{ ok: true }`

_(ตรวจสอบ CORS Headers ให้รองรับ `POST, OPTIONS` และ `Content-Type` สำหรับ Route ใหม่ทั้ง 3 ตัว)_

---

## 3. อัปเกรด `src/classroom/googleAuth.ts` (Frontend Auto-Silent Refresh)

เปลี่ยนจาก GIS `initTokenClient` มาใช้ **OAuth 2.0 Authorization Code Flow** ผ่าน Cloudflare Worker (คง `WORKER_ENDPOINT` จาก `src/config.ts` และคง Public-Safe 5 Scopes เดิม: `openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata`):

1. **การกดปุ่ม "เข้าสู่ระบบด้วย Google" (`signInWithGoogle`):**
   - สุ่มค่า `state` เก็บลง `sessionStorage` (ป้องกัน CSRF)
   - กำหนด `redirect_uri = window.location.origin + window.location.pathname`
   - Redirect เบราว์เซอร์ไปที่ `https://accounts.google.com/o/oauth2/v2/auth` พร้อมพารามิเตอร์:
     - `client_id`, `redirect_uri`, `response_type=code`, `scope` (5 scopes เดิม), `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`, `state`
2. **การรับ Callback ตอนเด้งกลับมาที่ `classroom.html` (`handleOAuthCallbackIfPresent`):**
   - เรียกทำงานอัตโนมัติตอนโหลดหน้า `classroom.html` (ใน `src/classroom/main.ts` ก่อนเรนเดอร์ UI)
   - ตรวจเช็ก URL Query Params หากมี `code` และ `state` ตรงกับใน `sessionStorage`:
     - ล้าง `?code=...&state=...` ออกจากแถบ URL ทันทีด้วย `window.history.replaceState({}, '', window.location.pathname)`
     - ยิง `POST ${WORKER_ENDPOINT}/api/auth/google/exchange` ส่ง `{ code, redirect_uri }`
     - บันทึก `access_token`, `expires_at` (`Date.now() + (expires_in - 120) * 1000`), `encrypted_refresh_token` และข้อมูล `user` (`name`, `email`, `picture`) ลง `localStorage`
3. **การต่ออายุ Token อัตโนมัติแบบไร้รอยต่อ (`getValidAccessToken` / `ensureValidToken`):**
   - ทุกครั้งที่ระบบต้องเรียก Google Sheets API, Google Drive API หรือเปิด Google Picker:
     - ถ้า `access_token` ใน `localStorage` ยังไม่หมดอายุ (`Date.now() < expires_at`) -> คืนค่า `access_token` ทันที (ไม่ต้องยิง Worker)
     - ถ้าหมดอายุแล้ว แต่มี `encrypted_refresh_token` ใน `localStorage` -> แอบยิง `POST ${WORKER_ENDPOINT}/api/auth/google/refresh` เบื้องหลัง (ใช้ Promise Lock ป้องกันการยิงซ้ำพร้อมกันหลายตัว) ได้ `access_token` ใหม่มาอัปเดตลง `localStorage` และทำงานต่อทันที **โดยไม่เด้งหน้าต่าง Google และไม่ต้องให้ผู้ใช้กดล็อกอินใหม่**
     - หาก Worker ตอบกลับ `401` (`REFRESH_REVOKED`) -> ล้าง Session ใน `localStorage` และแจ้งผู้ใช้ว่า _"เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่"_
4. **การออกจากระบบ (`signOut`):**
   - ส่ง `encrypted_refresh_token` ไปที่ `POST ${WORKER_ENDPOINT}/api/auth/google/revoke` (Fire-and-forget ไม่บล็อกหน้าจอ)
   - ล้าง `access_token`, `expires_at`, `encrypted_refresh_token` และ `user` ออกจาก `localStorage` ทั้งหมด
5. **ตรวจสอบความเข้ากันได้กับ Google Picker:**
   - ตรวจสอบให้แน่ใจว่าฟังก์ชันเปิด Google Picker ใน `googleSheets.ts` ยังคงรับ `accessToken` จาก `getValidAccessToken()` ได้ตามปกติโดยไม่ต้องพึ่ง GIS `initTokenClient`

---

## 4. การตรวจสอบและส่งมอบงาน

1. รัน `npm run build` ต้องผ่าน 100% ปราศจาก TypeScript Error
2. ตรวจสอบว่าไฟล์ของระบบหลัก `EduPlan AI` ไม่ถูกแก้ไข
3. สรุปไฟล์ที่แก้ไขและขั้นตอนการ Deploy Worker ลงใน `ReviewIDE.md`

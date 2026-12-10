/**
 * EduPlan AI — Local Document Vault Backup & Restore (.json)
 * ============================================================
 * - Export: EduPlan_Vault_Backup_YYYY-MM-DD.json (schemaVersion: 1)
 * - Import: ตรวจสอบ Schema อย่างเคร่งครัด + รองรับ 2 โหมด:
 *   1. Merge (แนะนำ): เพิ่มร่วมกับของเดิม พร้อมสร้าง UUID ใหม่หากชนและรีแมป parentId/folderId
 *   2. Replace: ล้างของเดิมและเขียนทับทั้งหมด พร้อมคำเตือนสีแดงชัดเจน
 * ============================================================
 */

import {
  VAULT_SOURCE_META,
  deepClone,
  emitVaultChange,
  escapeHtml,
  generateVaultUuid,
  sanitizeHexColor,
  vaultDb,
  type VaultDocType,
  type VaultFile,
  type VaultFolder,
  type VaultSourceMenuId,
} from './vaultDb';
import { showVaultToast, svgClose } from './folderModal';

export const VAULT_BACKUP_APP_ID = 'eduplan-vault';
export const VAULT_BACKUP_SCHEMA_VERSION = 1;
const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * ล้างคีย์อันตราย (Prototype Pollution Guard) ออกจาก JSON Payload แบบ Recursive
 */
function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 20 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map(item => stripDangerousKeys(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean;
}

export interface VaultBackupPayload {
  app: typeof VAULT_BACKUP_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  folders: VaultFolder[];
  files: VaultFile[];
}

const VALID_DOC_TYPES = new Set<VaultDocType>(['lesson_plan', 'rubric', 'long_term']);
const VALID_SOURCE_MENUS = new Set<VaultSourceMenuId>([
  'lesson_plan',
  'rubric',
  'long_term',
  'batch_structure',
]);

/**
 * สร้างวันที่ YYYY-MM-DD ตามเวลาท้องถิ่นเครื่องผู้ใช้
 */
function formatLocalYyyyMmDd(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * ส่งออกข้อมูลคลังเอกสารทั้งหมดเป็นไฟล์ .json
 */
export async function exportVaultBackupJson(): Promise<void> {
  try {
    const [folders, files] = await Promise.all([
      vaultDb.folders.toArray(),
      vaultDb.files.toArray(),
    ]);

    const backup: VaultBackupPayload = {
      app: VAULT_BACKUP_APP_ID,
      schemaVersion: VAULT_BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      folders: deepClone(folders),
      files: deepClone(files),
    };

    const jsonStr = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const filename = `EduPlan_Vault_Backup_${formatLocalYyyyMmDd()}.json`;
    const { saveAs } = await import('file-saver');
    saveAs(blob, filename);

    showVaultToast(
      `สำรองข้อมูลเรียบร้อย (${folders.length} โฟลเดอร์, ${files.length} ไฟล์)`,
      'success'
    );
  } catch (err) {
    console.error('[VaultBackup] Export failed:', err);
    showVaultToast('เกิดข้อผิดพลาดในการสำรองข้อมูลคลังเอกสาร', 'error');
  }
}

/**
 * ตรวจสอบความถูกต้องของโครงสร้าง JSON Backup อย่างเข้มงวด
 */
export function validateVaultBackupPayload(
  raw: unknown
): { ok: true; data: VaultBackupPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'โครงสร้างไฟล์ JSON ไม่ถูกต้อง (ต้องเป็น Object มาตรฐานของ EduPlan Vault)' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== VAULT_BACKUP_APP_ID) {
    return { ok: false, error: 'ไฟล์นี้ไม่ใช่ไฟล์สำรองข้อมูลของ EduPlan Document Vault' };
  }
  if (!Array.isArray(obj.folders) || !Array.isArray(obj.files)) {
    return { ok: false, error: 'ไม่พบข้อมูลรายการโฟลเดอร์หรือรายการไฟล์ที่ถูกต้องในไฟล์สำรอง' };
  }

  const now = new Date().toISOString();
  const validatedFolders: VaultFolder[] = [];
  const folderIdSeen = new Set<string>();

  for (let i = 0; i < obj.folders.length; i++) {
    const item = obj.folders[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `ข้อมูลโฟลเดอร์ลำดับที่ ${i + 1} เสียหาย` };
    }
    const f = item as Record<string, unknown>;
    const id = typeof f.id === 'string' && f.id.trim() ? f.id.trim() : '';
    const name = typeof f.name === 'string' && f.name.trim() ? f.name.trim() : '';
    if (!id || !name) {
      return { ok: false, error: `ข้อมูลโฟลเดอร์ลำดับที่ ${i + 1} ขาดรหัสหรือชื่อโฟลเดอร์` };
    }
    if (folderIdSeen.has(id)) continue;
    folderIdSeen.add(id);

    validatedFolders.push({
      id,
      name,
      color: sanitizeHexColor(f.color, '#2563EB'),
      parentId: typeof f.parentId === 'string' && f.parentId.trim() ? f.parentId.trim() : null,
      createdAt: typeof f.createdAt === 'string' && f.createdAt ? f.createdAt : now,
      updatedAt: typeof f.updatedAt === 'string' && f.updatedAt ? f.updatedAt : now,
    });
  }

  const validatedFiles: VaultFile[] = [];
  const fileIdSeen = new Set<string>();

  for (let i = 0; i < obj.files.length; i++) {
    const item = obj.files[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `ข้อมูลไฟล์ลำดับที่ ${i + 1} เสียหาย` };
    }
    const f = item as Record<string, unknown>;
    const id = typeof f.id === 'string' && f.id.trim() ? f.id.trim() : '';
    const title = typeof f.title === 'string' && f.title.trim() ? f.title.trim() : '';
    const docType = typeof f.docType === 'string' ? (f.docType as VaultDocType) : ('' as VaultDocType);
    if (!id || !title || !VALID_DOC_TYPES.has(docType)) {
      return { ok: false, error: `ข้อมูลไฟล์ลำดับที่ ${i + 1} ขาดข้อมูลสำคัญหรือชนิดเอกสารไม่รองรับ` };
    }
    if (f.payload === undefined || f.payload === null || typeof f.payload !== 'object' || Array.isArray(f.payload)) {
      return { ok: false, error: `เนื้อหาเอกสารของไฟล์ "${title}" ไม่ถูกต้อง` };
    }
    if (fileIdSeen.has(id)) continue;
    fileIdSeen.add(id);

    const rawSource = typeof f.sourceMenuId === 'string' ? (f.sourceMenuId as VaultSourceMenuId) : 'lesson_plan';
    const sourceMenuId: VaultSourceMenuId = VALID_SOURCE_MENUS.has(rawSource)
      ? rawSource
      : docType === 'rubric'
        ? 'rubric'
        : docType === 'long_term'
          ? 'long_term'
          : 'lesson_plan';

    const metaObj = (f.summaryMeta && typeof f.summaryMeta === 'object' ? f.summaryMeta : {}) as Record<string, unknown>;

    validatedFiles.push({
      id,
      folderId: typeof f.folderId === 'string' && f.folderId.trim() ? f.folderId.trim() : null,
      title,
      docType,
      sourceMenuId,
      sourceMenuLabel:
        typeof f.sourceMenuLabel === 'string' && f.sourceMenuLabel.trim()
          ? f.sourceMenuLabel.trim()
          : VAULT_SOURCE_META[sourceMenuId].label,
      payload: stripDangerousKeys(deepClone(f.payload)),
      summaryMeta: {
        subject: typeof metaObj.subject === 'string' ? metaObj.subject : undefined,
        grade: typeof metaObj.grade === 'string' ? metaObj.grade : undefined,
        courseCode: typeof metaObj.courseCode === 'string' ? metaObj.courseCode : undefined,
        topic: typeof metaObj.topic === 'string' ? metaObj.topic : undefined,
      },
      generatedAt: typeof f.generatedAt === 'string' && f.generatedAt ? f.generatedAt : now,
      createdAt: typeof f.createdAt === 'string' && f.createdAt ? f.createdAt : now,
      updatedAt: typeof f.updatedAt === 'string' && f.updatedAt ? f.updatedAt : now,
    });
  }

  return {
    ok: true,
    data: {
      app: VAULT_BACKUP_APP_ID,
      schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : VAULT_BACKUP_SCHEMA_VERSION,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : now,
      folders: validatedFolders,
      files: validatedFiles,
    },
  };
}

/**
 * ประมวลผลการนำเข้าข้อมูลในโหมด Merge หรือ Replace ภายใน Dexie Transaction
 * - Merge: หากพบ ID ซ้ำจะสร้าง UUID ใหม่และรีแมป parentId / folderId ให้สัมพันธ์กันทั้งหมด
 */
export async function importVaultBackup(
  backup: VaultBackupPayload,
  mode: 'merge' | 'replace'
): Promise<{ importedFolders: number; importedFiles: number }> {
  let importedFolders = 0;
  let importedFiles = 0;

  await vaultDb.transaction('rw', vaultDb.folders, vaultDb.files, async () => {
    if (mode === 'replace') {
      await vaultDb.folders.clear();
      await vaultDb.files.clear();

      const validFolderIdSet = new Set(backup.folders.map(f => f.id));
      const cleanFolders = backup.folders.map(f => ({
        ...deepClone(f),
        parentId: f.parentId && validFolderIdSet.has(f.parentId) && f.parentId !== f.id ? f.parentId : null,
      }));
      const cleanFiles = backup.files.map(f => ({
        ...deepClone(f),
        folderId: f.folderId && validFolderIdSet.has(f.folderId) ? f.folderId : null,
      }));

      if (cleanFolders.length > 0) await vaultDb.folders.bulkAdd(cleanFolders);
      if (cleanFiles.length > 0) await vaultDb.files.bulkAdd(cleanFiles);

      importedFolders = cleanFolders.length;
      importedFiles = cleanFiles.length;
      return;
    }

    // Merge Mode: ตรวจสอบ Collision และรีแมป UUID ทั้ง Tree
    const [existingFolders, existingFiles] = await Promise.all([
      vaultDb.folders.toArray(),
      vaultDb.files.toArray(),
    ]);
    const existingFolderIds = new Set(existingFolders.map(f => f.id));
    const existingFileIds = new Set(existingFiles.map(f => f.id));

    const folderIdMap = new Map<string, string>();
    const allocatedFolderIds = new Set(existingFolderIds);

    for (const folder of backup.folders) {
      if (allocatedFolderIds.has(folder.id)) {
        let newId = generateVaultUuid();
        while (allocatedFolderIds.has(newId)) newId = generateVaultUuid();
        folderIdMap.set(folder.id, newId);
        allocatedFolderIds.add(newId);
      } else {
        folderIdMap.set(folder.id, folder.id);
        allocatedFolderIds.add(folder.id);
      }
    }

    const mergedFolders: VaultFolder[] = backup.folders.map(folder => {
      const mappedId = folderIdMap.get(folder.id)!;
      let mappedParentId: string | null = null;
      if (folder.parentId) {
        if (folderIdMap.has(folder.parentId)) {
          mappedParentId = folderIdMap.get(folder.parentId)!;
        } else if (existingFolderIds.has(folder.parentId)) {
          mappedParentId = folder.parentId;
        }
      }
      if (mappedParentId === mappedId) mappedParentId = null;
      return {
        ...deepClone(folder),
        id: mappedId,
        parentId: mappedParentId,
      };
    });

    const allocatedFileIds = new Set(existingFileIds);
    const mergedFiles: VaultFile[] = backup.files.map(file => {
      let mappedId = file.id;
      if (allocatedFileIds.has(mappedId)) {
        mappedId = generateVaultUuid();
        while (allocatedFileIds.has(mappedId)) mappedId = generateVaultUuid();
      }
      allocatedFileIds.add(mappedId);

      let mappedFolderId: string | null = null;
      if (file.folderId) {
        if (folderIdMap.has(file.folderId)) {
          mappedFolderId = folderIdMap.get(file.folderId)!;
        } else if (existingFolderIds.has(file.folderId)) {
          mappedFolderId = file.folderId;
        }
      }

      return {
        ...deepClone(file),
        id: mappedId,
        folderId: mappedFolderId,
      };
    });

    if (mergedFolders.length > 0) await vaultDb.folders.bulkAdd(mergedFolders);
    if (mergedFiles.length > 0) await vaultDb.files.bulkAdd(mergedFiles);

    importedFolders = mergedFolders.length;
    importedFiles = mergedFiles.length;
  });

  emitVaultChange();
  return { importedFolders, importedFiles };
}

/**
 * เปิด File Picker (.json) -> ตรวจสอบโครงสร้าง -> แสดง Modal เลือกโหมด Merge / Replace
 */
export function openImportBackupFlow(onComplete?: () => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      showVaultToast('ไฟล์สำรองข้อมูลมีขนาดใหญ่เกิน 25 MB กรุณาตรวจสอบไฟล์อีกครั้ง', 'error');
      return;
    }

    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        showVaultToast('ไฟล์ที่เลือกไม่ใช่รูปแบบ JSON ที่อ่านได้ กรุณาตรวจสอบไฟล์สำรองอีกครั้ง', 'error');
        return;
      }

      const validation = validateVaultBackupPayload(parsed);
      if (!validation.ok) {
        showVaultToast(validation.error, 'error');
        return;
      }

      showImportModeModal(validation.data, file.name, onComplete);
    } catch (err) {
      console.error('[VaultBackup] Read file error:', err);
      showVaultToast('ไม่สามารถอ่านไฟล์สำรองข้อมูลได้', 'error');
    }
  });

  document.body.appendChild(input);
  input.click();
}

function showImportModeModal(
  backup: VaultBackupPayload,
  fileName: string,
  onComplete?: () => void
): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 520px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
        <div>
          <h3 class="text-lg font-extrabold text-slate-900">นำเข้าข้อมูลสำรอง (Import Backup)</h3>
          <p class="text-xs text-slate-500 mt-0.5 truncate max-w-[380px]">ไฟล์: ${escapeHtml(fileName)}</p>
        </div>
        <button type="button" data-vib-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <div class="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 mb-4 text-sm text-blue-950">
        พบข้อมูลในไฟล์สำรองทั้งหมด <strong>${backup.folders.length} โฟลเดอร์</strong> และ <strong>${backup.files.length} ไฟล์</strong>
      </div>

      <div class="space-y-3 mb-4">
        <label class="flex items-start gap-3 p-3.5 rounded-2xl border-2 border-blue-600 bg-blue-50/40 cursor-pointer transition-colors" id="vib-opt-merge-card">
          <input type="radio" name="vib-mode" value="merge" checked class="mt-1 w-4 h-4 accent-blue-600 cursor-pointer shrink-0" />
          <div class="text-sm">
            <div class="font-bold text-slate-900">นำเข้าเพิ่มร่วมกับของเดิม (Merge — แนะนำ)</div>
            <p class="text-xs text-slate-600 mt-1 leading-relaxed">
              เพิ่มไฟล์และโฟลเดอร์จากไฟล์ Backup เข้ามาโดยไม่ลบข้อมูลที่มีอยู่ในเครื่อง (หากรหัสซ้ำจะสร้างรหัสใหม่อัตโนมัติพร้อมรักษาโครงสร้างโฟลเดอร์ครบถ้วน)
            </p>
          </div>
        </label>

        <label class="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-white cursor-pointer hover:border-red-300 transition-colors" id="vib-opt-replace-card">
          <input type="radio" name="vib-mode" value="replace" class="mt-1 w-4 h-4 accent-red-600 cursor-pointer shrink-0" />
          <div class="text-sm">
            <div class="font-bold text-red-700">เขียนทับข้อมูลในคลังทั้งหมด (Replace)</div>
            <p class="text-xs text-slate-600 mt-1 leading-relaxed">
              ล้างไฟล์และโฟลเดอร์ที่มีอยู่ในคลังปัจจุบันทิ้งทั้งหมด แล้วแทนที่ด้วยข้อมูลจากไฟล์สำรองนี้
            </p>
          </div>
        </label>
      </div>

      <div id="vib-replace-warning" class="hidden bg-red-50 border border-red-200 text-red-800 rounded-2xl p-3.5 mb-4 text-xs leading-relaxed font-semibold">
        คำเตือน: โหมดเขียนทับ (Replace) จะลบข้อมูลไฟล์และโฟลเดอร์เดิมในคลังเครื่องนี้ทิ้งทั้งหมดอย่างถาวรและไม่สามารถย้อนกลับได้
      </div>

      <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
        <button type="button" data-vib-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
        <button type="button" id="vib-confirm-btn" class="vault-btn vault-btn-primary">ยืนยันการนำเข้า (Merge)</button>
      </div>
    </div>
  `;

  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKeyDown);

  const radios = backdrop.querySelectorAll<HTMLInputElement>('input[name="vib-mode"]');
  const mergeCard = backdrop.querySelector<HTMLElement>('#vib-opt-merge-card')!;
  const replaceCard = backdrop.querySelector<HTMLElement>('#vib-opt-replace-card')!;
  const warningBox = backdrop.querySelector<HTMLElement>('#vib-replace-warning')!;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#vib-confirm-btn')!;

  const getMode = (): 'merge' | 'replace' => {
    const checked = backdrop.querySelector<HTMLInputElement>('input[name="vib-mode"]:checked');
    return checked?.value === 'replace' ? 'replace' : 'merge';
  };

  radios.forEach(r => {
    r.addEventListener('change', () => {
      const mode = getMode();
      const isReplace = mode === 'replace';
      warningBox.classList.toggle('hidden', !isReplace);

      mergeCard.className = isReplace
        ? 'flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-white cursor-pointer hover:border-blue-300 transition-colors'
        : 'flex items-start gap-3 p-3.5 rounded-2xl border-2 border-blue-600 bg-blue-50/40 cursor-pointer transition-colors';
      replaceCard.className = isReplace
        ? 'flex items-start gap-3 p-3.5 rounded-2xl border-2 border-red-600 bg-red-50/40 cursor-pointer transition-colors'
        : 'flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-white cursor-pointer hover:border-red-300 transition-colors';

      confirmBtn.className = isReplace ? 'vault-btn vault-btn-danger' : 'vault-btn vault-btn-primary';
      confirmBtn.textContent = isReplace ? 'ยืนยันลบของเดิมและเขียนทับทั้งหมด' : 'ยืนยันการนำเข้า (Merge)';
    });
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vib-close]').forEach(el => el.addEventListener('click', close));

  confirmBtn.addEventListener('click', async () => {
    const mode = getMode();
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'กำลังนำเข้าข้อมูล...';
    try {
      const result = await importVaultBackup(backup, mode);
      close();
      showVaultToast(
        `นำเข้าข้อมูลสำเร็จ (${result.importedFolders} โฟลเดอร์, ${result.importedFiles} ไฟล์)`,
        'success'
      );
      onComplete?.();
    } catch (err) {
      console.error('[VaultBackup] Import failed:', err);
      confirmBtn.disabled = false;
      confirmBtn.textContent = mode === 'replace' ? 'ยืนยันลบของเดิมและเขียนทับทั้งหมด' : 'ยืนยันการนำเข้า (Merge)';
      showVaultToast('เกิดข้อผิดพลาดระหว่างการนำเข้าข้อมูล กรุณาลองใหม่', 'error');
    }
  });

  document.body.appendChild(backdrop);
}

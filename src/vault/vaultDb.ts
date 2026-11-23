/**
 * EduPlan AI — Local Document Vault Database (`eduplan_vault_db`)
 * ============================================================
 * ฐานข้อมูล IndexedDB แยกอิสระ 100% ผ่าน Dexie สำหรับจัดเก็บเอกสารและโฟลเดอร์ในเครื่อง
 * - ไม่ผูกกับ `eduplan_classroom` หรือ `eduplan_batch_structure_db`
 * - รองรับโฟลเดอร์ซ้อนไม่จำกัดชั้น (Infinite Nesting) พร้อม Infinite Cycle Guard
 * - ทำ Deep Clone ทุกครั้งก่อนบันทึก/อัปเดต เพื่อแยกอิสระจากหน้าเจนเอกสาร
 * ============================================================
 */

import Dexie, { type Table } from 'dexie';

export type VaultDocType = 'lesson_plan' | 'rubric' | 'long_term';

export type VaultSourceMenuId =
  | 'lesson_plan'      // สร้างแผนการจัดการเรียนรู้ (11 หัวข้อ)
  | 'rubric'           // สร้างเกณฑ์รูบริกสกอร์
  | 'long_term'        // สร้างโครงการจัดการเรียนรู้ (แผนระยะยาว)
  | 'batch_structure'; // สร้างแผนจากโครงสร้างรายวิชา (.docx)

export interface VaultFolder {
  id: string;                 // UUID
  name: string;               // ชื่อโฟลเดอร์
  color: string;              // โค้ดสี Hex เช่น '#2563EB'
  parentId: string | null;    // null = หน้าหลัก (Root)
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
  folderId: string | null;            // null = หน้าหลัก (Root)
  title: string;                      // ชื่อไฟล์ที่ผู้ใช้ตั้ง
  docType: VaultDocType;              // ชนิดเอกสารสำหรับเลือกตัวเรนเดอร์ & Exporter
  sourceMenuId: VaultSourceMenuId;    // เมนูต้นทางที่สั่งเจน
  sourceMenuLabel: string;            // ชื่อเมนูภาษาไทยสำหรับแสดงใน "ข้อมูลไฟล์"
  payload: unknown;                   // Deep Clone ของ JSON เอกสารต้นฉบับ
  summaryMeta: VaultFileSummaryMeta;  // ข้อมูลย่อสำหรับแสดงบนการ์ดและค้นหา
  generatedAt: string;                // วันเวลาที่เจนเอกสาร (ISO)
  createdAt: string;                  // วันเวลาที่กดจัดเก็บลงคลัง (ISO)
  updatedAt: string;                  // วันเวลาที่แก้ไข/บันทึกทับล่าสุด (ISO)
}

export interface SaveVaultFileInput {
  folderId: string | null;
  title: string;
  docType: VaultDocType;
  sourceMenuId: VaultSourceMenuId;
  sourceMenuLabel?: string;
  payload: unknown;
  summaryMeta?: VaultFileSummaryMeta;
  generatedAt?: string;
}

export interface FolderTreeOption {
  id: string;
  name: string;
  color: string;
  parentId: string | null;
  depth: number;
  displayLabel: string;
}

export interface VaultColorPreset {
  hex: string;
  name: string;
}

export const VAULT_FOLDER_COLORS: VaultColorPreset[] = [
  { hex: '#2563EB', name: 'น้ำเงิน' },
  { hex: '#0284C7', name: 'ฟ้า' },
  { hex: '#059669', name: 'เขียวมรกต' },
  { hex: '#65A30D', name: 'เขียวมะนาว' },
  { hex: '#D97706', name: 'เหลืองอำพัน' },
  { hex: '#EA580C', name: 'ส้ม' },
  { hex: '#DC2626', name: 'แดง' },
  { hex: '#DB2777', name: 'ชมพู' },
  { hex: '#7C3AED', name: 'ม่วง' },
  { hex: '#475569', name: 'เทาสเลต' },
];

export const VAULT_SOURCE_META: Record<
  VaultSourceMenuId,
  { label: string; shortLabel: string; badgeBg: string; badgeText: string; badgeBorder: string; accent: string }
> = {
  lesson_plan: {
    label: 'สร้างแผนการจัดการเรียนรู้ (11 หัวข้อ)',
    shortLabel: 'แผนการสอน 11 หัวข้อ',
    badgeBg: '#EFF6FF',
    badgeText: '#1D4ED8',
    badgeBorder: '#BFDBFE',
    accent: '#2563EB',
  },
  rubric: {
    label: 'สร้างเกณฑ์รูบริกสกอร์',
    shortLabel: 'เกณฑ์รูบริก',
    badgeBg: '#FAF5FF',
    badgeText: '#7E22CE',
    badgeBorder: '#E9D5FF',
    accent: '#7C3AED',
  },
  long_term: {
    label: 'สร้างโครงการจัดการเรียนรู้ (แผนระยะยาว)',
    shortLabel: 'โครงการระยะยาว',
    badgeBg: '#ECFDF5',
    badgeText: '#047857',
    badgeBorder: '#A7F3D0',
    accent: '#059669',
  },
  batch_structure: {
    label: 'สร้างแผนจากโครงสร้างรายวิชา (.docx)',
    shortLabel: 'แผนจากโครงสร้างรายวิชา',
    badgeBg: '#FFFBEB',
    badgeText: '#B45309',
    badgeBorder: '#FDE68A',
    accent: '#D97706',
  },
};

// ============================================================
// Dexie Database Instance (Isolated)
// ============================================================
class EduPlanVaultDatabase extends Dexie {
  folders!: Table<VaultFolder, string>;
  files!: Table<VaultFile, string>;

  constructor() {
    super('eduplan_vault_db');
    this.version(1).stores({
      folders: 'id, parentId, name, createdAt, updatedAt',
      files: 'id, folderId, title, docType, sourceMenuId, createdAt, updatedAt',
    });
  }
}

export const vaultDb = new EduPlanVaultDatabase();

// ============================================================
// Change Subscription (Auto-sync Home Badge & Workspace)
// ============================================================
type VaultChangeListener = () => void;
const changeListeners = new Set<VaultChangeListener>();

export function onVaultChange(listener: VaultChangeListener): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function emitVaultChange(): void {
  changeListeners.forEach(fn => {
    try {
      fn();
    } catch (err) {
      console.warn('[Vault] change listener error:', err);
    }
  });
}

// ============================================================
// Pure Helpers (Deep Clone, UUID, XSS Sanitization, Thai Date)
// ============================================================
export function deepClone<T>(data: T): T {
  if (data === null || data === undefined) return data;
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(data);
    }
  } catch {
    // Fallback to JSON clone
  }
  return JSON.parse(JSON.stringify(data)) as T;
}

export function generateVaultUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function sanitizeHexColor(color: unknown, fallback = '#2563EB'): string {
  const str = typeof color === 'string' ? color.trim() : '';
  return /^#[0-9A-Fa-f]{6}$/.test(str) ? str.toUpperCase() : fallback;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = sanitizeHexColor(hex);
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

export function formatThaiDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const day = d.getDate();
  const month = THAI_MONTHS_SHORT[d.getMonth()];
  const beYear = d.getFullYear() + 543;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${beYear} เวลา ${hh}:${mm} น.`;
}

// ============================================================
// Folder Operations
// ============================================================
export async function createFolder(
  name: string,
  color = '#2563EB',
  parentId: string | null = null
): Promise<VaultFolder> {
  const cleanName = name.trim() || 'โฟลเดอร์ใหม่';
  const cleanColor = sanitizeHexColor(color);
  let validParentId: string | null = parentId || null;

  if (validParentId) {
    const parent = await vaultDb.folders.get(validParentId);
    if (!parent) validParentId = null;
  }

  const now = new Date().toISOString();
  const folder: VaultFolder = {
    id: generateVaultUuid(),
    name: cleanName,
    color: cleanColor,
    parentId: validParentId,
    createdAt: now,
    updatedAt: now,
  };

  await vaultDb.folders.add(folder);
  emitVaultChange();
  return folder;
}

export async function updateFolder(
  id: string,
  patch: { name?: string; color?: string }
): Promise<VaultFolder | null> {
  const existing = await vaultDb.folders.get(id);
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
  const nextColor = patch.color !== undefined ? sanitizeHexColor(patch.color, existing.color) : existing.color;
  const updatedAt = new Date().toISOString();

  await vaultDb.folders.update(id, {
    name: nextName,
    color: nextColor,
    updatedAt,
  });

  emitVaultChange();
  return { ...existing, name: nextName, color: nextColor, updatedAt };
}

export async function getFolder(id: string): Promise<VaultFolder | undefined> {
  return vaultDb.folders.get(id);
}

export async function listAllFolders(): Promise<VaultFolder[]> {
  return vaultDb.folders.toArray();
}

export async function listAllFiles(): Promise<VaultFile[]> {
  return vaultDb.files.toArray();
}

export async function getVaultFile(id: string): Promise<VaultFile | undefined> {
  const file = await vaultDb.files.get(id);
  return file ? deepClone(file) : undefined;
}

export async function getVaultStats(): Promise<{ fileCount: number; folderCount: number }> {
  const [fileCount, folderCount] = await Promise.all([
    vaultDb.files.count(),
    vaultDb.folders.count(),
  ]);
  return { fileCount, folderCount };
}

/**
 * Infinite Cycle Guard:
 * คืน true หาก candidateTargetId คือ draggedFolderId เอง หรือเป็นโฟลเดอร์ลูก/หลานของ draggedFolderId
 */
export async function isDescendantFolder(
  candidateTargetId: string | null,
  draggedFolderId: string
): Promise<boolean> {
  if (!candidateTargetId) return false;
  if (candidateTargetId === draggedFolderId) return true;

  const allFolders = await vaultDb.folders.toArray();
  const folderMap = new Map<string, VaultFolder>();
  allFolders.forEach(f => folderMap.set(f.id, f));

  const visited = new Set<string>();
  let cursor: string | null = candidateTargetId;

  while (cursor) {
    if (cursor === draggedFolderId) return true;
    if (visited.has(cursor)) return true; // Corrupted cycle guard
    visited.add(cursor);
    const node = folderMap.get(cursor);
    cursor = node?.parentId ?? null;
  }

  return false;
}

export async function moveFileToFolder(
  fileId: string,
  targetFolderId: string | null
): Promise<boolean> {
  const file = await vaultDb.files.get(fileId);
  if (!file) return false;

  const cleanTarget = targetFolderId || null;
  if (cleanTarget) {
    const folder = await vaultDb.folders.get(cleanTarget);
    if (!folder) return false;
  }

  if (file.folderId === cleanTarget) return true;

  await vaultDb.files.update(fileId, {
    folderId: cleanTarget,
    updatedAt: new Date().toISOString(),
  });
  emitVaultChange();
  return true;
}

export async function moveFolderToFolder(
  folderId: string,
  targetParentId: string | null
): Promise<{ ok: boolean; reason?: string }> {
  const folder = await vaultDb.folders.get(folderId);
  if (!folder) return { ok: false, reason: 'ไม่พบโฟลเดอร์ที่ต้องการย้าย' };

  const cleanTarget = targetParentId || null;

  if (cleanTarget === folderId) {
    return { ok: false, reason: 'ไม่สามารถย้ายโฟลเดอร์เข้าไปในตัวมันเองได้' };
  }

  if (cleanTarget) {
    const targetFolder = await vaultDb.folders.get(cleanTarget);
    if (!targetFolder) {
      return { ok: false, reason: 'ไม่พบโฟลเดอร์ปลายทาง' };
    }
    const isCycle = await isDescendantFolder(cleanTarget, folderId);
    if (isCycle) {
      return { ok: false, reason: 'ไม่สามารถย้ายโฟลเดอร์แม่เข้าไปไว้ในโฟลเดอร์ย่อยของตัวเองได้' };
    }
  }

  if (folder.parentId === cleanTarget) {
    return { ok: true };
  }

  await vaultDb.folders.update(folderId, {
    parentId: cleanTarget,
    updatedAt: new Date().toISOString(),
  });
  emitVaultChange();
  return { ok: true };
}

/**
 * คืนอาร์เรย์ลำดับโฟลเดอร์ตั้งแต่ Root จนถึงโฟลเดอร์ปัจจุบัน
 */
export async function getFolderFullPath(folderId: string | null): Promise<VaultFolder[]> {
  if (!folderId) return [];

  const allFolders = await vaultDb.folders.toArray();
  const folderMap = new Map<string, VaultFolder>();
  allFolders.forEach(f => folderMap.set(f.id, f));

  const path: VaultFolder[] = [];
  const visited = new Set<string>();
  let cursor: string | null = folderId;

  while (cursor) {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const node = folderMap.get(cursor);
    if (!node) break;
    path.unshift(node);
    cursor = node.parentId;
  }

  return path;
}

export async function getFolderFullPathString(folderId: string | null): Promise<string> {
  if (!folderId) return 'หน้าหลัก';
  const chain = await getFolderFullPath(folderId);
  if (chain.length === 0) return 'หน้าหลัก';
  return ['หน้าหลัก', ...chain.map(f => f.name)].join(' / ');
}

/**
 * สร้างรายการโฟลเดอร์แบบ Nested Tree สำหรับ Select/Dropdown
 * หากระบุ excludeFolderId จะตัดโฟลเดอร์นั้นและโฟลเดอร์ลูกหลานทั้งหมดออก
 */
export async function buildFolderTreeOptions(excludeFolderId?: string): Promise<FolderTreeOption[]> {
  const allFolders = await vaultDb.folders.toArray();
  const childrenMap = new Map<string | null, VaultFolder[]>();

  allFolders.forEach(f => {
    const key = f.parentId ?? null;
    const list = childrenMap.get(key) || [];
    list.push(f);
    childrenMap.set(key, list);
  });

  childrenMap.forEach(list => {
    list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
  });

  const excludedSet = new Set<string>();
  if (excludeFolderId) {
    const collectExcluded = (id: string) => {
      if (excludedSet.has(id)) return;
      excludedSet.add(id);
      const kids = childrenMap.get(id) || [];
      kids.forEach(k => collectExcluded(k.id));
    };
    collectExcluded(excludeFolderId);
  }

  const options: FolderTreeOption[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number, ancestorNames: string[]) => {
    const kids = childrenMap.get(parentId) || [];
    for (const folder of kids) {
      if (excludedSet.has(folder.id) || visited.has(folder.id)) continue;
      visited.add(folder.id);
      const prefix = depth === 0 ? '└─ ' : `${'　'.repeat(depth)}└─ `;
      const trail = ancestorNames.length > 0 ? `${ancestorNames.join(' / ')} / ${folder.name}` : folder.name;
      options.push({
        id: folder.id,
        name: folder.name,
        color: folder.color,
        parentId: folder.parentId,
        depth,
        displayLabel: depth === 0 ? `${prefix}${folder.name}` : `${prefix}${trail}`,
      });
      walk(folder.id, depth + 1, [...ancestorNames, folder.name]);
    }
  };

  walk(null, 0, []);
  return options;
}

/**
 * นับจำนวนโฟลเดอร์ย่อยและไฟล์ทั้งหมดทุกชั้นข้างในโฟลเดอร์เป้าหมาย
 */
export async function countFolderDescendants(
  folderId: string
): Promise<{ folderCount: number; fileCount: number }> {
  const [allFolders, allFiles] = await Promise.all([
    vaultDb.folders.toArray(),
    vaultDb.files.toArray(),
  ]);

  const childrenMap = new Map<string, string[]>();
  allFolders.forEach(f => {
    if (f.parentId) {
      const list = childrenMap.get(f.parentId) || [];
      list.push(f.id);
      childrenMap.set(f.parentId, list);
    }
  });

  const descendantFolderIds = new Set<string>();
  const stack: string[] = [folderId];
  const scopeSet = new Set<string>([folderId]);

  while (stack.length > 0) {
    const current = stack.pop()!;
    const kids = childrenMap.get(current) || [];
    for (const kidId of kids) {
      if (!scopeSet.has(kidId)) {
        scopeSet.add(kidId);
        descendantFolderIds.add(kidId);
        stack.push(kidId);
      }
    }
  }

  let fileCount = 0;
  for (const file of allFiles) {
    if (file.folderId && scopeSet.has(file.folderId)) {
      fileCount++;
    }
  }

  return {
    folderCount: descendantFolderIds.size,
    fileCount,
  };
}

/**
 * ลบโฟลเดอร์ภายใน Dexie Transaction:
 * - deleteContents === true: ลบโฟลเดอร์นี้ + โฟลเดอร์ย่อยทุกชั้น + ไฟล์ทั้งหมดข้างในทิ้งถาวร
 * - deleteContents === false: ลบเฉพาะโฟลเดอร์นี้ แล้วย้ายไฟล์และโฟลเดอร์ลูกชั้นแรกขึ้นไปยัง parentId ของมัน
 */
export async function deleteFolder(folderId: string, deleteContents: boolean): Promise<void> {
  await vaultDb.transaction('rw', vaultDb.folders, vaultDb.files, async () => {
    const targetFolder = await vaultDb.folders.get(folderId);
    if (!targetFolder) return;

    if (deleteContents) {
      const allFolders = await vaultDb.folders.toArray();
      const childrenMap = new Map<string, string[]>();
      allFolders.forEach(f => {
        if (f.parentId) {
          const list = childrenMap.get(f.parentId) || [];
          list.push(f.id);
          childrenMap.set(f.parentId, list);
        }
      });

      const toDeleteFolderIds = new Set<string>([folderId]);
      const stack = [folderId];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const kids = childrenMap.get(cur) || [];
        for (const kid of kids) {
          if (!toDeleteFolderIds.has(kid)) {
            toDeleteFolderIds.add(kid);
            stack.push(kid);
          }
        }
      }

      const allFiles = await vaultDb.files.toArray();
      const fileIdsToDelete = allFiles
        .filter(f => f.folderId !== null && toDeleteFolderIds.has(f.folderId))
        .map(f => f.id);

      if (fileIdsToDelete.length > 0) {
        await vaultDb.files.bulkDelete(fileIdsToDelete);
      }
      await vaultDb.folders.bulkDelete(Array.from(toDeleteFolderIds));
    } else {
      const promoteParentId = targetFolder.parentId ?? null;
      const now = new Date().toISOString();

      const directChildFolders = await vaultDb.folders.where('parentId').equals(folderId).toArray();
      for (const child of directChildFolders) {
        await vaultDb.folders.update(child.id, { parentId: promoteParentId, updatedAt: now });
      }

      const directFiles = await vaultDb.files.where('folderId').equals(folderId).toArray();
      for (const file of directFiles) {
        await vaultDb.files.update(file.id, { folderId: promoteParentId, updatedAt: now });
      }

      await vaultDb.folders.delete(folderId);
    }
  });

  emitVaultChange();
}

// ============================================================
// File Operations (Always Deep Cloned)
// ============================================================
export async function saveFileToVault(input: SaveVaultFileInput): Promise<VaultFile> {
  const now = new Date().toISOString();
  let validFolderId: string | null = input.folderId || null;
  if (validFolderId) {
    const folder = await vaultDb.folders.get(validFolderId);
    if (!folder) validFolderId = null;
  }

  const sourceInfo = VAULT_SOURCE_META[input.sourceMenuId];
  const file: VaultFile = {
    id: generateVaultUuid(),
    folderId: validFolderId,
    title: input.title.trim() || 'เอกสารไม่มีชื่อ',
    docType: input.docType,
    sourceMenuId: input.sourceMenuId,
    sourceMenuLabel: input.sourceMenuLabel || sourceInfo?.label || 'เอกสาร EduPlan AI',
    payload: deepClone(input.payload),
    summaryMeta: deepClone(input.summaryMeta || {}),
    generatedAt: input.generatedAt || now,
    createdAt: now,
    updatedAt: now,
  };

  await vaultDb.files.add(file);
  emitVaultChange();
  return deepClone(file);
}

export async function saveManyFilesToVault(inputs: SaveVaultFileInput[]): Promise<VaultFile[]> {
  if (inputs.length === 0) return [];
  const now = new Date().toISOString();
  const created: VaultFile[] = [];

  await vaultDb.transaction('rw', vaultDb.folders, vaultDb.files, async () => {
    for (const input of inputs) {
      let validFolderId: string | null = input.folderId || null;
      if (validFolderId) {
        const folder = await vaultDb.folders.get(validFolderId);
        if (!folder) validFolderId = null;
      }
      const sourceInfo = VAULT_SOURCE_META[input.sourceMenuId];
      const file: VaultFile = {
        id: generateVaultUuid(),
        folderId: validFolderId,
        title: input.title.trim() || 'เอกสารไม่มีชื่อ',
        docType: input.docType,
        sourceMenuId: input.sourceMenuId,
        sourceMenuLabel: input.sourceMenuLabel || sourceInfo?.label || 'เอกสาร EduPlan AI',
        payload: deepClone(input.payload),
        summaryMeta: deepClone(input.summaryMeta || {}),
        generatedAt: input.generatedAt || now,
        createdAt: now,
        updatedAt: now,
      };
      created.push(file);
    }
    await vaultDb.files.bulkAdd(created);
  });

  emitVaultChange();
  return deepClone(created);
}

export async function updateVaultFilePayload(
  fileId: string,
  newPayload: unknown,
  newTitle?: string,
  newSummaryMeta?: VaultFileSummaryMeta
): Promise<VaultFile | null> {
  const existing = await vaultDb.files.get(fileId);
  if (!existing) return null;

  const updatedAt = new Date().toISOString();
  const patch: Partial<VaultFile> = {
    payload: deepClone(newPayload),
    updatedAt,
  };
  if (newTitle !== undefined && newTitle.trim()) {
    patch.title = newTitle.trim();
  }
  if (newSummaryMeta !== undefined) {
    patch.summaryMeta = deepClone(newSummaryMeta);
  }

  await vaultDb.files.update(fileId, patch);
  emitVaultChange();
  return deepClone({ ...existing, ...patch });
}

export async function updateVaultFileMeta(
  fileId: string,
  patch: { title?: string; folderId?: string | null }
): Promise<VaultFile | null> {
  const existing = await vaultDb.files.get(fileId);
  if (!existing) return null;

  const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
  let nextFolderId = patch.folderId !== undefined ? (patch.folderId || null) : existing.folderId;

  if (nextFolderId) {
    const folder = await vaultDb.folders.get(nextFolderId);
    if (!folder) nextFolderId = null;
  }

  const updatedAt = new Date().toISOString();
  await vaultDb.files.update(fileId, {
    title: nextTitle,
    folderId: nextFolderId,
    updatedAt,
  });

  emitVaultChange();
  return deepClone({ ...existing, title: nextTitle, folderId: nextFolderId, updatedAt });
}

export async function deleteVaultFile(fileId: string): Promise<void> {
  await vaultDb.files.delete(fileId);
  emitVaultChange();
}

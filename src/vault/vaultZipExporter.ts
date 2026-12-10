/**
 * EduPlan AI — Vault Recursive Folder ZIP Exporter (v6.0 Phase 2.1)
 * ============================================================
 * ดาวน์โหลดโฟลเดอร์ใน Local Document Vault เป็นไฟล์ .zip โดยคงโครงสร้างโฟลเดอร์ย่อยทุกชั้น
 * - Lazy Import pizzip, file-saver และตัวสร้าง .docx เพื่อลดขนาด Initial Bundle (Phase 3 Ready)
 * - ล้างอักขระต้องห้ามในชื่อไฟล์/โฟลเดอร์ และต่อท้าย (2), (3) อัตโนมัติเมื่อชื่อซ้ำในโฟลเดอร์เดียวกัน
 * ============================================================
 */

import type { AnyRubricPayload, LessonPlanData, LongTermPlanData } from '../types';
import {
  escapeHtml,
  listAllFiles,
  listAllFolders,
  type VaultFile,
  type VaultFolder,
} from './vaultDb';
import { showVaultToast } from './folderModal';

/**
 * ทำความสะอาดชื่อไฟล์/โฟลเดอร์ให้ปลอดภัยในไฟล์ .zip ทุก OS
 */
export function sanitizeZipName(raw: string, fallback = 'เอกสาร'): string {
  const cleaned = String(raw || '')
    .replace(/[/\\:*?"<>|\x00-\x1F]/g, '_')
    .replace(/\.docx$/i, '')
    .replace(/_+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[._]+|[._]+$/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

export interface ZipEntryPlan {
  file: VaultFile;
  zipPath: string; // เช่น "หน่วยที่ 1/แผนที่ 1.docx" หรือ "แผนที่ 1 (2).docx"
}

/**
 * รวบรวมรายการไฟล์ทั้งหมดในโฟลเดอร์และโฟลเดอร์ย่อยทุกชั้นแบบ Recursive พร้อมกำหนดพาธใน .zip ที่ไม่ซ้ำกัน
 */
export function collectRecursiveZipEntries(
  rootFolderId: string,
  allFolders: VaultFolder[],
  allFiles: VaultFile[]
): { rootFolder: VaultFolder | null; entries: ZipEntryPlan[] } {
  const folderById = new Map<string, VaultFolder>();
  const childrenByParent = new Map<string, VaultFolder[]>();
  const filesByFolder = new Map<string, VaultFile[]>();

  for (const f of allFolders) {
    folderById.set(f.id, f);
    if (f.parentId) {
      const list = childrenByParent.get(f.parentId) || [];
      list.push(f);
      childrenByParent.set(f.parentId, list);
    }
  }

  for (const file of allFiles) {
    if (file.folderId) {
      const list = filesByFolder.get(file.folderId) || [];
      list.push(file);
      filesByFolder.set(file.folderId, list);
    }
  }

  const rootFolder = folderById.get(rootFolderId) || null;
  if (!rootFolder) {
    return { rootFolder: null, entries: [] };
  }

  const entries: ZipEntryPlan[] = [];
  const visitedFolders = new Set<string>();
  const usedPathsLower = new Set<string>();

  const claimUniqueFilePath = (dirPrefix: string, rawBaseName: string): string => {
    const safeBase = sanitizeZipName(rawBaseName, 'เอกสาร');
    let candidate = dirPrefix ? `${dirPrefix}/${safeBase}.docx` : `${safeBase}.docx`;
    let counter = 2;
    while (usedPathsLower.has(candidate.toLowerCase())) {
      candidate = dirPrefix
        ? `${dirPrefix}/${safeBase} (${counter}).docx`
        : `${safeBase} (${counter}).docx`;
      counter++;
    }
    usedPathsLower.add(candidate.toLowerCase());
    return candidate;
  };

  const traverse = (currentId: string, relDir: string) => {
    if (visitedFolders.has(currentId)) return;
    visitedFolders.add(currentId);

    const directFiles = (filesByFolder.get(currentId) || []).slice().sort((a, b) =>
      a.title.localeCompare(b.title, 'th', { numeric: true, sensitivity: 'base' })
    );
    for (const file of directFiles) {
      entries.push({
        file,
        zipPath: claimUniqueFilePath(relDir, file.title),
      });
    }

    const subFolders = (childrenByParent.get(currentId) || []).slice().sort((a, b) =>
      a.name.localeCompare(b.name, 'th', { numeric: true, sensitivity: 'base' })
    );

    const usedSubDirs = new Set<string>();
    for (const sub of subFolders) {
      const safeFolderBase = sanitizeZipName(sub.name, 'โฟลเดอร์');
      let folderSeg = safeFolderBase;
      let fCounter = 2;
      while (usedSubDirs.has(folderSeg.toLowerCase())) {
        folderSeg = `${safeFolderBase} (${fCounter})`;
        fCounter++;
      }
      usedSubDirs.add(folderSeg.toLowerCase());

      const nextDir = relDir ? `${relDir}/${folderSeg}` : folderSeg;
      traverse(sub.id, nextDir);
    }
  };

  traverse(rootFolderId, '');
  return { rootFolder, entries };
}

function mountZipProgressOverlay(folderName: string, total: number): {
  update: (done: number, currentTitle: string) => void;
  close: () => void;
} {
  document.getElementById('vault-zip-progress-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'vault-zip-progress-overlay';
  overlay.className = 'vault-modal-backdrop';
  overlay.style.zIndex = '12500';
  overlay.innerHTML = `
    <div class="vault-modal-card" style="max-width: 440px;" role="status" aria-live="polite">
      <div class="flex items-center gap-3.5 mb-4">
        <div class="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
          <svg class="w-6 h-6 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle>
            <path class="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
          </svg>
        </div>
        <div class="min-w-0 flex-1">
          <h3 class="text-base font-extrabold text-slate-900 truncate">กำลังบีบอัดโฟลเดอร์เป็น .zip</h3>
          <p class="text-xs text-slate-500 truncate">${escapeHtml(folderName)}</p>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between text-xs font-bold text-slate-700">
          <span id="vzp-status">กำลังจัดเตรียมเอกสาร (0 / ${total} ไฟล์)...</span>
          <span id="vzp-pct">0%</span>
        </div>
        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/80">
          <div id="vzp-bar" class="h-full bg-blue-600 transition-all duration-200" style="width: 0%"></div>
        </div>
        <p id="vzp-current" class="text-[11px] text-slate-500 truncate">กำลังเริ่มต้น...</p>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const statusEl = overlay.querySelector<HTMLElement>('#vzp-status');
  const pctEl = overlay.querySelector<HTMLElement>('#vzp-pct');
  const barEl = overlay.querySelector<HTMLElement>('#vzp-bar');
  const currentEl = overlay.querySelector<HTMLElement>('#vzp-current');

  return {
    update(done: number, currentTitle: string) {
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
      if (statusEl) statusEl.textContent = `กำลังจัดเตรียมเอกสาร (${done} / ${total} ไฟล์)...`;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (barEl) barEl.style.width = `${pct}%`;
      if (currentEl) currentEl.textContent = currentTitle;
    },
    close() {
      overlay.remove();
    },
  };
}

/**
 * สร้าง .zip Blob จากรายการเอกสาร (สามารถเรียกทดสอบได้โดยตรงทั้งฝั่ง Browser และ Node Test)
 */
export async function buildVaultFolderZipBlob(
  rootFolderId: string,
  allFolders: VaultFolder[],
  allFiles: VaultFile[],
  onProgress?: (done: number, total: number, currentTitle: string) => void
): Promise<{ folderName: string; fileCount: number; blob: Blob } | null> {
  const { rootFolder, entries } = collectRecursiveZipEntries(rootFolderId, allFolders, allFiles);
  if (!rootFolder || entries.length === 0) return null;

  const [
    { default: PizZip },
    { generateLessonPlanDocxBlob: buildLessonPlanDocxBlob },
    { buildRubricDocxBlob },
    { buildLongTermDocxBlob },
  ] = await Promise.all([
    import('pizzip'),
    import('../docx/lessonPlanDocx'),
    import('../docx/rubricDocx'),
    import('../docx/longTermDocx'),
  ]);

  const zip = new PizZip();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    onProgress?.(i, entries.length, entry.file.title);

    let docxBlob: Blob;
    if (entry.file.docType === 'lesson_plan') {
      docxBlob = await buildLessonPlanDocxBlob(entry.file.payload as LessonPlanData);
    } else if (entry.file.docType === 'rubric') {
      docxBlob = await buildRubricDocxBlob(entry.file.payload as AnyRubricPayload);
    } else {
      docxBlob = await buildLongTermDocxBlob(entry.file.payload as LongTermPlanData);
    }

    const buf = await docxBlob.arrayBuffer();
    zip.file(entry.zipPath, new Uint8Array(buf));
    onProgress?.(i + 1, entries.length, entry.file.title);
  }

  const zipBlob = zip.generate({
    type: 'blob',
    mimeType: 'application/zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    folderName: rootFolder.name,
    fileCount: entries.length,
    blob: zipBlob,
  };
}

/**
 * ดาวน์โหลดโฟลเดอร์และโฟลเดอร์ย่อยทั้งหมดเป็นไฟล์ .zip
 */
export async function exportVaultFolderAsZip(folderId: string): Promise<number> {
  const [allFolders, allFiles] = await Promise.all([listAllFolders(), listAllFiles()]);
  const { rootFolder, entries } = collectRecursiveZipEntries(folderId, allFolders, allFiles);

  if (!rootFolder) {
    showVaultToast('ไม่พบโฟลเดอร์ที่เลือก', 'error');
    return 0;
  }

  if (entries.length === 0) {
    showVaultToast('โฟลเดอร์นี้ยังไม่มีไฟล์สำหรับดาวน์โหลด', 'info');
    return 0;
  }

  const progress = mountZipProgressOverlay(rootFolder.name, entries.length);
  try {
    const res = await buildVaultFolderZipBlob(
      folderId,
      allFolders,
      allFiles,
      (done, _total, title) => progress.update(done, title)
    );
    if (!res) {
      showVaultToast('โฟลเดอร์นี้ยังไม่มีไฟล์สำหรับดาวน์โหลด', 'info');
      return 0;
    }

    const { saveAs } = await import('file-saver');
    const safeZipName = `${sanitizeZipName(res.folderName, 'EduPlan_Folder')}_EduPlan.zip`;
    saveAs(res.blob, safeZipName);

    showVaultToast(
      `ดาวน์โหลด "${safeZipName}" สำเร็จ (${res.fileCount} ไฟล์)`,
      'success'
    );
    return res.fileCount;
  } catch (err) {
    console.error('[VaultZip] Export failed:', err);
    showVaultToast('เกิดข้อผิดพลาดในการสร้างไฟล์ .zip กรุณาลองใหม่อีกครั้ง', 'error');
    return 0;
  } finally {
    progress.close();
  }
}

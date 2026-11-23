/**
 * EduPlan AI — Unified Save-to-Vault Modal (`src/vault/saveModal.ts`)
 * ============================================================
 * Modal กลางที่เรียกใช้ได้จากทั้ง 4 เมนูเจนเอกสาร + Batch Save All
 * - แก้ไขชื่อไฟล์ก่อนบันทึก
 * - เลือกโฟลเดอร์ปลายทางแบบ Nested Tree (Indented Select)
 * - ปุ่มลัด "+ สร้างโฟลเดอร์ใหม่" ภายใน Modal แล้วเลือกทันที
 * - Deep Clone ข้อมูลล่าสุดลง `eduplan_vault_db` แยกขาดจากหน้าเจน
 * - Toast แจ้งเตือนสำเร็จพร้อมปุ่มลัด [ เปิดดูในคลังข้อมูล ]
 * ============================================================
 */

import {
  VAULT_SOURCE_META,
  buildFolderTreeOptions,
  escapeHtml,
  saveFileToVault,
  saveManyFilesToVault,
  type SaveVaultFileInput,
  type VaultDocType,
  type VaultFile,
  type VaultFileSummaryMeta,
  type VaultSourceMenuId,
} from './vaultDb';
import { openFolderModal, showVaultToast, svgClose, svgDocIcon } from './folderModal';

let onOpenVaultHandler: ((folderId?: string | null) => void) | null = null;

/**
 * ลงทะเบียนฟังก์ชันสำหรับเปิดเข้าสู่หน้าคลังข้อมูลจากปุ่มลัดบน Toast
 */
export function configureVaultNavigation(handler: (folderId?: string | null) => void): void {
  onOpenVaultHandler = handler;
}

export interface SaveToVaultModalOptions {
  defaultTitle: string;
  docType: VaultDocType;
  sourceMenuId: VaultSourceMenuId;
  sourceMenuLabel?: string;
  payload: unknown;
  summaryMeta?: VaultFileSummaryMeta;
  generatedAt?: string;
  initialFolderId?: string | null;
  onSaved?: (savedFile: VaultFile) => void;
}

export interface SaveBatchItem {
  title: string;
  payload: unknown;
  summaryMeta?: VaultFileSummaryMeta;
  generatedAt?: string;
}

export interface SaveBatchToVaultModalOptions {
  items: SaveBatchItem[];
  docType: VaultDocType;
  sourceMenuId: VaultSourceMenuId;
  sourceMenuLabel?: string;
  suggestedFolderName?: string;
  onSaved?: (savedFiles: VaultFile[]) => void;
}

async function populateFolderSelect(
  selectEl: HTMLSelectElement,
  selectedFolderId: string | null
): Promise<void> {
  const options = await buildFolderTreeOptions();
  selectEl.innerHTML = [
    `<option value="">หน้าหลัก (Root)</option>`,
    ...options.map(
      opt => `<option value="${escapeHtml(opt.id)}">${escapeHtml(opt.displayLabel)}</option>`
    ),
  ].join('');
  selectEl.value = selectedFolderId || '';
}

/**
 * เปิด Modal จัดเก็บเอกสารรายไฟล์ลงคลังข้อมูล
 */
export async function openSaveToVaultModal(options: SaveToVaultModalOptions): Promise<void> {
  const sourceMeta = VAULT_SOURCE_META[options.sourceMenuId];
  let selectedFolderId: string | null = options.initialFolderId ?? null;

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 500px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
        <div class="flex items-center gap-2.5">
          <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
               style="background-color: ${sourceMeta.badgeBg}; border: 1px solid ${sourceMeta.badgeBorder};">
            ${svgDocIcon(sourceMeta.accent, 'w-5 h-5')}
          </div>
          <div>
            <h3 class="text-lg font-extrabold text-slate-900">จัดเก็บไฟล์ลงคลังข้อมูล</h3>
            <span class="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full mt-0.5"
                  style="background-color: ${sourceMeta.badgeBg}; color: ${sourceMeta.badgeText}; border: 1px solid ${sourceMeta.badgeBorder};">
              ${escapeHtml(options.sourceMenuLabel || sourceMeta.label)}
            </span>
          </div>
        </div>
        <button type="button" data-vs-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <form id="vs-save-form" class="space-y-4">
        <div>
          <label for="vs-file-title" class="block text-sm font-bold text-slate-800 mb-1.5">
            ชื่อไฟล์เอกสาร <span class="text-red-500">*</span>
          </label>
          <input
            id="vs-file-title"
            type="text"
            class="vault-input"
            maxlength="160"
            value="${escapeHtml(options.defaultTitle)}"
            placeholder="ระบุชื่อไฟล์สำหรับค้นหาในคลัง"
            required
          />
        </div>

        <div>
          <div class="flex items-center justify-between mb-1.5">
            <label for="vs-folder-select" class="text-sm font-bold text-slate-800">
              โฟลเดอร์ปลายทาง
            </label>
            <button
              type="button"
              id="vs-create-folder-btn"
              class="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span>สร้างโฟลเดอร์ใหม่</span>
            </button>
          </div>
          <select id="vs-folder-select" class="vault-select">
            <option value="">กำลังโหลดโฟลเดอร์...</option>
          </select>
        </div>

        <div class="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
          ข้อมูลจะถูกสำเนาแยก (Deep Clone) และจัดเก็บไว้ในเครื่องของคุณอย่างเป็นส่วนตัว การแก้ไขไฟล์ในคลังภายหลังจะไม่กระทบเอกสารบนหน้าสร้างแผน
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button type="button" data-vs-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
          <button type="submit" id="vs-confirm-btn" class="vault-btn vault-btn-primary">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M17.593 3.322c1.1.128 1.907 1.077 1.907 2.185V21L12 17.25 4.5 21V5.507c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0Z" />
            </svg>
            <span>ยืนยันการจัดเก็บ</span>
          </button>
        </div>
      </form>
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

  const titleInput = backdrop.querySelector<HTMLInputElement>('#vs-file-title')!;
  const folderSelect = backdrop.querySelector<HTMLSelectElement>('#vs-folder-select')!;
  const createFolderBtn = backdrop.querySelector<HTMLButtonElement>('#vs-create-folder-btn')!;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#vs-confirm-btn')!;

  await populateFolderSelect(folderSelect, selectedFolderId);

  folderSelect.addEventListener('change', () => {
    selectedFolderId = folderSelect.value || null;
  });

  createFolderBtn.addEventListener('click', () => {
    openFolderModal({
      mode: 'create',
      parentId: selectedFolderId,
      onSaved: async created => {
        selectedFolderId = created.id;
        await populateFolderSelect(folderSelect, selectedFolderId);
      },
    });
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vs-close]').forEach(el => el.addEventListener('click', close));

  backdrop.querySelector<HTMLFormElement>('#vs-save-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const cleanTitle = titleInput.value.trim();
    if (!cleanTitle) {
      showVaultToast('กรุณากรอกชื่อไฟล์เอกสาร', 'error');
      titleInput.focus();
      return;
    }

    confirmBtn.disabled = true;
    try {
      const targetFolderId = folderSelect.value || null;
      const saved = await saveFileToVault({
        folderId: targetFolderId,
        title: cleanTitle,
        docType: options.docType,
        sourceMenuId: options.sourceMenuId,
        sourceMenuLabel: options.sourceMenuLabel || sourceMeta.label,
        payload: options.payload,
        summaryMeta: options.summaryMeta,
        generatedAt: options.generatedAt,
      });

      close();
      showVaultToast(
        `จัดเก็บไฟล์ "${saved.title}" ลงคลังเรียบร้อยแล้ว`,
        'success',
        onOpenVaultHandler
          ? {
              label: 'เปิดดูในคลังข้อมูล',
              onClick: () => onOpenVaultHandler?.(saved.folderId),
            }
          : undefined
      );
      options.onSaved?.(saved);
    } catch (err) {
      console.error('[Vault] Failed to save file:', err);
      confirmBtn.disabled = false;
      showVaultToast('เกิดข้อผิดพลาดในการจัดเก็บไฟล์ลงคลัง', 'error');
    }
  });

  document.body.appendChild(backdrop);
  setTimeout(() => {
    titleInput.focus();
    titleInput.select();
  }, 20);
}

/**
 * เปิด Modal จัดเก็บแผนที่สร้างเสร็จแล้วทั้งหมดจาก Batch ลงโฟลเดอร์ปลายทางรวดเดียว
 */
export async function openSaveBatchToVaultModal(
  options: SaveBatchToVaultModalOptions
): Promise<void> {
  if (!options.items || options.items.length === 0) {
    showVaultToast('ยังไม่มีแผนการสอนที่สร้างเสร็จสมบูรณ์สำหรับจัดเก็บ', 'info');
    return;
  }

  const sourceMeta = VAULT_SOURCE_META[options.sourceMenuId];
  let selectedFolderId: string | null = null;

  const previewListHtml = options.items
    .slice(0, 6)
    .map(
      (item, idx) => `
      <li class="flex items-center gap-2 text-xs text-slate-700 py-1 border-b border-slate-100 last:border-b-0">
        <span class="w-5 h-5 rounded-full bg-amber-100 text-amber-800 font-bold flex items-center justify-center shrink-0 text-[10px]">${idx + 1}</span>
        <span class="truncate">${escapeHtml(item.title)}</span>
      </li>
    `
    )
    .join('');

  const remainingCount = Math.max(0, options.items.length - 6);

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 520px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
        <div>
          <h3 class="text-lg font-extrabold text-slate-900">จัดเก็บแผนที่เสร็จแล้วทั้งหมดเข้าคลัง</h3>
          <p class="text-xs text-slate-500 mt-0.5">
            พร้อมจัดเก็บ <strong>${options.items.length} แผน</strong> ลงในโฟลเดอร์เดียวกันแบบ Deep Clone
          </p>
        </div>
        <button type="button" data-vsb-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3 mb-4">
        <div class="text-xs font-bold text-slate-700 mb-1.5">ตัวอย่างรายการที่จะจัดเก็บ (${options.items.length} ไฟล์)</div>
        <ul class="max-h-36 overflow-y-auto">
          ${previewListHtml}
          ${remainingCount > 0 ? `<li class="text-xs text-slate-500 pt-1.5 pl-7">และอีก ${remainingCount} แผน...</li>` : ''}
        </ul>
      </div>

      <form id="vsb-form" class="space-y-4">
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <label for="vsb-folder-select" class="text-sm font-bold text-slate-800">
              เลือกโฟลเดอร์ปลายทาง
            </label>
            <button
              type="button"
              id="vsb-create-folder-btn"
              class="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span>สร้างโฟลเดอร์ใหม่</span>
            </button>
          </div>
          <select id="vsb-folder-select" class="vault-select">
            <option value="">กำลังโหลดโฟลเดอร์...</option>
          </select>
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button type="button" data-vsb-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
          <button type="submit" id="vsb-confirm-btn" class="vault-btn vault-btn-primary">
            ยืนยันจัดเก็บทั้งหมด (${options.items.length} แผน)
          </button>
        </div>
      </form>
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

  const folderSelect = backdrop.querySelector<HTMLSelectElement>('#vsb-folder-select')!;
  const createFolderBtn = backdrop.querySelector<HTMLButtonElement>('#vsb-create-folder-btn')!;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#vsb-confirm-btn')!;

  await populateFolderSelect(folderSelect, selectedFolderId);

  folderSelect.addEventListener('change', () => {
    selectedFolderId = folderSelect.value || null;
  });

  createFolderBtn.addEventListener('click', () => {
    openFolderModal({
      mode: 'create',
      parentId: selectedFolderId,
      onSaved: async created => {
        selectedFolderId = created.id;
        await populateFolderSelect(folderSelect, selectedFolderId);
      },
    });
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vsb-close]').forEach(el => el.addEventListener('click', close));

  backdrop.querySelector<HTMLFormElement>('#vsb-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'กำลังจัดเก็บข้อมูล...';

    try {
      const targetFolderId = folderSelect.value || null;
      const inputs: SaveVaultFileInput[] = options.items.map(item => ({
        folderId: targetFolderId,
        title: item.title,
        docType: options.docType,
        sourceMenuId: options.sourceMenuId,
        sourceMenuLabel: options.sourceMenuLabel || sourceMeta.label,
        payload: item.payload,
        summaryMeta: item.summaryMeta,
        generatedAt: item.generatedAt,
      }));

      const savedFiles = await saveManyFilesToVault(inputs);
      close();
      showVaultToast(
        `จัดเก็บแผนการสอนทั้งหมด ${savedFiles.length} แผนเข้าคลังเรียบร้อยแล้ว`,
        'success',
        onOpenVaultHandler
          ? {
              label: 'เปิดดูในคลังข้อมูล',
              onClick: () => onOpenVaultHandler?.(targetFolderId),
            }
          : undefined
      );
      options.onSaved?.(savedFiles);
    } catch (err) {
      console.error('[Vault] Batch save error:', err);
      confirmBtn.disabled = false;
      confirmBtn.textContent = `ยืนยันจัดเก็บทั้งหมด (${options.items.length} แผน)`;
      showVaultToast('เกิดข้อผิดพลาดระหว่างจัดเก็บแผนทั้งหมด', 'error');
    }
  });

  document.body.appendChild(backdrop);
}

/**
 * EduPlan AI — Vault Folder Modals, Shared SVG Icons & Toast Helpers
 * ============================================================
 * - Modal สร้าง/แก้ไขโฟลเดอร์ (ชื่อ + 10 สี Preset + Color Picker + Live Preview)
 * - Modal ยืนยันลบโฟลเดอร์แบบปลอดภัย (นับไฟล์/โฟลเดอร์ย่อย + Checkbox ลบทั้งหมดค่าเริ่มต้นไม่ติ๊ก)
 * - Confirmation Dialog กลาง + Toast รองรับปุ่มลัด [ เปิดดูในคลังข้อมูล ]
 * ============================================================
 */

import {
  VAULT_FOLDER_COLORS,
  countFolderDescendants,
  createFolder,
  deleteFolder,
  escapeHtml,
  hexToRgba,
  sanitizeHexColor,
  updateFolder,
  type VaultFolder,
} from './vaultDb';

// ============================================================
// Vector SVG Icons (Zero Emoji — EduPlan Design System)
// ============================================================
export function svgFolderSolid(color: string, sizeClass = 'w-8 h-8'): string {
  const safeColor = sanitizeHexColor(color);
  return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="${safeColor}" aria-hidden="true">
    <path d="M19.5 21a3 3 0 0 0 3-3v-4.5a3 3 0 0 0-3-3h-15a3 3 0 0 0-3 3V18a3 3 0 0 0 3 3h15ZM1.5 10.146V6a3 3 0 0 1 3-3h5.379a2.25 2.25 0 0 1 1.59.659l2.122 2.121c.14.141.331.22.53.22H19.5a3 3 0 0 1 3 3v1.146A4.483 4.483 0 0 0 19.5 9h-15a4.483 4.483 0 0 0-3 1.146Z" />
  </svg>`;
}

export function svgDocIcon(accentColor = '#2563EB', sizeClass = 'w-5 h-5'): string {
  const safeColor = sanitizeHexColor(accentColor);
  return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="none" stroke="${safeColor}" stroke-width="1.8" aria-hidden="true">
    <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
  </svg>`;
}

export function svgKebab(sizeClass = 'w-4 h-4'): string {
  return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M10.5 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm0 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm0 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Z" clip-rule="evenodd" />
  </svg>`;
}

export function svgClose(sizeClass = 'w-5 h-5'): string {
  return `<svg class="${sizeClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
  </svg>`;
}

// ============================================================
// Vault Toast Notification (with optional action button)
// ============================================================
export function showVaultToast(
  message: string,
  type: 'success' | 'error' | 'info' = 'info',
  action?: { label: string; onClick: () => void }
): void {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.style.display = 'inline-flex';
  toast.style.alignItems = 'center';
  toast.style.flexWrap = 'wrap';
  toast.style.gap = '6px';

  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  toast.appendChild(textSpan);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-10px)';
    toast.style.transition = 'all 0.22s ease';
    setTimeout(() => toast.remove(), 240);
  };

  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vault-toast-action-btn';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      dismiss();
      action.onClick();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  setTimeout(dismiss, action ? 5200 : 3400);
}

// ============================================================
// Generic Confirm Dialog
// ============================================================
export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function openConfirmDialog(options: ConfirmDialogOptions): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 430px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 mb-3">
        <h3 class="text-lg font-bold text-slate-900">${escapeHtml(options.title)}</h3>
        <button type="button" data-vc-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>
      <p class="text-sm text-slate-600 leading-relaxed mb-6">${escapeHtml(options.message)}</p>
      <div class="flex items-center justify-end gap-2.5">
        <button type="button" data-vc-close class="vault-btn vault-btn-secondary">
          ${escapeHtml(options.cancelLabel || 'ยกเลิก')}
        </button>
        <button type="button" data-vc-confirm class="vault-btn ${options.danger ? 'vault-btn-danger' : 'vault-btn-primary'}">
          ${escapeHtml(options.confirmLabel || 'ยืนยัน')}
        </button>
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

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vc-close]').forEach(el => el.addEventListener('click', close));
  backdrop.querySelector('[data-vc-confirm]')?.addEventListener('click', async () => {
    close();
    await options.onConfirm();
  });

  document.body.appendChild(backdrop);
}

// ============================================================
// Create / Edit Folder Modal (10 Preset Colors + Color Picker + Live Preview)
// ============================================================
export interface FolderModalOptions {
  mode: 'create' | 'edit';
  parentId?: string | null;
  folder?: VaultFolder;
  onSaved?: (folder: VaultFolder) => void;
}

export function openFolderModal(options: FolderModalOptions): void {
  const isEdit = options.mode === 'edit' && !!options.folder;
  let selectedColor = sanitizeHexColor(options.folder?.color || '#2563EB');

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';

  const swatchHtml = VAULT_FOLDER_COLORS.map(
    preset => `
      <button
        type="button"
        class="vault-color-swatch ${preset.hex === selectedColor ? 'is-selected' : ''}"
        style="background-color: ${preset.hex};"
        data-vf-color="${preset.hex}"
        title="${escapeHtml(preset.name)} (${preset.hex})"
        aria-label="เลือกสี${escapeHtml(preset.name)}"
      ></button>
    `
  ).join('');

  backdrop.innerHTML = `
    <div class="vault-modal-card" role="dialog" aria-modal="true">
      <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
        <div>
          <h3 class="text-lg font-extrabold text-slate-900">
            ${isEdit ? 'แก้ไขชื่อและสีโฟลเดอร์' : 'สร้างโฟลเดอร์ใหม่'}
          </h3>
          <p class="text-xs text-slate-500 mt-0.5">จัดหมวดหมู่เอกสารและเลือกสีประจำโฟลเดอร์ให้ค้นหาง่าย</p>
        </div>
        <button type="button" data-vf-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <!-- Live Preview -->
      <div id="vf-preview-box" class="flex items-center gap-3.5 p-3.5 rounded-2xl border mb-4 transition-colors"
           style="background-color: ${hexToRgba(selectedColor, 0.08)}; border-color: ${hexToRgba(selectedColor, 0.35)};">
        <div id="vf-preview-icon" class="shrink-0">${svgFolderSolid(selectedColor, 'w-11 h-11')}</div>
        <div class="min-w-0 flex-1">
          <div id="vf-preview-name" class="font-bold text-slate-900 text-base truncate">
            ${escapeHtml(options.folder?.name || 'ชื่อโฟลเดอร์ตัวอย่าง')}
          </div>
          <div class="text-xs text-slate-500 mt-0.5">ตัวอย่างการแสดงผลบนการ์ดโฟลเดอร์</div>
        </div>
      </div>

      <form id="vf-folder-form" class="space-y-4">
        <div>
          <label for="vf-name-input" class="block text-sm font-bold text-slate-800 mb-1.5">
            ชื่อโฟลเดอร์ <span class="text-red-500">*</span>
          </label>
          <input
            id="vf-name-input"
            type="text"
            class="vault-input"
            maxlength="80"
            placeholder="เช่น ม.2 เทอม 1, หน่วยที่ 1, แผนคณิตศาสตร์"
            value="${escapeHtml(options.folder?.name || '')}"
            required
          />
        </div>

        <div>
          <label class="block text-sm font-bold text-slate-800 mb-2">เลือกสีโฟลเดอร์</label>
          <div class="flex flex-wrap items-center gap-2.5 mb-3">
            ${swatchHtml}
          </div>
          <div class="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <label for="vf-color-picker" class="text-xs font-semibold text-slate-600">เลือกสีอิสระ:</label>
            <input
              id="vf-color-picker"
              type="color"
              value="${selectedColor}"
              class="w-8 h-8 rounded cursor-pointer border border-slate-300 bg-white p-0.5"
            />
            <span id="vf-color-hex" class="text-xs font-mono font-bold text-slate-700">${selectedColor}</span>
          </div>
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button type="button" data-vf-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
          <button type="submit" class="vault-btn vault-btn-primary">
            ${isEdit ? 'บันทึกการแก้ไข' : 'สร้างโฟลเดอร์'}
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

  const nameInput = backdrop.querySelector<HTMLInputElement>('#vf-name-input')!;
  const colorPicker = backdrop.querySelector<HTMLInputElement>('#vf-color-picker')!;
  const hexLabel = backdrop.querySelector<HTMLElement>('#vf-color-hex')!;
  const previewBox = backdrop.querySelector<HTMLElement>('#vf-preview-box')!;
  const previewIcon = backdrop.querySelector<HTMLElement>('#vf-preview-icon')!;
  const previewName = backdrop.querySelector<HTMLElement>('#vf-preview-name')!;
  const swatches = backdrop.querySelectorAll<HTMLButtonElement>('[data-vf-color]');

  const updatePreview = () => {
    const cleanHex = sanitizeHexColor(selectedColor);
    previewBox.style.backgroundColor = hexToRgba(cleanHex, 0.08);
    previewBox.style.borderColor = hexToRgba(cleanHex, 0.35);
    previewIcon.innerHTML = svgFolderSolid(cleanHex, 'w-11 h-11');
    previewName.textContent = nameInput.value.trim() || 'ชื่อโฟลเดอร์ตัวอย่าง';
    hexLabel.textContent = cleanHex;
    colorPicker.value = cleanHex;
    swatches.forEach(s => {
      s.classList.toggle('is-selected', (s.dataset.vfColor || '').toUpperCase() === cleanHex);
    });
  };

  nameInput.addEventListener('input', updatePreview);

  swatches.forEach(btn => {
    btn.addEventListener('click', () => {
      selectedColor = sanitizeHexColor(btn.dataset.vfColor);
      updatePreview();
    });
  });

  colorPicker.addEventListener('input', () => {
    selectedColor = sanitizeHexColor(colorPicker.value);
    updatePreview();
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vf-close]').forEach(el => el.addEventListener('click', close));

  backdrop.querySelector<HTMLFormElement>('#vf-folder-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const trimmedName = nameInput.value.trim();
    if (!trimmedName) {
      showVaultToast('กรุณากรอกชื่อโฟลเดอร์', 'error');
      nameInput.focus();
      return;
    }

    try {
      let saved: VaultFolder | null = null;
      if (isEdit && options.folder) {
        saved = await updateFolder(options.folder.id, { name: trimmedName, color: selectedColor });
        showVaultToast(`อัปเดตโฟลเดอร์ "${trimmedName}" เรียบร้อยแล้ว`, 'success');
      } else {
        saved = await createFolder(trimmedName, selectedColor, options.parentId ?? null);
        showVaultToast(`สร้างโฟลเดอร์ "${trimmedName}" เรียบร้อยแล้ว`, 'success');
      }
      close();
      if (saved && options.onSaved) {
        options.onSaved(saved);
      }
    } catch (err) {
      console.error('[Vault] Failed to save folder:', err);
      showVaultToast('ไม่สามารถบันทึกโฟลเดอร์ได้ กรุณาลองใหม่', 'error');
    }
  });

  document.body.appendChild(backdrop);
  setTimeout(() => {
    nameInput.focus();
    nameInput.select();
  }, 20);
}

// ============================================================
// Safe Folder Deletion Modal (Checks Descendants + Checkbox)
// ============================================================
export async function openDeleteFolderModal(
  folder: VaultFolder,
  onDeleted?: () => void
): Promise<void> {
  const { folderCount, fileCount } = await countFolderDescendants(folder.id);
  const hasContents = folderCount > 0 || fileCount > 0;

  if (!hasContents) {
    openConfirmDialog({
      title: 'ยืนยันการลบโฟลเดอร์',
      message: `ต้องการลบโฟลเดอร์ "${folder.name}" ออกจากคลังข้อมูลหรือไม่?`,
      confirmLabel: 'ลบโฟลเดอร์',
      danger: true,
      onConfirm: async () => {
        await deleteFolder(folder.id, false);
        showVaultToast(`ลบโฟลเดอร์ "${folder.name}" เรียบร้อยแล้ว`, 'info');
        onDeleted?.();
      },
    });
    return;
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 500px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
        <div class="flex items-center gap-2.5">
          <div class="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
            </svg>
          </div>
          <div>
            <h3 class="text-lg font-extrabold text-slate-900">ยืนยันการลบโฟลเดอร์</h3>
            <p class="text-xs text-slate-500">ตรวจสอบข้อมูลที่อยู่ภายในโฟลเดอร์ก่อนดำเนินการ</p>
          </div>
        </div>
        <button type="button" data-vdf-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <div class="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 mb-4 text-sm text-amber-950 leading-relaxed">
        โฟลเดอร์ <strong>${escapeHtml(folder.name)}</strong> มีข้อมูลอยู่ข้างใน
        (<strong>${folderCount} โฟลเดอร์ย่อย, ${fileCount} ไฟล์</strong>)
        หากเลือกลบทั้งหมด ไฟล์ข้างในจะหายไปถาวร
      </div>

      <label class="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer hover:border-red-300 transition-colors mb-4">
        <input id="vdf-delete-all-checkbox" type="checkbox" class="mt-1 w-4 h-4 accent-red-600 cursor-pointer shrink-0" />
        <div class="text-sm">
          <div class="font-bold text-slate-900">ลบไฟล์และโฟลเดอร์ย่อยข้างในทั้งหมดทิ้งถาวรด้วย</div>
          <ul class="mt-1.5 space-y-1 text-xs text-slate-600 list-disc pl-4">
            <li><strong>ถ้าไม่ติ๊ก:</strong> จะลบเฉพาะตัวโฟลเดอร์นี้ และย้ายไฟล์/โฟลเดอร์ข้างในออกไปไว้ที่โฟลเดอร์แม่ (หรือหน้าหลัก) แทน</li>
            <li class="text-red-700"><strong>ถ้าติ๊ก:</strong> จะลบโฟลเดอร์นี้พร้อมไฟล์และโฟลเดอร์ย่อยข้างในทั้งหมดทิ้งถาวร (กู้คืนไม่ได้)</li>
          </ul>
        </div>
      </label>

      <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
        <button type="button" data-vdf-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
        <button type="button" id="vdf-confirm-btn" class="vault-btn vault-btn-primary">
          ลบเฉพาะโฟลเดอร์ (ย้ายข้อมูลออก)
        </button>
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

  const checkbox = backdrop.querySelector<HTMLInputElement>('#vdf-delete-all-checkbox')!;
  const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#vdf-confirm-btn')!;

  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      confirmBtn.className = 'vault-btn vault-btn-danger';
      confirmBtn.textContent = 'ลบโฟลเดอร์และข้อมูลทั้งหมดถาวร';
    } else {
      confirmBtn.className = 'vault-btn vault-btn-primary';
      confirmBtn.textContent = 'ลบเฉพาะโฟลเดอร์ (ย้ายข้อมูลออก)';
    }
  });

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vdf-close]').forEach(el => el.addEventListener('click', close));

  confirmBtn.addEventListener('click', async () => {
    const deleteAll = checkbox.checked;
    confirmBtn.disabled = true;
    try {
      await deleteFolder(folder.id, deleteAll);
      close();
      showVaultToast(
        deleteAll
          ? `ลบโฟลเดอร์ "${folder.name}" และข้อมูลภายในทั้งหมดเรียบร้อยแล้ว`
          : `ลบโฟลเดอร์ "${folder.name}" และย้ายข้อมูลข้างในออกไปยังระดับก่อนหน้าแล้ว`,
        'info'
      );
      onDeleted?.();
    } catch (err) {
      console.error('[Vault] Delete folder error:', err);
      confirmBtn.disabled = false;
      showVaultToast('เกิดข้อผิดพลาดในการลบโฟลเดอร์', 'error');
    }
  });

  document.body.appendChild(backdrop);
}

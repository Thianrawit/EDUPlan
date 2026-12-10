/**
 * EduPlan AI — Custom Context Menu & File/Folder Info/Move Modals
 * ============================================================
 * - ดักจับ Right-Click (`contextmenu`) และปุ่มจุดสามจุด (`⋮`) บนการ์ดไฟล์และโฟลเดอร์
 * - คำนวณพิกัดขอบจอ (Viewport Clamping) ไม่ให้เมนูล้นตกขอบ และปิดอัตโนมัติเมื่อคลิกนอกหรือกด Esc
 * - เมนูไฟล์: เปิดดู | ดาวน์โหลด (เป็น Word) | ข้อมูลไฟล์ | เปลี่ยนชื่อ / ย้ายโฟลเดอร์ | ลบไฟล์
 * - เมนูโฟลเดอร์: เปิดโฟลเดอร์ | แก้ไขชื่อและสี | ย้ายโฟลเดอร์ | ลบโฟลเดอร์
 * ============================================================
 */

import type { AnyRubricPayload, LessonPlanData, LongTermPlanData } from '../types';
import { exportToDocx } from '../exporter';
import { exportRubricToDocx } from '../rubricExporter';
import { exportLongTermToDocx } from '../longTermExporter';
import {
  VAULT_SOURCE_META,
  buildFolderTreeOptions,
  deleteVaultFile,
  escapeHtml,
  formatThaiDateTime,
  getFolderFullPathString,
  moveFolderToFolder,
  updateVaultFileMeta,
  type VaultFile,
  type VaultFolder,
} from './vaultDb';
import {
  openConfirmDialog,
  openDeleteFolderModal,
  openFolderModal,
  showVaultToast,
  svgClose,
  svgDocIcon,
  svgFolderSolid,
} from './folderModal';
import { openVaultViewer } from './vaultViewer';
import { triggerSendLessonPlanToRubric } from '../pipelineBridge';
import { exportVaultFolderAsZip } from './vaultZipExporter';

// ============================================================
// Singleton Floating Context Menu Controller
// ============================================================
let activeMenuEl: HTMLElement | null = null;
let activeCleanup: (() => void) | null = null;

export function closeVaultContextMenu(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (activeMenuEl) {
    activeMenuEl.remove();
    activeMenuEl = null;
  }
}

interface ContextMenuItemSpec {
  label: string;
  iconSvg: string;
  danger?: boolean;
  dividerBefore?: boolean;
  onClick: () => void | Promise<void>;
}

function mountContextMenu(
  x: number,
  y: number,
  items: ContextMenuItemSpec[]
): void {
  closeVaultContextMenu();

  const menu = document.createElement('div');
  menu.className = 'vault-context-menu';
  menu.setAttribute('role', 'menu');
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.style.visibility = 'hidden';

  items.forEach(item => {
    if (item.dividerBefore) {
      const divider = document.createElement('div');
      divider.className = 'vault-context-divider';
      menu.appendChild(divider);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vault-context-item ${item.danger ? 'is-danger' : ''}`;
    btn.setAttribute('role', 'menuitem');
    btn.innerHTML = `${item.iconSvg}<span>${escapeHtml(item.label)}</span>`;
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      closeVaultContextMenu();
      await item.onClick();
    });
    menu.appendChild(btn);
  });

  document.body.appendChild(menu);
  activeMenuEl = menu;

  // คำนวณขอบจอไม่ให้เมนูล้นตกขอบ (Viewport Clamping)
  const rect = menu.getBoundingClientRect();
  const pad = 12;
  let clampedX = x;
  let clampedY = y;

  if (clampedX + rect.width + pad > window.innerWidth) {
    clampedX = Math.max(pad, window.innerWidth - rect.width - pad);
  }
  if (clampedY + rect.height + pad > window.innerHeight) {
    clampedY = Math.max(pad, window.innerHeight - rect.height - pad);
  }
  if (clampedX < pad) clampedX = pad;
  if (clampedY < pad) clampedY = pad;

  menu.style.left = `${clampedX}px`;
  menu.style.top = `${clampedY}px`;
  menu.style.visibility = 'visible';

  const onOutsidePointer = (e: Event) => {
    if (!menu.contains(e.target as Node)) {
      closeVaultContextMenu();
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeVaultContextMenu();
  };
  const onScrollOrResize = () => closeVaultContextMenu();

  // Bind on next tick so the opening click doesn't immediately close it
  const timer = window.setTimeout(() => {
    document.addEventListener('mousedown', onOutsidePointer, true);
    document.addEventListener('contextmenu', onOutsidePointer, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
  }, 0);

  activeCleanup = () => {
    window.clearTimeout(timer);
    document.removeEventListener('mousedown', onOutsidePointer, true);
    document.removeEventListener('contextmenu', onOutsidePointer, true);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onScrollOrResize);
    window.removeEventListener('scroll', onScrollOrResize, true);
  };
}

function resolveMenuCoordinates(trigger: MouseEvent | HTMLElement): { x: number; y: number } {
  if (trigger instanceof MouseEvent) {
    return { x: trigger.clientX, y: trigger.clientY };
  }
  const rect = trigger.getBoundingClientRect();
  return { x: rect.right - 220, y: rect.bottom + 6 };
}

// ============================================================
// Direct Word (.docx) Download without opening Viewer
// ============================================================
export async function downloadVaultFileAsDocx(file: VaultFile): Promise<void> {
  try {
    if (file.docType === 'lesson_plan') {
      await exportToDocx(file.payload as LessonPlanData, file.title);
    } else if (file.docType === 'rubric') {
      await exportRubricToDocx(file.payload as AnyRubricPayload, file.title);
    } else {
      await exportLongTermToDocx(file.payload as LongTermPlanData, file.title);
    }
    showVaultToast(`ดาวน์โหลด "${file.title}.docx" เรียบร้อยแล้ว`, 'success');
  } catch (err) {
    console.error('[Vault] Direct docx download failed:', err);
    showVaultToast('เกิดข้อผิดพลาดในการสร้างไฟล์ Word (.docx)', 'error');
  }
}

// ============================================================
// File Info Modal ("ข้อมูลไฟล์")
// ============================================================
export async function openFileInfoModal(file: VaultFile): Promise<void> {
  const fullPath = await getFolderFullPathString(file.folderId);
  const sourceMeta = VAULT_SOURCE_META[file.sourceMenuId] || VAULT_SOURCE_META.lesson_plan;

  const docTypeLabel =
    file.docType === 'lesson_plan'
      ? 'แผนการจัดการเรียนรู้ (11 หัวข้อ)'
      : file.docType === 'rubric'
        ? 'เกณฑ์การประเมินรูบริกสกอร์'
        : 'โครงการจัดการเรียนรู้ระยะยาว (5 ส่วน)';

  const meta = file.summaryMeta || {};

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 500px;" role="dialog" aria-modal="true">
      <div class="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
               style="background-color: ${sourceMeta.badgeBg}; border: 1px solid ${sourceMeta.badgeBorder};">
            ${svgDocIcon(sourceMeta.accent, 'w-5 h-5')}
          </div>
          <div class="min-w-0">
            <h3 class="text-lg font-extrabold text-slate-900">ข้อมูลไฟล์เอกสาร</h3>
            <p class="text-xs text-slate-500 truncate">${escapeHtml(docTypeLabel)}</p>
          </div>
        </div>
        <button type="button" data-vfi-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <dl class="space-y-3 text-sm mb-5">
        <div class="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
          <dt class="text-xs font-semibold text-slate-500 mb-0.5">ชื่อไฟล์</dt>
          <dd class="font-bold text-slate-900 break-words">${escapeHtml(file.title)}</dd>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <dt class="text-xs font-semibold text-slate-500 mb-1">เจนจากเมนู</dt>
            <dd>
              <span class="inline-block text-xs font-bold px-2.5 py-0.5 rounded-full"
                    style="background-color: ${sourceMeta.badgeBg}; color: ${sourceMeta.badgeText}; border: 1px solid ${sourceMeta.badgeBorder};">
                ${escapeHtml(file.sourceMenuLabel || sourceMeta.label)}
              </span>
            </dd>
          </div>

          <div class="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <dt class="text-xs font-semibold text-slate-500 mb-1">ตำแหน่งโฟลเดอร์</dt>
            <dd class="font-semibold text-slate-800 break-words text-xs leading-relaxed">${escapeHtml(fullPath)}</dd>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div class="border border-slate-200 rounded-xl p-2.5">
            <dt class="text-[11px] font-semibold text-slate-500">เจนเอกสารเมื่อ</dt>
            <dd class="text-xs font-bold text-slate-800 mt-0.5">${escapeHtml(formatThaiDateTime(file.generatedAt))}</dd>
          </div>
          <div class="border border-slate-200 rounded-xl p-2.5">
            <dt class="text-[11px] font-semibold text-slate-500">จัดเก็บลงคลังเมื่อ</dt>
            <dd class="text-xs font-bold text-slate-800 mt-0.5">${escapeHtml(formatThaiDateTime(file.createdAt))}</dd>
          </div>
          <div class="border border-slate-200 rounded-xl p-2.5">
            <dt class="text-[11px] font-semibold text-slate-500">แก้ไขล่าสุดเมื่อ</dt>
            <dd class="text-xs font-bold text-slate-800 mt-0.5">${escapeHtml(formatThaiDateTime(file.updatedAt))}</dd>
          </div>
        </div>

        <div class="border border-slate-200 rounded-xl p-3">
          <dt class="text-xs font-semibold text-slate-500 mb-1.5">รายละเอียดย่อ</dt>
          <dd class="grid grid-cols-2 gap-y-1.5 gap-x-3 text-xs">
            <div><span class="text-slate-500">รายวิชา:</span> <strong class="text-slate-800">${escapeHtml(meta.subject || '-')}</strong></div>
            <div><span class="text-slate-500">ระดับชั้น:</span> <strong class="text-slate-800">${escapeHtml(meta.grade || '-')}</strong></div>
            ${meta.courseCode ? `<div><span class="text-slate-500">รหัสวิชา:</span> <strong class="text-slate-800">${escapeHtml(meta.courseCode)}</strong></div>` : ''}
            ${meta.topic ? `<div class="col-span-2"><span class="text-slate-500">เรื่อง / หัวข้อ:</span> <strong class="text-slate-800">${escapeHtml(meta.topic)}</strong></div>` : ''}
          </dd>
        </div>
      </dl>

      <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-vfi-close class="vault-btn vault-btn-primary">ปิดหน้าต่าง</button>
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
  backdrop.querySelectorAll('[data-vfi-close]').forEach(el => el.addEventListener('click', close));

  document.body.appendChild(backdrop);
}

// ============================================================
// Rename / Move File Modal
// ============================================================
export async function openRenameMoveFileModal(
  file: VaultFile,
  onUpdated?: () => void
): Promise<void> {
  const folderOptions = await buildFolderTreeOptions();
  const optionsHtml = [
    `<option value="">หน้าหลัก (Root)</option>`,
    ...folderOptions.map(
      opt => `<option value="${escapeHtml(opt.id)}">${escapeHtml(opt.displayLabel)}</option>`
    ),
  ].join('');

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 470px;" role="dialog" aria-modal="true">
      <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
        <h3 class="text-lg font-extrabold text-slate-900">เปลี่ยนชื่อ / ย้ายโฟลเดอร์</h3>
        <button type="button" data-vrm-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <form id="vrm-form" class="space-y-4">
        <div>
          <label for="vrm-title" class="block text-sm font-bold text-slate-800 mb-1.5">ชื่อไฟล์</label>
          <input id="vrm-title" type="text" class="vault-input" maxlength="160" value="${escapeHtml(file.title)}" required />
        </div>
        <div>
          <label for="vrm-folder" class="block text-sm font-bold text-slate-800 mb-1.5">ย้ายไปยังโฟลเดอร์</label>
          <select id="vrm-folder" class="vault-select">${optionsHtml}</select>
        </div>
        <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button type="button" data-vrm-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
          <button type="submit" class="vault-btn vault-btn-primary">บันทึกการเปลี่ยนแปลง</button>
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

  const titleInput = backdrop.querySelector<HTMLInputElement>('#vrm-title')!;
  const folderSelect = backdrop.querySelector<HTMLSelectElement>('#vrm-folder')!;
  folderSelect.value = file.folderId || '';

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vrm-close]').forEach(el => el.addEventListener('click', close));

  backdrop.querySelector<HTMLFormElement>('#vrm-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const cleanTitle = titleInput.value.trim();
    if (!cleanTitle) {
      showVaultToast('กรุณากรอกชื่อไฟล์', 'error');
      return;
    }
    await updateVaultFileMeta(file.id, {
      title: cleanTitle,
      folderId: folderSelect.value || null,
    });
    close();
    showVaultToast(`อัปเดตไฟล์ "${cleanTitle}" เรียบร้อยแล้ว`, 'success');
    onUpdated?.();
  });

  document.body.appendChild(backdrop);
  setTimeout(() => {
    titleInput.focus();
    titleInput.select();
  }, 20);
}

// ============================================================
// Move Folder Modal (With Infinite Cycle Guard)
// ============================================================
export async function openMoveFolderModal(
  folder: VaultFolder,
  onMoved?: () => void
): Promise<void> {
  const folderOptions = await buildFolderTreeOptions(folder.id);
  const optionsHtml = [
    `<option value="">หน้าหลัก (Root)</option>`,
    ...folderOptions.map(
      opt => `<option value="${escapeHtml(opt.id)}">${escapeHtml(opt.displayLabel)}</option>`
    ),
  ].join('');

  const backdrop = document.createElement('div');
  backdrop.className = 'vault-modal-backdrop';
  backdrop.innerHTML = `
    <div class="vault-modal-card" style="max-width: 460px;" role="dialog" aria-modal="true">
      <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
        <div class="flex items-center gap-2.5 min-w-0">
          ${svgFolderSolid(folder.color, 'w-7 h-7 shrink-0')}
          <div class="min-w-0">
            <h3 class="text-lg font-extrabold text-slate-900">ย้ายโฟลเดอร์</h3>
            <p class="text-xs text-slate-500 truncate">${escapeHtml(folder.name)}</p>
          </div>
        </div>
        <button type="button" data-vmf-close class="vault-card-kebab" aria-label="ปิดหน้าต่าง">${svgClose()}</button>
      </div>

      <form id="vmf-form" class="space-y-4">
        <div>
          <label for="vmf-parent" class="block text-sm font-bold text-slate-800 mb-1.5">
            เลือกโฟลเดอร์ปลายทาง
          </label>
          <select id="vmf-parent" class="vault-select">${optionsHtml}</select>
        </div>
        <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button type="button" data-vmf-close class="vault-btn vault-btn-secondary">ยกเลิก</button>
          <button type="submit" class="vault-btn vault-btn-primary">ย้ายโฟลเดอร์</button>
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

  const parentSelect = backdrop.querySelector<HTMLSelectElement>('#vmf-parent')!;
  parentSelect.value = folder.parentId || '';

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('[data-vmf-close]').forEach(el => el.addEventListener('click', close));

  backdrop.querySelector<HTMLFormElement>('#vmf-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const targetParentId = parentSelect.value || null;
    const res = await moveFolderToFolder(folder.id, targetParentId);
    if (!res.ok) {
      showVaultToast(res.reason || 'ไม่สามารถย้ายโฟลเดอร์ได้', 'error');
      return;
    }
    close();
    showVaultToast(`ย้ายโฟลเดอร์ "${folder.name}" เรียบร้อยแล้ว`, 'success');
    onMoved?.();
  });

  document.body.appendChild(backdrop);
}

// ============================================================
// Show File Context Menu
// ============================================================
export function showFileContextMenu(
  file: VaultFile,
  trigger: MouseEvent | HTMLElement,
  onMutated?: () => void
): void {
  const { x, y } = resolveMenuCoordinates(trigger);

  const items: ContextMenuItemSpec[] = [
    {
      label: 'เปิดดู',
      iconSvg: `<svg class="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" /><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>`,
      onClick: () => openVaultViewer(file.id, onMutated),
    },
  ];

  if (file.docType === 'lesson_plan') {
    items.push({
      label: 'สร้างเกณฑ์รูบริกจากแผนนี้ทันที',
      iconSvg: `<svg class="w-4 h-4 text-purple-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" /></svg>`,
      onClick: () => triggerSendLessonPlanToRubric(file.payload as LessonPlanData, file.title),
    });
  }

  items.push(
    {
      label: 'ดาวน์โหลด (เป็น Word)',
      iconSvg: `<svg class="w-4 h-4 text-emerald-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>`,
      onClick: () => downloadVaultFileAsDocx(file),
    },
    {
      label: 'ข้อมูลไฟล์',
      iconSvg: `<svg class="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" /></svg>`,
      onClick: () => openFileInfoModal(file),
    },
    {
      label: 'เปลี่ยนชื่อ / ย้ายโฟลเดอร์',
      iconSvg: `<svg class="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" /></svg>`,
      onClick: () => openRenameMoveFileModal(file, onMutated),
    },
    {
      label: 'ลบไฟล์',
      danger: true,
      dividerBefore: true,
      iconSvg: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>`,
      onClick: () => {
        openConfirmDialog({
          title: 'ยืนยันการลบไฟล์',
          message: `ต้องการลบไฟล์ "${file.title}" ออกจากคลังข้อมูลอย่างถาวรหรือไม่?`,
          confirmLabel: 'ลบไฟล์ถาวร',
          danger: true,
          onConfirm: async () => {
            await deleteVaultFile(file.id);
            showVaultToast(`ลบไฟล์ "${file.title}" เรียบร้อยแล้ว`, 'info');
            onMutated?.();
          },
        });
      },
    }
  );

  mountContextMenu(x, y, items);
}

// ============================================================
// Show Folder Context Menu
// ============================================================
export function showFolderContextMenu(
  folder: VaultFolder,
  trigger: MouseEvent | HTMLElement,
  callbacks: {
    onOpen: (folderId: string) => void;
    onMutated?: () => void;
  }
): void {
  const { x, y } = resolveMenuCoordinates(trigger);

  mountContextMenu(x, y, [
    {
      label: 'เปิดโฟลเดอร์',
      iconSvg: `<svg class="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 0 0-1.883 2.542l.857 6a2.25 2.25 0 0 0 2.227 1.932H19.05a2.25 2.25 0 0 0 2.227-1.932l.857-6a2.25 2.25 0 0 0-1.883-2.542m-16.5 0V6A2.25 2.25 0 0 1 6 3.75h3.879a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 0 1.06.44H18A2.25 2.25 0 0 1 20.25 9v.776" /></svg>`,
      onClick: () => callbacks.onOpen(folder.id),
    },
    {
      label: 'ดาวน์โหลดโฟลเดอร์ (.zip)',
      iconSvg: `<svg class="w-4 h-4 text-emerald-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5m8.25 3v6.75m0 0-3-3m3 3 3-3M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" /></svg>`,
      onClick: () => {
        void exportVaultFolderAsZip(folder.id);
      },
    },
    {
      label: 'แก้ไขชื่อและสี',
      iconSvg: `<svg class="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9.53 16.122a3 3 0 0 0-5.78 1.128 2.25 2.25 0 0 1-2.4 2.245 4.5 4.5 0 0 0 8.4-2.245c0-.399-.078-.78-.22-1.128Zm0 0a15.998 15.998 0 0 0 3.388-1.62m-5.043-.025a15.994 15.994 0 0 1 1.622-3.395m3.42 3.42a15.995 15.995 0 0 0 4.764-4.648l3.876-5.814a1.151 1.151 0 0 0-1.597-1.597L14.146 6.32a15.996 15.996 0 0 0-4.649 4.763m3.42 3.42a6.776 6.776 0 0 0-3.42-3.42" /></svg>`,
      onClick: () =>
        openFolderModal({
          mode: 'edit',
          folder,
          onSaved: () => callbacks.onMutated?.(),
        }),
    },
    {
      label: 'ย้ายโฟลเดอร์',
      iconSvg: `<svg class="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" /></svg>`,
      onClick: () => openMoveFolderModal(folder, callbacks.onMutated),
    },
    {
      label: 'ลบโฟลเดอร์',
      danger: true,
      dividerBefore: true,
      iconSvg: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>`,
      onClick: () => openDeleteFolderModal(folder, callbacks.onMutated),
    },
  ]);
}

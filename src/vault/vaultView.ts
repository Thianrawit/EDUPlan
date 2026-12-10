/**
 * EduPlan AI — Local Document Vault Workspace (`#vault-view`)
 * ============================================================
 * หน้าจัดการไฟล์และโฟลเดอร์หลัก:
 * - แถบควบคุมด้านบน: กลับหน้าหลัก, Search ข้ามทุกโฟลเดอร์, Filter Pills, + สร้างโฟลเดอร์, Export/Import .json
 * - Breadcrumb Navigation ซ้อนไม่จำกัดชั้น พร้อมเป็น Drop Zone สำหรับลากไฟล์/โฟลเดอร์ออก
 * - การ์ดโฟลเดอร์และไฟล์ พร้อม Drag & Drop (ตรวจสอบ Cycle Guard ด้วย isDescendantFolder)
 * - รองรับคลิกขวา (Custom Context Menu) และปุ่ม ⋮ บนการ์ดทุกใบ
 * - อัปเดต Badge จำนวนไฟล์/โฟลเดอร์บนหน้า Home Hub อัตโนมัติ
 * ============================================================
 */

import {
  VAULT_SOURCE_META,
  escapeHtml,
  formatThaiDateTime,
  getFolderFullPath,
  getVaultStats,
  hexToRgba,
  listAllFiles,
  listAllFolders,
  moveFileToFolder,
  moveFolderToFolder,
  onVaultChange,
  sanitizeHexColor,
  type VaultFile,
  type VaultFolder,
  type VaultSourceMenuId,
} from './vaultDb';
import {
  openFolderModal,
  showVaultToast,
  svgDocIcon,
  svgFolderSolid,
  svgKebab,
} from './folderModal';
import { exportVaultBackupJson, openImportBackupFlow } from './vaultBackup';
import {
  closeVaultContextMenu,
  showFileContextMenu,
  showFolderContextMenu,
} from './contextMenu';
import { openVaultViewer } from './vaultViewer';
import { exportVaultFolderAsZip } from './vaultZipExporter';

export interface VaultControllerCallbacks {
  onBackHome: () => void;
}

type SourceFilterValue = 'all' | VaultSourceMenuId;
export type VaultSortOption =
  | 'updated_desc'
  | 'created_desc'
  | 'created_asc'
  | 'name_asc'
  | 'name_desc'
  | 'source_asc';

const STORAGE_KEY_VAULT_SORT = 'eduplan_vault_sort';

const SORT_OPTIONS: Array<{ id: VaultSortOption; label: string }> = [
  { id: 'updated_desc', label: 'แก้ไขล่าสุด (ใหม่ -> เก่า)' },
  { id: 'created_desc', label: 'วันที่สร้าง (ใหม่ -> เก่า)' },
  { id: 'created_asc', label: 'วันที่สร้าง (เก่า -> ใหม่)' },
  { id: 'name_asc', label: 'ชื่อ (ก-ฮ / A-Z)' },
  { id: 'name_desc', label: 'ชื่อ (ฮ-ก / Z-A)' },
  { id: 'source_asc', label: 'ประเภทเมนูต้นทาง' },
];

const SOURCE_ORDER: Record<VaultSourceMenuId, number> = {
  lesson_plan: 1,
  rubric: 2,
  long_term: 3,
  batch_structure: 4,
};

function loadSavedSortOption(): VaultSortOption {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VAULT_SORT);
    if (SORT_OPTIONS.some(o => o.id === raw)) {
      return raw as VaultSortOption;
    }
  } catch {
    // ignore
  }
  return 'updated_desc';
}

function saveSortOption(opt: VaultSortOption): void {
  try {
    localStorage.setItem(STORAGE_KEY_VAULT_SORT, opt);
  } catch {
    // ignore
  }
}

export function sortVaultFolders(folders: VaultFolder[], sortBy: VaultSortOption): VaultFolder[] {
  const list = folders.slice();
  const cmpName = (a: VaultFolder, b: VaultFolder) =>
    a.name.localeCompare(b.name, 'th', { numeric: true, sensitivity: 'base' });
  list.sort((a, b) => {
    switch (sortBy) {
      case 'updated_desc':
        return (b.updatedAt || '').localeCompare(a.updatedAt || '') || cmpName(a, b);
      case 'created_desc':
        return (b.createdAt || '').localeCompare(a.createdAt || '') || cmpName(a, b);
      case 'created_asc':
        return (a.createdAt || '').localeCompare(b.createdAt || '') || cmpName(a, b);
      case 'name_asc':
        return cmpName(a, b);
      case 'name_desc':
        return cmpName(b, a);
      case 'source_asc':
      default:
        return cmpName(a, b);
    }
  });
  return list;
}

export function sortVaultFiles(files: VaultFile[], sortBy: VaultSortOption): VaultFile[] {
  const list = files.slice();
  const cmpName = (a: VaultFile, b: VaultFile) =>
    a.title.localeCompare(b.title, 'th', { numeric: true, sensitivity: 'base' });
  list.sort((a, b) => {
    switch (sortBy) {
      case 'updated_desc':
        return (b.updatedAt || '').localeCompare(a.updatedAt || '') || cmpName(a, b);
      case 'created_desc':
        return (b.createdAt || '').localeCompare(a.createdAt || '') || cmpName(a, b);
      case 'created_asc':
        return (a.createdAt || '').localeCompare(b.createdAt || '') || cmpName(a, b);
      case 'name_asc':
        return cmpName(a, b);
      case 'name_desc':
        return cmpName(b, a);
      case 'source_asc': {
        const rankA = SOURCE_ORDER[a.sourceMenuId] ?? 99;
        const rankB = SOURCE_ORDER[b.sourceMenuId] ?? 99;
        return rankA - rankB || cmpName(a, b);
      }
      default:
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }
  });
  return list;
}

interface DragPayload {
  kind: 'file' | 'folder';
  id: string;
}

const FILTER_OPTIONS: Array<{ id: SourceFilterValue; label: string }> = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'lesson_plan', label: 'แผนการสอน 11 หัวข้อ' },
  { id: 'rubric', label: 'เกณฑ์รูบริก' },
  { id: 'long_term', label: 'โครงการระยะยาว' },
  { id: 'batch_structure', label: 'แผนจากโครงสร้างรายวิชา' },
];

class VaultWorkspaceController {
  private callbacks: VaultControllerCallbacks | null = null;
  private currentFolderId: string | null = null;
  private searchQuery = '';
  private sourceFilter: SourceFilterValue = 'all';
  private sortBy: VaultSortOption = loadSavedSortOption();
  private activeDrag: DragPayload | null = null;
  private initialized = false;
  private renderToken = 0;

  // Snapshot cache สำหรับการเข้าถึงเร็วจาก Event Delegation
  private folderMap = new Map<string, VaultFolder>();
  private fileMap = new Map<string, VaultFile>();

  public init(callbacks: VaultControllerCallbacks): void {
    this.callbacks = callbacks;
    if (!this.initialized) {
      this.initialized = true;
      onVaultChange(() => {
        void this.refreshHomeBadge();
        const section = document.getElementById('vault-view');
        if (section && !section.classList.contains('hidden')) {
          void this.render();
        }
      });

      // รองรับปุ่ม Back ของเบราว์เซอร์ / มือถือ: ถอยขึ้นโฟลเดอร์ต้นทางทีละชั้นจนถึง Root แล้วจึงออกหน้าหลัก
      window.addEventListener('popstate', e => {
        const section = document.getElementById('vault-view');
        if (!section || section.classList.contains('hidden')) return;
        // หากกำลังเปิด Document Viewer หรือ Modal อยู่ ไม่เปลี่ยนโฟลเดอร์
        if (document.getElementById('vault-viewer-overlay') || document.querySelector('.vault-modal-backdrop')) {
          return;
        }
        closeVaultContextMenu();

        if (this.currentFolderId !== null) {
          const parentId = this.folderMap.get(this.currentFolderId)?.parentId ?? null;
          this.currentFolderId = parentId;
          this.searchQuery = '';
          this.sourceFilter = 'all';
          // ป้องกันการหลุดออกจากหน้าเว็บหาก history stack มาจากทางลัด (เช่น Toast)
          if (!e.state || !(e.state as Record<string, unknown>).eduplanVault) {
            try {
              window.history.pushState({ eduplanVault: true, folderId: parentId }, '');
            } catch {
              // ignore history errors
            }
          }
          void this.render();
          return;
        }

        // อยู่หน้า Root แล้ว -> กด Back เพื่อออกไปยังหน้าหลัก (Home Hub)
        if (!e.state || !(e.state as Record<string, unknown>).eduplanVault) {
          this.callbacks?.onBackHome();
        }
      });
    }
    void this.refreshHomeBadge();
  }

  public async refreshHomeBadge(): Promise<void> {
    const badgeEl = document.getElementById('vault-home-badge');
    if (!badgeEl) return;
    try {
      const { fileCount, folderCount } = await getVaultStats();
      badgeEl.textContent = `${fileCount} ไฟล์ • ${folderCount} โฟลเดอร์`;
    } catch (err) {
      console.warn('[Vault] Failed to read stats for home badge:', err);
    }
  }

  private pushVaultHistory(folderId: string | null): void {
    try {
      const curState = window.history.state as Record<string, unknown> | null;
      if (curState?.eduplanVault && (curState.folderId ?? null) === folderId) return;
      window.history.pushState({ eduplanVault: true, folderId }, '');
    } catch {
      // ignore history API errors in restricted contexts
    }
  }

  private replaceVaultHistory(folderId: string | null): void {
    try {
      window.history.replaceState({ eduplanVault: true, folderId }, '');
    } catch {
      // ignore
    }
  }

  private navigateToFolder(folderId: string | null): void {
    this.currentFolderId = folderId;
    this.searchQuery = '';
    this.sourceFilter = 'all';
    this.pushVaultHistory(folderId);
    void this.render();
  }

  /**
   * ย้อนกลับทีละระดับ:
   * - หากอยู่ในโฟลเดอร์ย่อย -> ถอยกลับไปยังโฟลเดอร์ต้นทาง (parentId) ทีละขั้นจนถึง Root
   * - หากอยู่ที่ Root แล้ว -> ออกจากคลังกลับไปยังหน้าหลัก (Home Hub)
   */
  public goBack(): void {
    closeVaultContextMenu();
    if (this.currentFolderId !== null) {
      const parentId = this.folderMap.get(this.currentFolderId)?.parentId ?? null;
      this.currentFolderId = parentId;
      this.searchQuery = '';
      this.sourceFilter = 'all';
      this.replaceVaultHistory(parentId);
      void this.render();
      return;
    }
    this.callbacks?.onBackHome();
  }

  public async open(targetFolderId?: string | null): Promise<void> {
    if (targetFolderId !== undefined) {
      this.currentFolderId = targetFolderId;
      this.searchQuery = '';
      this.sourceFilter = 'all';
    }
    this.pushVaultHistory(this.currentFolderId);
    await this.render();
  }

  private getFolderPathLabelFromMap(folderId: string | null): string {
    if (!folderId) return 'หน้าหลัก';
    const names: string[] = [];
    const visited = new Set<string>();
    let cursor: string | null = folderId;
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const node = this.folderMap.get(cursor);
      if (!node) break;
      names.unshift(node.name);
      cursor = node.parentId;
    }
    return names.length > 0 ? ['หน้าหลัก', ...names].join(' / ') : 'หน้าหลัก';
  }

  private getDirectChildCounts(
    allFolders: VaultFolder[],
    allFiles: VaultFile[]
  ): Map<string, { folders: number; files: number }> {
    const counts = new Map<string, { folders: number; files: number }>();
    allFolders.forEach(f => counts.set(f.id, { folders: 0, files: 0 }));

    allFolders.forEach(f => {
      if (f.parentId && counts.has(f.parentId)) {
        counts.get(f.parentId)!.folders++;
      }
    });
    allFiles.forEach(file => {
      if (file.folderId && counts.has(file.folderId)) {
        counts.get(file.folderId)!.files++;
      }
    });
    return counts;
  }

  public async render(): Promise<void> {
    const container = document.getElementById('vault-view');
    if (!container) return;

    const myToken = ++this.renderToken;
    closeVaultContextMenu();

    const [allFolders, allFiles] = await Promise.all([listAllFolders(), listAllFiles()]);
    if (myToken !== this.renderToken) return;

    this.folderMap.clear();
    allFolders.forEach(f => this.folderMap.set(f.id, f));

    this.fileMap.clear();
    allFiles.forEach(f => this.fileMap.set(f.id, f));

    // หากโฟลเดอร์ปัจจุบันถูกลบไปแล้ว ให้ดีดกลับหน้าหลัก
    if (this.currentFolderId && !this.folderMap.has(this.currentFolderId)) {
      this.currentFolderId = null;
    }

    const breadcrumbChain = await getFolderFullPath(this.currentFolderId);
    if (myToken !== this.renderToken) return;

    const childCounts = this.getDirectChildCounts(allFolders, allFiles);

    const trimmedQuery = this.searchQuery.trim().toLowerCase();
    const isGlobalSearchMode = trimmedQuery.length > 0 || this.sourceFilter !== 'all';

    // กรองรายการโฟลเดอร์
    let visibleFolders: VaultFolder[] = [];
    if (trimmedQuery.length > 0) {
      // โหมดค้นหา: ค้นหาโฟลเดอร์ข้ามทุกชั้น
      visibleFolders = allFolders.filter(f => f.name.toLowerCase().includes(trimmedQuery));
    } else if (this.sourceFilter === 'all') {
      // โหมดปกติ: แสดงโฟลเดอร์ลูกในโฟลเดอร์ปัจจุบัน
      visibleFolders = allFolders.filter(f => (f.parentId ?? null) === this.currentFolderId);
    } else {
      // โหมดกรองตามเมนูต้นทาง: โฟกัสแสดงไฟล์จากทุกโฟลเดอร์ที่ตรงกับเมนู
      visibleFolders = [];
    }
    visibleFolders = sortVaultFolders(visibleFolders, this.sortBy);

    // กรองรายการไฟล์
    let visibleFiles: VaultFile[] = allFiles;
    if (!isGlobalSearchMode) {
      visibleFiles = visibleFiles.filter(f => (f.folderId ?? null) === this.currentFolderId);
    }
    if (this.sourceFilter !== 'all') {
      visibleFiles = visibleFiles.filter(f => f.sourceMenuId === this.sourceFilter);
    }
    if (trimmedQuery.length > 0) {
      visibleFiles = visibleFiles.filter(f => {
        const meta = f.summaryMeta || {};
        const haystack = [
          f.title,
          f.sourceMenuLabel,
          meta.subject || '',
          meta.grade || '',
          meta.courseCode || '',
          meta.topic || '',
          this.getFolderPathLabelFromMap(f.folderId),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(trimmedQuery);
      });
    }
    visibleFiles = sortVaultFiles(visibleFiles, this.sortBy);

    // Preserve search input focus & selection when re-rendering while typing
    const activeEl = document.activeElement as HTMLInputElement | null;
    const wasSearchFocused = activeEl?.id === 'vault-search-input';
    const selStart = wasSearchFocused ? activeEl.selectionStart : null;
    const selEnd = wasSearchFocused ? activeEl.selectionEnd : null;

    container.innerHTML = this.buildWorkspaceHtml({
      totalFiles: allFiles.length,
      totalFolders: allFolders.length,
      breadcrumbChain,
      visibleFolders,
      visibleFiles,
      childCounts,
      isGlobalSearchMode,
    });

    this.bindWorkspaceEvents(container);

    if (wasSearchFocused) {
      const nextSearch = container.querySelector<HTMLInputElement>('#vault-search-input');
      if (nextSearch) {
        nextSearch.focus();
        if (selStart !== null && selEnd !== null) {
          nextSearch.setSelectionRange(selStart, selEnd);
        }
      }
    }
  }

  private buildWorkspaceHtml(params: {
    totalFiles: number;
    totalFolders: number;
    breadcrumbChain: VaultFolder[];
    visibleFolders: VaultFolder[];
    visibleFiles: VaultFile[];
    childCounts: Map<string, { folders: number; files: number }>;
    isGlobalSearchMode: boolean;
  }): string {
    const {
      totalFiles,
      totalFolders,
      breadcrumbChain,
      visibleFolders,
      visibleFiles,
      childCounts,
      isGlobalSearchMode,
    } = params;

    const filterPillsHtml = FILTER_OPTIONS.map(
      opt => `
      <button
        type="button"
        class="vault-filter-pill ${this.sourceFilter === opt.id ? 'active' : ''}"
        data-vault-filter="${opt.id}"
      >${escapeHtml(opt.label)}</button>
    `
    ).join('');

    // Breadcrumb Items (Drop Zones!)
    const breadcrumbHtml = [
      `
        <button
          type="button"
          class="vault-breadcrumb-item ${this.currentFolderId === null ? 'is-current' : ''}"
          data-vault-crumb=""
          data-vault-drop-folder=""
          title="คลิกเพื่อกลับหน้าหลัก หรือลากไฟล์/โฟลเดอร์มาวางที่นี่"
        >
          <svg class="w-4 h-4 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75" />
          </svg>
          <span>หน้าหลัก</span>
        </button>
      `,
      ...breadcrumbChain.map((folder, idx) => {
        const isLast = idx === breadcrumbChain.length - 1;
        return `
          <svg class="w-4 h-4 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
          <button
            type="button"
            class="vault-breadcrumb-item ${isLast ? 'is-current' : ''}"
            data-vault-crumb="${escapeHtml(folder.id)}"
            data-vault-drop-folder="${escapeHtml(folder.id)}"
            title="คลิกเพื่อเปิด หรือลากไฟล์/โฟลเดอร์มาวางใน ${escapeHtml(folder.name)}"
          >
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${sanitizeHexColor(folder.color)};"></span>
            <span class="truncate max-w-[180px]">${escapeHtml(folder.name)}</span>
          </button>
        `;
      }),
    ].join('');

    // Folder Cards
    const folderCardsHtml = visibleFolders
      .map(folder => {
        const safeColor = sanitizeHexColor(folder.color);
        const stats = childCounts.get(folder.id) || { folders: 0, files: 0 };
        const parentPath = isGlobalSearchMode
          ? `<div class="text-[11px] text-slate-500 mt-1 truncate">ตำแหน่ง: ${escapeHtml(this.getFolderPathLabelFromMap(folder.parentId))}</div>`
          : '';
        return `
          <div
            class="vault-folder-card"
            draggable="true"
            data-vault-folder-card="${escapeHtml(folder.id)}"
            data-vault-drop-folder="${escapeHtml(folder.id)}"
            style="background: linear-gradient(180deg, ${hexToRgba(safeColor, 0.08)} 0%, #FFFFFF 48%); border-top: 3px solid ${safeColor};"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <div class="shrink-0">${svgFolderSolid(safeColor, 'w-10 h-10')}</div>
                <div class="min-w-0">
                  <div class="font-bold text-slate-900 text-sm sm:text-base truncate" title="${escapeHtml(folder.name)}">
                    ${escapeHtml(folder.name)}
                  </div>
                  <div class="text-xs text-slate-500 mt-0.5">
                    ${stats.folders} โฟลเดอร์, ${stats.files} ไฟล์
                  </div>
                  ${parentPath}
                </div>
              </div>
              <button
                type="button"
                class="vault-card-kebab"
                data-vault-folder-kebab="${escapeHtml(folder.id)}"
                title="ตัวเลือกโฟลเดอร์"
                aria-label="ตัวเลือกโฟลเดอร์"
              >${svgKebab()}</button>
            </div>
          </div>
        `;
      })
      .join('');

    // File Cards
    const fileCardsHtml = visibleFiles
      .map(file => {
        const sourceMeta = VAULT_SOURCE_META[file.sourceMenuId] || VAULT_SOURCE_META.lesson_plan;
        const meta = file.summaryMeta || {};
        const metaParts = [meta.courseCode, meta.subject, meta.grade].filter(Boolean);
        const pathChip = isGlobalSearchMode
          ? `
            <div class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md max-w-full truncate">
              <svg class="w-3 h-3 text-slate-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
              </svg>
              <span class="truncate">${escapeHtml(this.getFolderPathLabelFromMap(file.folderId))}</span>
            </div>
          `
          : '';

        return `
          <div
            class="vault-file-card"
            draggable="true"
            data-vault-file-card="${escapeHtml(file.id)}"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-start gap-3 min-w-0 flex-1">
                <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                     style="background-color: ${sourceMeta.badgeBg}; border: 1px solid ${sourceMeta.badgeBorder};">
                  ${svgDocIcon(sourceMeta.accent, 'w-5 h-5')}
                </div>
                <div class="min-w-0 flex-1">
                  <div class="font-bold text-slate-900 text-sm sm:text-base leading-snug line-clamp-2 break-words" title="${escapeHtml(file.title)}">
                    ${escapeHtml(file.title)}
                  </div>
                  ${
                    metaParts.length > 0
                      ? `<div class="text-xs text-slate-500 mt-1 truncate">${escapeHtml(metaParts.join(' • '))}</div>`
                      : ''
                  }
                </div>
              </div>
              <button
                type="button"
                class="vault-card-kebab"
                data-vault-file-kebab="${escapeHtml(file.id)}"
                title="ตัวเลือกไฟล์"
                aria-label="ตัวเลือกไฟล์"
              >${svgKebab()}</button>
            </div>

            <div class="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-100">
              <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                    style="background-color: ${sourceMeta.badgeBg}; color: ${sourceMeta.badgeText}; border: 1px solid ${sourceMeta.badgeBorder};">
                ${escapeHtml(sourceMeta.shortLabel)}
              </span>
              <span class="text-[11px] text-slate-400">
                ${escapeHtml(formatThaiDateTime(file.updatedAt))}
              </span>
            </div>
            ${pathChip}
          </div>
        `;
      })
      .join('');

    const isEmpty = visibleFolders.length === 0 && visibleFiles.length === 0;
    const isInSubfolder = this.currentFolderId !== null;
    const parentFolder =
      breadcrumbChain.length >= 2 ? breadcrumbChain[breadcrumbChain.length - 2] : null;
    const backBtnLabel = isInSubfolder ? 'ย้อนกลับ' : 'กลับหน้าหลัก';
    const backBtnTitle = isInSubfolder
      ? parentFolder
        ? `กลับไปยังโฟลเดอร์ "${parentFolder.name}"`
        : 'กลับไปยังหน้าหลักคลังเอกสาร (Root)'
      : 'กลับสู่หน้าหลัก EduPlan AI';

    return `
      <div class="vault-shell space-y-5">
        <!-- Toolbar Card -->
        <div class="vault-panel p-5 sm:p-6 space-y-4">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="flex items-center gap-3 flex-wrap">
              <button type="button" id="vault-btn-back-home" class="vault-btn vault-btn-secondary" title="${escapeHtml(backBtnTitle)}">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
                </svg>
                <span>${escapeHtml(backBtnLabel)}</span>
              </button>
              <div>
                <div class="flex items-center gap-2.5 flex-wrap">
                  <h1 class="text-xl sm:text-2xl font-extrabold text-slate-900">การจัดเก็บข้อมูล</h1>
                  <span class="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    ${totalFiles} ไฟล์ • ${totalFolders} โฟลเดอร์
                  </span>
                </div>
                <p class="text-xs sm:text-sm text-slate-500 mt-0.5">
                  คลังเอกสารออฟไลน์ในเครื่อง รองรับโฟลเดอร์ซ้อนไม่จำกัดชั้น ลากวางจัดระเบียบ และคลิกขวาจัดการไฟล์ได้ทันที
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2 flex-wrap">
              ${
                isInSubfolder
                  ? `
                <button type="button" id="vault-btn-export-folder-zip" class="vault-btn vault-btn-secondary" style="border-color: #A7F3D0; color: #047857; background: #ECFDF5;">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5m8.25 3v6.75m0 0-3-3m3 3 3-3M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" />
                  </svg>
                  <span>ดาวน์โหลดโฟลเดอร์นี้ (.zip)</span>
                </button>
              `
                  : ''
              }
              <button type="button" id="vault-btn-new-folder" class="vault-btn vault-btn-primary">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 10.5v6m3-3H9m4.06-7.19-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
                </svg>
                <span>สร้างโฟลเดอร์</span>
              </button>
              <button type="button" id="vault-btn-export-json" class="vault-btn vault-btn-secondary">
                <svg class="w-4 h-4 text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                <span>สำรองข้อมูล (Export .json)</span>
              </button>
              <button type="button" id="vault-btn-import-json" class="vault-btn vault-btn-secondary">
                <svg class="w-4 h-4 text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                </svg>
                <span>นำเข้าข้อมูล (Import .json)</span>
              </button>
            </div>
          </div>

          <!-- Search + Sort Dropdown + Source Filter Pills -->
          <div class="flex flex-col gap-3 pt-2 border-t border-slate-100">
            <div class="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div class="relative flex-1 min-w-[220px]">
                <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input
                  id="vault-search-input"
                  type="search"
                  class="vault-input"
                  style="padding-left: 2.25rem;"
                  placeholder="ค้นหาชื่อไฟล์, โฟลเดอร์, รายวิชา หรือระดับชั้น ข้ามทุกโฟลเดอร์..."
                  value="${escapeHtml(this.searchQuery)}"
                />
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <label for="vault-sort-select" class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 whitespace-nowrap">
                  <svg class="w-4 h-4 text-slate-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M3 7.5 7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5" />
                  </svg>
                  <span>เรียงลำดับ:</span>
                </label>
                <select id="vault-sort-select" class="vault-input" style="width: auto; min-width: 195px; padding-top: 0.45rem; padding-bottom: 0.45rem; font-size: 0.8125rem; font-weight: 600;">
                  ${SORT_OPTIONS.map(
                    opt =>
                      `<option value="${opt.id}" ${this.sortBy === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                  ).join('')}
                </select>
              </div>
            </div>

            <div class="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
              ${filterPillsHtml}
            </div>
          </div>

          <!-- Breadcrumb Navigation & Drop Zone -->
          <div class="vault-breadcrumb-bar" aria-label="เส้นทางโฟลเดอร์">
            ${breadcrumbHtml}
            ${
              isGlobalSearchMode
                ? `<span class="ml-auto text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">กำลังค้นหา/กรองข้ามทุกโฟลเดอร์</span>`
                : `<span class="ml-auto text-[11px] text-slate-400 hidden sm:inline">ลากไฟล์หรือโฟลเดอร์มาวางบนโฟลเดอร์หรือเส้นทางด้านซ้ายเพื่อย้าย</span>`
            }
          </div>
        </div>

        <!-- Content Area -->
        ${
          isEmpty
            ? `
          <div class="vault-panel p-10 sm:p-14 text-center">
            <div class="w-16 h-16 mx-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mb-4">
              <svg class="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
              </svg>
            </div>
            <h3 class="text-lg font-extrabold text-slate-800">
              ${
                isGlobalSearchMode
                  ? 'ไม่พบไฟล์หรือโฟลเดอร์ที่ตรงกับเงื่อนไข'
                  : this.currentFolderId
                    ? 'โฟลเดอร์นี้ยังไม่มีไฟล์หรือโฟลเดอร์ย่อย'
                    : 'คลังเอกสารของคุณยังว่างอยู่'
              }
            </h3>
            <p class="text-sm text-slate-500 max-w-md mx-auto mt-1.5 leading-relaxed">
              ${
                isGlobalSearchMode
                  ? 'ลองเปลี่ยนคำค้นหาหรือเลือกตัวกรองเป็น "ทั้งหมด" เพื่อดูเอกสารทั้งหมดในคลัง'
                  : 'เมื่อสร้างแผนการสอน เกณฑ์รูบริก หรือโครงการระยะยาวเสร็จแล้ว กดปุ่ม "จัดเก็บไฟล์" เพื่อเก็บไว้จัดการและแก้ไขต่อที่นี่ได้เลย'
              }
            </p>
            <div class="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
              ${
                isGlobalSearchMode
                  ? `<button type="button" id="vault-btn-clear-search" class="vault-btn vault-btn-primary">ล้างการค้นหาและตัวกรอง</button>`
                  : `<button type="button" id="vault-btn-empty-new-folder" class="vault-btn vault-btn-primary">สร้างโฟลเดอร์แรก</button>`
              }
            </div>
          </div>
        `
            : `
          ${
            visibleFolders.length > 0
              ? `
            <section class="space-y-2.5">
              <div class="flex items-center justify-between px-1">
                <h2 class="text-sm font-extrabold text-slate-700">โฟลเดอร์ (${visibleFolders.length})</h2>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                ${folderCardsHtml}
              </div>
            </section>
          `
              : ''
          }

          ${
            visibleFiles.length > 0
              ? `
            <section class="space-y-2.5">
              <div class="flex items-center justify-between px-1">
                <h2 class="text-sm font-extrabold text-slate-700">ไฟล์เอกสาร (${visibleFiles.length})</h2>
                <span class="text-xs text-slate-400">คลิกเพื่อเปิดดู • คลิกขวาหรือกด ⋮ เพื่อจัดการไฟล์</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                ${fileCardsHtml}
              </div>
            </section>
          `
              : ''
          }
        `
        }
      </div>
    `;
  }

  private bindWorkspaceEvents(container: HTMLElement): void {
    // Top buttons: ถอยขึ้นโฟลเดอร์ต้นทางทีละชั้นจนถึง Root แล้วค่อยออกหน้าหลัก
    container.querySelector('#vault-btn-back-home')?.addEventListener('click', () => {
      this.goBack();
    });

    const openNewFolder = () => {
      openFolderModal({
        mode: 'create',
        parentId: this.currentFolderId,
        onSaved: () => void this.render(),
      });
    };
    container.querySelector('#vault-btn-new-folder')?.addEventListener('click', openNewFolder);
    container.querySelector('#vault-btn-empty-new-folder')?.addEventListener('click', openNewFolder);

    container.querySelector('#vault-btn-export-folder-zip')?.addEventListener('click', () => {
      if (this.currentFolderId) {
        void exportVaultFolderAsZip(this.currentFolderId);
      }
    });

    const sortSelect = container.querySelector<HTMLSelectElement>('#vault-sort-select');
    sortSelect?.addEventListener('change', () => {
      const nextSort = sortSelect.value as VaultSortOption;
      if (SORT_OPTIONS.some(o => o.id === nextSort)) {
        this.sortBy = nextSort;
        saveSortOption(nextSort);
        void this.render();
      }
    });

    container.querySelector('#vault-btn-export-json')?.addEventListener('click', () => {
      void exportVaultBackupJson();
    });
    container.querySelector('#vault-btn-import-json')?.addEventListener('click', () => {
      openImportBackupFlow(() => {
        this.currentFolderId = null;
        void this.render();
      });
    });

    container.querySelector('#vault-btn-clear-search')?.addEventListener('click', () => {
      this.searchQuery = '';
      this.sourceFilter = 'all';
      void this.render();
    });

    // Search Input (Real-time cross-folder)
    const searchInput = container.querySelector<HTMLInputElement>('#vault-search-input');
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      void this.render();
    });

    // Filter Pills
    container.querySelectorAll<HTMLElement>('[data-vault-filter]').forEach(pill => {
      pill.addEventListener('click', () => {
        const val = (pill.dataset.vaultFilter || 'all') as SourceFilterValue;
        this.sourceFilter = val;
        void this.render();
      });
    });

    // Breadcrumb Click Navigation
    container.querySelectorAll<HTMLElement>('[data-vault-crumb]').forEach(crumb => {
      crumb.addEventListener('click', () => {
        const targetId = crumb.dataset.vaultCrumb || null;
        this.navigateToFolder(targetId);
      });
    });

    // Folder Cards: Click, Right-Click, Kebab, Drag Source
    container.querySelectorAll<HTMLElement>('[data-vault-folder-card]').forEach(card => {
      const folderId = card.dataset.vaultFolderCard!;
      const folder = this.folderMap.get(folderId);
      if (!folder) return;

      card.addEventListener('click', e => {
        if ((e.target as HTMLElement).closest('[data-vault-folder-kebab]')) return;
        this.navigateToFolder(folder.id);
      });

      card.addEventListener('contextmenu', e => {
        e.preventDefault();
        showFolderContextMenu(folder, e, {
          onOpen: id => {
            this.navigateToFolder(id);
          },
          onMutated: () => void this.render(),
        });
      });

      card.addEventListener('dragstart', e => {
        this.activeDrag = { kind: 'folder', id: folder.id };
        card.classList.add('vault-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-eduplan-vault', JSON.stringify(this.activeDrag));
          e.dataTransfer.setData('text/plain', folder.name);
        }
      });

      card.addEventListener('dragend', () => {
        this.activeDrag = null;
        card.classList.remove('vault-dragging');
        container.querySelectorAll('.vault-drop-target-active').forEach(el => {
          el.classList.remove('vault-drop-target-active');
        });
      });
    });

    container.querySelectorAll<HTMLElement>('[data-vault-folder-kebab]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const folderId = btn.dataset.vaultFolderKebab!;
        const folder = this.folderMap.get(folderId);
        if (!folder) return;
        showFolderContextMenu(folder, btn, {
          onOpen: id => {
            this.navigateToFolder(id);
          },
          onMutated: () => void this.render(),
        });
      });
    });

    // File Cards: Click (Open Viewer), Right-Click, Kebab, Drag Source
    container.querySelectorAll<HTMLElement>('[data-vault-file-card]').forEach(card => {
      const fileId = card.dataset.vaultFileCard!;
      const file = this.fileMap.get(fileId);
      if (!file) return;

      card.addEventListener('click', e => {
        if ((e.target as HTMLElement).closest('[data-vault-file-kebab]')) return;
        void openVaultViewer(file.id, () => void this.render());
      });

      card.addEventListener('contextmenu', e => {
        e.preventDefault();
        showFileContextMenu(file, e, () => void this.render());
      });

      card.addEventListener('dragstart', e => {
        this.activeDrag = { kind: 'file', id: file.id };
        card.classList.add('vault-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-eduplan-vault', JSON.stringify(this.activeDrag));
          e.dataTransfer.setData('text/plain', file.title);
        }
      });

      card.addEventListener('dragend', () => {
        this.activeDrag = null;
        card.classList.remove('vault-dragging');
        container.querySelectorAll('.vault-drop-target-active').forEach(el => {
          el.classList.remove('vault-drop-target-active');
        });
      });
    });

    container.querySelectorAll<HTMLElement>('[data-vault-file-kebab]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const fileId = btn.dataset.vaultFileKebab!;
        const file = this.fileMap.get(fileId);
        if (!file) return;
        showFileContextMenu(file, btn, () => void this.render());
      });
    });

    // Drop Zones: ทั้ง Folder Cards และ Breadcrumb Items
    container.querySelectorAll<HTMLElement>('[data-vault-drop-folder]').forEach(zone => {
      const rawTarget = zone.dataset.vaultDropFolder ?? '';
      const targetFolderId: string | null = rawTarget === '' ? null : rawTarget;

      zone.addEventListener('dragover', e => {
        const drag = this.activeDrag;
        if (!drag) return;
        if (drag.kind === 'folder' && drag.id === targetFolderId) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        zone.classList.add('vault-drop-target-active');
      });

      zone.addEventListener('dragleave', e => {
        const related = e.relatedTarget as Node | null;
        if (related && zone.contains(related)) return;
        zone.classList.remove('vault-drop-target-active');
      });

      zone.addEventListener('drop', async e => {
        e.preventDefault();
        zone.classList.remove('vault-drop-target-active');

        let payload: DragPayload | null = this.activeDrag;
        if (!payload && e.dataTransfer) {
          try {
            const raw = e.dataTransfer.getData('application/x-eduplan-vault');
            if (raw) payload = JSON.parse(raw) as DragPayload;
          } catch {
            // ignore
          }
        }
        this.activeDrag = null;
        if (!payload) return;

        const targetName = targetFolderId
          ? this.folderMap.get(targetFolderId)?.name || 'โฟลเดอร์ปลายทาง'
          : 'หน้าหลัก';

        if (payload.kind === 'file') {
          const file = this.fileMap.get(payload.id);
          if (!file || file.folderId === targetFolderId) return;
          const ok = await moveFileToFolder(file.id, targetFolderId);
          if (ok) {
            showVaultToast(`ย้ายไฟล์ "${file.title}" ไปยัง "${targetName}" เรียบร้อยแล้ว`, 'success');
            await this.render();
          }
          return;
        }

        // Folder -> Folder / Breadcrumb (พร้อม Infinite Cycle Guard ใน moveFolderToFolder)
        const draggedFolder = this.folderMap.get(payload.id);
        if (!draggedFolder) return;
        if (draggedFolder.parentId === targetFolderId) return;

        const res = await moveFolderToFolder(draggedFolder.id, targetFolderId);
        if (!res.ok) {
          showVaultToast(res.reason || 'ไม่สามารถย้ายโฟลเดอร์ไปยังตำแหน่งนี้ได้', 'error');
          return;
        }
        showVaultToast(`ย้ายโฟลเดอร์ "${draggedFolder.name}" ไปยัง "${targetName}" เรียบร้อยแล้ว`, 'success');
        await this.render();
      });
    });
  }
}

export const vaultController = new VaultWorkspaceController();

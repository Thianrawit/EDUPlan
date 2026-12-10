// ============================================================
// EDUPLAN Classroom — แท็บสรุปผลการเรียน (ปพ.5), เสี่ยง มส & ปุ่มลูกตา
// ============================================================
import { getAssignments, getSessions, getStudents, saveClassroom } from '../db';
import { exportClassroomXlsx } from '../excelService';
import { getAuthState } from '../googleAuth';
import { pushGradingSummaryToGoogleSheet, scheduleAppDataSync } from '../googleSheets';
import {
  GRADE_TEMPLATE_PRESETS,
  buildThresholdsFromTemplate,
  computeRoomGrading,
  getRoomEyeShowScores,
  resolveRoomGradingConfig,
  setRoomEyeShowScores,
  validateThresholds,
  type ComputedStudentGradeRow,
  type RoomGradingSummary,
} from '../gradingEngine';
import {
  SUBMISSION_LABEL,
  errorMessage,
  escapeHtml,
  getEffectiveRole,
  icon,
  roleBadgeHtml,
  sortAssignments,
  sortSessions,
  uid,
  type AppContext,
  type Assignment,
  type Classroom,
  type ClassroomRole,
  type ExtraScoreItem,
  type GradeTemplateId,
  type GradeThresholdRow,
  type RoomGradingConfig,
  type ScoreCalcMode,
} from '../types';
import { confirmDialog, openModal, toast, withBusy } from './ColumnMapperModal';

type GradingFilter = 'all' | 'risk_ms' | 'ms' | 'r';

const roomFilterState: Record<string, GradingFilter> = {};

export async function renderGrading(
  root: HTMLElement,
  room: Classroom,
  _ctx: AppContext,
  currentRole: ClassroomRole = getEffectiveRole(room),
): Promise<void> {
  // RBAC Option A: owner & creator แก้ไขเกณฑ์/คะแนนพิเศษ/ส่งขึ้น Google Sheet ได้
  // assistant & viewer ดูได้แบบ Read-only แต่กดปุ่มลูกตาและ Export Excel (.xlsx) ได้
  const canEdit = currentRole === 'owner' || currentRole === 'creator';
  const google = room.syncMode === 'google' && !!room.sheet;

  const [students, rawSessions, rawAssignments] = await Promise.all([
    getStudents(room.id),
    getSessions(room.id),
    getAssignments(room.id),
  ]);
  const sessions = sortSessions(rawSessions);
  const assignments = sortAssignments(rawAssignments);

  let config: RoomGradingConfig = resolveRoomGradingConfig(room, assignments);
  let showScores = getRoomEyeShowScores(room.id);
  let activeFilter: GradingFilter = roomFilterState[room.id] ?? 'all';
  let saveTimer: number | null = null;

  async function persistConfig(nextConfig: RoomGradingConfig, silent = false): Promise<void> {
    config = nextConfig;
    const updatedRoom: Classroom = {
      ...room,
      gradingConfig: JSON.parse(JSON.stringify(nextConfig)) as RoomGradingConfig,
    };
    await saveClassroom(updatedRoom);
    Object.assign(room, updatedRoom);
    if (google) scheduleAppDataSync();
    if (!silent) toast('บันทึกการตั้งค่าสรุปผลการเรียนแล้ว', 'success');
  }

  function schedulePersistExtraScores(): void {
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      void persistConfig(config, true);
    }, 350);
  }

  function compute(): RoomGradingSummary {
    return computeRoomGrading(room, students, sessions, assignments, config);
  }

  function filterRows(rows: ComputedStudentGradeRow[]): ComputedStudentGradeRow[] {
    switch (activeFilter) {
      case 'risk_ms':
        return rows.filter((r) => r.attendanceStatus === 'risk_ms');
      case 'ms':
        return rows.filter((r) => r.attendanceStatus === 'ms');
      case 'r':
        return rows.filter((r) => r.gradeKind === 'r');
      default:
        return rows;
    }
  }

  function renderMain(): void {
    const summary = compute();
    const visibleRows = filterRows(summary.rows);
    const isRaw = config.calcMode === 'raw';
    const rawNot100 = isRaw && summary.totalMaxScore !== 100;

    const filterBtns: Array<{ id: GradingFilter; label: string; count: number }> = [
      { id: 'all', label: 'ทั้งหมด', count: summary.stats.totalStudents },
      { id: 'risk_ms', label: 'เสี่ยง มส', count: summary.stats.riskMsCount },
      { id: 'ms', label: `ติด ${config.specialMsLabel}`, count: summary.stats.msCount },
      { id: 'r', label: `ติด ${config.specialRLabel}`, count: summary.stats.rCount },
    ];

    root.innerHTML = `
      <div class="cr-section-head">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="cr-h2">สรุปผลการเรียน (ปพ.5)</h2>
            ${!canEdit ? roleBadgeHtml(currentRole, 'ดูได้อย่างเดียว (Read-only)') : ''}
          </div>
          <p class="cr-muted">
            คำนวณเวลาเรียน แจ้งเตือนเสี่ยง มส และตัดเกรดอัตโนมัติ (เกณฑ์ ${config.attendanceRule.minAttendancePercent}% · ${
              config.attendanceRule.totalCoursePeriods
                ? `ฐาน ${config.attendanceRule.totalCoursePeriods} คาบ/เทอม`
                : `ฐาน ${summary.actualRecordedSessions} คาบที่เช็คจริง`
            } · ขาดได้สูงสุด ${summary.maxAllowedAbsences} คาบ)
          </p>
        </div>
      </div>

      <!-- 4 Summary Dashboard Cards (Zero Emoji — Vector SVG only) -->
      <div class="cr-grade-cards">
        <div class="cr-grade-card">
          <div class="cr-grade-card__icon is-blue">${icon('users', 20)}</div>
          <div class="cr-grade-card__body">
            <span class="cr-grade-card__label">นักเรียนทั้งหมด</span>
            <strong class="cr-grade-card__value">${summary.stats.totalStudents} <span>คน</span></strong>
            <span class="cr-grade-card__sub">${
              showScores
                ? `คะแนนเฉลี่ย ${summary.stats.averageScore}${isRaw ? ` / ${summary.totalMaxScore}` : '%'}`
                : 'กำลังซ่อนคะแนนเฉลี่ย'
            }</span>
          </div>
        </div>
        <div class="cr-grade-card">
          <div class="cr-grade-card__icon is-green">${icon('award', 20)}</div>
          <div class="cr-grade-card__body">
            <span class="cr-grade-card__label">ผ่านเกณฑ์</span>
            <strong class="cr-grade-card__value">${showScores ? `${summary.stats.passedCount} <span>คน</span>` : 'ซ่อน'}</strong>
            <span class="cr-grade-card__sub">${showScores && summary.stats.totalStudents > 0 ? `${Math.round((summary.stats.passedCount / summary.stats.totalStudents) * 100)}% ของทั้งหมด` : 'โหมดซ่อนคะแนน'}</span>
          </div>
        </div>
        <div class="cr-grade-card">
          <div class="cr-grade-card__icon is-amber">${icon('shield-alert', 20)}</div>
          <div class="cr-grade-card__body">
            <span class="cr-grade-card__label">เสี่ยง มส</span>
            <strong class="cr-grade-card__value">${summary.stats.riskMsCount} <span>คน</span></strong>
            <span class="cr-grade-card__sub">ขาดได้อีกไม่เกิน 2 คาบ</span>
          </div>
        </div>
        <div class="cr-grade-card">
          <div class="cr-grade-card__icon is-red">${icon('warning', 20)}</div>
          <div class="cr-grade-card__body">
            <span class="cr-grade-card__label">ติด ${escapeHtml(config.specialMsLabel)} / ติด ${escapeHtml(config.specialRLabel)}</span>
            <strong class="cr-grade-card__value">${summary.stats.msCount} <span>/</span> ${summary.stats.rCount}</strong>
            <span class="cr-grade-card__sub">${escapeHtml(config.specialMsLabel)} ${summary.stats.msCount} คน · ${escapeHtml(config.specialRLabel)} ${summary.stats.rCount} คน</span>
          </div>
        </div>
      </div>

      ${
        isRaw
          ? `<div class="cr-raw-score-bar ${rawNot100 ? 'is-warn' : 'is-ok'}">
              <div class="flex items-center gap-2">
                ${icon(rawNot100 ? 'warning' : 'check', 16)}
                <span>คะแนนเต็มรวมปัจจุบัน: <strong>${summary.totalMaxScore} / 100 คะแนน</strong> ${
                  rawNot100
                    ? '(โหมดรวมคะแนนดิบ — แนะนำเพิ่มช่องคะแนนพิเศษ เช่น สอบกลางภาค/ปลายภาค/จิตพิสัย หรือเปลี่ยนเป็นโหมดร้อยละ)'
                    : '(ครบ 100 คะแนนตามเกณฑ์มาตรฐาน)'
                }</span>
              </div>
              ${
                canEdit && rawNot100
                  ? `<button type="button" class="cr-btn cr-btn--outline cr-btn--sm" data-add-extra>
                      ${icon('plus', 14)}
                      <span>เพิ่มช่องคะแนนพิเศษ</span>
                    </button>`
                  : ''
              }
            </div>`
          : ''
      }

      ${
        !showScores
          ? `<div class="cr-eye-banner" role="status">
              ${icon('eye-off', 16)}
              <span>กำลังซ่อนคะแนน — กดไอคอนลูกตาเพื่อแสดงและแก้ไขคะแนน (ซ่อนตัวเลขคะแนนและเกรดเฉพาะหน้าจอนี้ ไม่กระทบข้อมูลใน Google Sheet)</span>
            </div>`
          : ''
      }

      <!-- Toolbar -->
      <div class="cr-grade-toolbar">
        <div class="cr-grade-filters" role="group" aria-label="กรองรายการนักเรียน">
          ${filterBtns
            .map(
              (f) => `<button type="button" class="cr-filter-pill ${activeFilter === f.id ? 'is-active' : ''}" data-filter="${f.id}">
                <span>${escapeHtml(f.label)}</span>
                <span class="cr-filter-pill__cnt">${f.count}</span>
              </button>`,
            )
            .join('')}
        </div>

        <div class="cr-grade-actions">
          <button type="button" class="cr-btn cr-btn--sm ${showScores ? 'cr-btn--outline' : 'cr-btn--eye-hidden'}" data-eye-toggle aria-pressed="${!showScores}" title="${showScores ? 'ซ่อนคะแนนและเกรดบนหน้าจอ' : 'แสดงคะแนนและเกรด'}">
            ${icon(showScores ? 'eye' : 'eye-off', 15)}
            <span>${showScores ? 'แสดงคะแนน' : 'กำลังซ่อนคะแนน'}</span>
          </button>
          ${
            canEdit
              ? `<button type="button" class="cr-btn cr-btn--outline cr-btn--sm" data-open-settings>
                  ${icon('sliders', 15)}
                  <span>ตั้งค่าเกณฑ์และคะแนนเต็ม</span>
                </button>
                <button type="button" class="cr-btn cr-btn--outline cr-btn--sm" data-add-extra>
                  ${icon('plus', 15)}
                  <span>เพิ่มช่องคะแนนพิเศษ</span>
                </button>`
              : ''
          }
          <button type="button" class="cr-btn cr-btn--excel cr-btn--sm" data-export-grade-xlsx>
            ${icon('spreadsheet', 15)}
            <span>ส่งออก Excel (.xlsx)</span>
          </button>
          ${
            canEdit && google
              ? `<button type="button" class="cr-btn cr-btn--primary cr-btn--sm" data-push-grade-sheet>
                  ${icon('cloud-up', 15)}
                  <span>ส่งตารางสรุปขึ้น Google Sheet</span>
                </button>`
              : ''
          }
        </div>
      </div>

      <!-- Main Table / Mobile Cards -->
      ${
        students.length === 0
          ? `<div class="cr-empty">
              <div class="cr-empty__icon" aria-hidden="true">${icon('users', 28)}</div>
              <h2 class="cr-h2">ยังไม่มีรายชื่อนักเรียน</h2>
              <p class="cr-muted">เพิ่มรายชื่อนักเรียนก่อนเพื่อเริ่มคำนวณเวลาเรียนและตัดเกรดอัตโนมัติ</p>
            </div>`
          : visibleRows.length === 0
            ? `<div class="cr-empty">
                <div class="cr-empty__icon" aria-hidden="true">${icon('award', 28)}</div>
                <h2 class="cr-h2">ไม่พบนักเรียนในเงื่อนไขที่เลือก</h2>
                <button type="button" class="cr-btn cr-btn--outline mt-3" data-filter="all">แสดงนักเรียนทั้งหมด</button>
              </div>`
            : `<div class="cr-table-wrap cr-table-wrap--cards cr-table-wrap--grading">
                <table class="cr-table cr-table--grading">
                  <thead>
                    <tr>
                      <th class="w-14 text-center">เลขที่</th>
                      <th class="min-w-[180px]">ชื่อ-นามสกุล</th>
                      <th class="min-w-[155px] text-center">เวลาเรียน (%)</th>
                      ${summary.includedAssignments
                        .map(
                          (a) => `<th class="min-w-[115px] text-center" title="${escapeHtml(a.title)}">
                            <div class="cr-grade-th-title">${escapeHtml(a.title)}</div>
                            <div class="cr-grade-th-sub">เต็ม ${config.assignmentRules[a.id]?.maxScore ?? 0}${config.assignmentRules[a.id]?.requiredForPass ? ' · บังคับ' : ''}</div>
                          </th>`,
                        )
                        .join('')}
                      ${config.extraItems
                        .map(
                          (ex) => `<th class="min-w-[120px] text-center">
                            <div class="cr-grade-th-extra">
                              <span class="cr-grade-th-title" title="${escapeHtml(ex.title)}">${escapeHtml(ex.title)}</span>
                              ${
                                canEdit
                                  ? `<button type="button" class="cr-icon-btn cr-icon-btn--xs" data-edit-extra="${ex.id}" title="แก้ไขช่องคะแนนพิเศษ">${icon('edit', 12)}</button>
                                     <button type="button" class="cr-icon-btn cr-icon-btn--xs cr-icon-btn--danger" data-del-extra="${ex.id}" title="ลบช่องคะแนนพิเศษ">${icon('trash', 12)}</button>`
                                  : ''
                              }
                            </div>
                            <div class="cr-grade-th-sub">เต็ม ${ex.maxScore}${ex.requiredForPass ? ' · บังคับ' : ''}</div>
                          </th>`,
                        )
                        .join('')}
                      <th class="min-w-[100px] text-center">${isRaw ? `รวม (${summary.totalMaxScore})` : 'รวม (%)'}</th>
                      <th class="min-w-[92px] text-center">เกรด</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${visibleRows
                      .map((row) => renderStudentRowHtml(row, summary))
                      .join('')}
                  </tbody>
                </table>
              </div>`
      }
    `;

    bindMainEvents();
  }

  function renderStudentRowHtml(row: ComputedStudentGradeRow, summary: RoomGradingSummary): string {
    const attBadge =
      row.attendanceStatus === 'ms'
        ? `<span class="cr-badge cr-badge--red">${icon('warning', 12)}<span>${escapeHtml(config.specialMsLabel)} (${row.attendancePercent}%)</span></span>`
        : row.attendanceStatus === 'risk_ms'
          ? `<span class="cr-badge cr-badge--amber" title="ขาดไปแล้ว ${row.effectiveAbsences}/${row.maxAllowedAbsences} คาบ">${icon('shield-alert', 12)}<span>เสี่ยง มส · ขาดได้อีก ${Math.max(0, row.remainingAllowedAbsences)} คาบ</span></span>`
          : `<span class="cr-badge cr-badge--green">${row.attendancePercent}%</span>`;

    const asgCellsHtml = summary.includedAssignments
      .map((a) => {
        const cell = row.assignmentCells.find((x) => x.assignmentId === a.id);
        const submitted = cell?.submitted ?? false;
        const score = cell?.computedScore ?? 0;
        const inner = showScores
          ? submitted
            ? `<span class="cr-num font-semibold">${score}</span>`
            : `<span class="cr-faint">0</span>`
          : `<span class="cr-badge ${submitted ? 'cr-badge--green' : 'cr-badge--red'}">${icon(submitted ? 'check' : 'x', 12)}<span>${submitted ? SUBMISSION_LABEL.submitted : SUBMISSION_LABEL.missing}</span></span>`;
        return `<td class="text-center cr-grade-cell" data-label="${escapeHtml(a.title)}">${inner}</td>`;
      })
      .join('');

    const extraCellsHtml = config.extraItems
      .map((ex) => {
        const val = ex.scores[row.student.id];
        const hasVal = val !== null && val !== undefined && !Number.isNaN(Number(val));
        let inner: string;
        if (!showScores) {
          inner = `<span class="cr-badge ${hasVal ? 'cr-badge--green' : 'cr-badge--gray'}">${icon(hasVal ? 'check' : 'x', 12)}<span>${hasVal ? 'กรอกแล้ว' : 'ยังไม่กรอก'}</span></span>`;
        } else if (canEdit) {
          inner = `<input type="number" inputmode="decimal" min="0" max="${ex.maxScore}" step="0.5" class="cr-input cr-input--score cr-input--score-sm" data-extra-id="${ex.id}" data-extra-sid="${row.student.id}" value="${hasVal ? val : ''}" placeholder="-" aria-label="${escapeHtml(ex.title)} ของ ${escapeHtml(row.student.fullName)}" />`;
        } else {
          inner = hasVal ? `<span class="cr-num font-semibold">${val}</span>` : `<span class="cr-faint">-</span>`;
        }
        return `<td class="text-center cr-grade-cell" data-label="${escapeHtml(ex.title)}">${inner}</td>`;
      })
      .join('');

    const totalCellHtml = showScores
      ? `<strong class="cr-num">${row.effectiveScore}${config.calcMode === 'percentage' ? '%' : ''}</strong>`
      : `<span class="cr-badge cr-badge--gray">${icon('eye-off', 12)}<span>ซ่อน</span></span>`;

    const gradeBadgeCls =
      row.gradeKind === 'ms' || row.gradeKind === 'r'
        ? 'cr-badge--red'
        : row.passed
          ? 'cr-badge--green'
          : 'cr-badge--amber';

    const gradeTooltip =
      row.gradeKind === 'r' && row.missingRequiredItems.length > 0
        ? `ค้างส่งงานบังคับ: ${row.missingRequiredItems.join(', ')}`
        : row.remark || '';

    const gradeCellHtml = showScores
      ? `<span class="cr-badge ${gradeBadgeCls} cr-grade-pill" title="${escapeHtml(gradeTooltip)}">${escapeHtml(row.finalGrade)}</span>${
          row.gradeKind === 'r' && row.missingRequiredItems.length > 0
            ? `<div class="cr-grade-missing-hint" title="${escapeHtml(gradeTooltip)}">ค้าง ${row.missingRequiredItems.length} ชิ้น</div>`
            : ''
        }`
      : `<span class="cr-badge cr-badge--gray">${icon('eye-off', 12)}<span>ซ่อน</span></span>`;

    return `
      <tr data-grade-row="${row.student.id}">
        <td class="text-center cr-num cr-cell-no">${escapeHtml(row.student.number)}</td>
        <td class="cr-cell-name">
          <div class="font-semibold">${escapeHtml(row.student.fullName)}</div>
          ${row.student.studentCode ? `<div class="cr-faint text-xs cr-num">${escapeHtml(row.student.studentCode)}</div>` : ''}
        </td>
        <td class="text-center cr-grade-cell" data-label="เวลาเรียน">
          ${attBadge}
          <div class="cr-faint text-xs mt-0.5">ขาด ${row.absentCount} · สาย ${row.lateCount}</div>
        </td>
        ${asgCellsHtml}
        ${extraCellsHtml}
        <td class="text-center cr-grade-cell" data-label="คะแนนรวม">${totalCellHtml}</td>
        <td class="text-center cr-grade-cell" data-label="เกรดที่ได้">${gradeCellHtml}</td>
      </tr>
    `;
  }

  function bindMainEvents(): void {
    root.onclick = async (e) => {
      const t = e.target as HTMLElement;

      const filterBtn = t.closest<HTMLButtonElement>('[data-filter]');
      if (filterBtn) {
        activeFilter = (filterBtn.dataset.filter as GradingFilter) || 'all';
        roomFilterState[room.id] = activeFilter;
        renderMain();
        return;
      }

      if (t.closest('[data-eye-toggle]')) {
        showScores = !showScores;
        setRoomEyeShowScores(room.id, showScores);
        renderMain();
        return;
      }

      if (canEdit && t.closest('[data-open-settings]')) {
        openGradingSettingsModal();
        return;
      }

      if (canEdit && t.closest('[data-add-extra]')) {
        openExtraItemModal(null);
        return;
      }

      const editExBtn = canEdit ? t.closest<HTMLElement>('[data-edit-extra]') : null;
      if (editExBtn) {
        const item = config.extraItems.find((x) => x.id === editExBtn.dataset.editExtra);
        if (item) openExtraItemModal(item);
        return;
      }

      const delExBtn = canEdit ? t.closest<HTMLElement>('[data-del-extra]') : null;
      if (delExBtn) {
        const item = config.extraItems.find((x) => x.id === delExBtn.dataset.delExtra);
        if (!item) return;
        const ok = await confirmDialog(`ลบช่องคะแนนพิเศษ "${item.title}" พร้อมคะแนนที่กรอกไว้ทั้งหมด?`, {
          title: 'ลบช่องคะแนนพิเศษ',
          confirmText: 'ลบช่องคะแนน',
          danger: true,
        });
        if (!ok) return;
        const next: RoomGradingConfig = {
          ...config,
          extraItems: config.extraItems.filter((x) => x.id !== item.id),
        };
        await persistConfig(next);
        renderMain();
        return;
      }

      const expBtn = t.closest<HTMLButtonElement>('[data-export-grade-xlsx]');
      if (expBtn) {
        await withBusy(expBtn, 'กำลังสร้างไฟล์...', async () => {
          try {
            await exportClassroomXlsx(room, students, sessions, assignments);
            toast('ส่งออกไฟล์ Excel (.xlsx ครบ 4 แท็บ) เรียบร้อย', 'success');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        });
        return;
      }

      const pushBtn = canEdit ? t.closest<HTMLButtonElement>('[data-push-grade-sheet]') : null;
      if (pushBtn && google) {
        if (!getAuthState().signedIn) {
          toast('กรุณาเข้าสู่ระบบด้วย Google ก่อนส่งตารางสรุปขึ้น Google Sheet', 'warn');
          return;
        }
        const ok = await confirmDialog(
          `ต้องการส่งตารางสรุปผลการเรียนขึ้น Google Sheet "${room.sheet?.spreadsheetName ?? ''}" แท็บ "สรุปผลการเรียน" หรือไม่?\n\nระบบจะเขียนเฉพาะแท็บ "สรุปผลการเรียน" เท่านั้น (ไม่แตะต้องแท็บเช็คชื่อและการส่งงานเดิม)`,
          { title: 'ส่งตารางสรุปขึ้น Google Sheet', confirmText: 'ยืนยันส่งข้อมูล' },
        );
        if (!ok) return;
        await withBusy(pushBtn, 'กำลังส่งขึ้น Sheet...', async () => {
          try {
            const computed = compute();
            await pushGradingSummaryToGoogleSheet(room, computed);
            toast('ส่งตารางสรุปผลการเรียนขึ้นแท็บ "สรุปผลการเรียน" บน Google Sheet เรียบร้อยแล้ว', 'success');
          } catch (err) {
            toast(`ส่งขึ้น Google Sheet ไม่สำเร็จ: ${errorMessage(err)}`, 'error');
          }
        });
      }
    };

    root.oninput = (e) => {
      if (!canEdit || !showScores) return;
      const inp = (e.target as HTMLElement).closest<HTMLInputElement>('[data-extra-id]');
      if (!inp) return;
      const exId = inp.dataset.extraId!;
      const sid = inp.dataset.extraSid!;
      const item = config.extraItems.find((x) => x.id === exId);
      if (!item) return;

      const raw = inp.value.trim();
      const num = raw === '' ? null : Number(raw);
      const invalid = num !== null && (Number.isNaN(num) || num < 0 || num > item.maxScore);
      inp.classList.toggle('is-invalid', invalid);
      if (invalid) return;

      item.scores[sid] = num;
      schedulePersistExtraScores();

      // อัปเดตเฉพาะแถวของนักเรียนคนนั้นและตัวเลขสรุปโดยไม่เสีย Focus
      const updatedSummary = compute();
      const updatedRow = updatedSummary.rows.find((r) => r.student.id === sid);
      const tr = root.querySelector<HTMLElement>(`tr[data-grade-row="${sid}"]`);
      if (updatedRow && tr) {
        const cells = tr.querySelectorAll('td');
        const totalTd = cells[cells.length - 2];
        const gradeTd = cells[cells.length - 1];
        if (totalTd) {
          totalTd.innerHTML = `<strong class="cr-num">${updatedRow.effectiveScore}${config.calcMode === 'percentage' ? '%' : ''}</strong>`;
        }
        if (gradeTd) {
          const cls =
            updatedRow.gradeKind === 'ms' || updatedRow.gradeKind === 'r'
              ? 'cr-badge--red'
              : updatedRow.passed
                ? 'cr-badge--green'
                : 'cr-badge--amber';
          const tip =
            updatedRow.gradeKind === 'r' && updatedRow.missingRequiredItems.length > 0
              ? `ค้างส่งงานบังคับ: ${updatedRow.missingRequiredItems.join(', ')}`
              : updatedRow.remark || '';
          gradeTd.innerHTML = `<span class="cr-badge ${cls} cr-grade-pill" title="${escapeHtml(tip)}">${escapeHtml(updatedRow.finalGrade)}</span>${
            updatedRow.gradeKind === 'r' && updatedRow.missingRequiredItems.length > 0
              ? `<div class="cr-grade-missing-hint" title="${escapeHtml(tip)}">ค้าง ${updatedRow.missingRequiredItems.length} ชิ้น</div>`
              : ''
          }`;
        }
      }
    };

    root.onchange = null;
    root.onkeydown = null;
  }

  // ---------- Modal เพิ่ม / แก้ไขช่องคะแนนพิเศษ ----------
  function openExtraItemModal(edit: ExtraScoreItem | null): void {
    const m = openModal({
      title: edit ? 'แก้ไขช่องคะแนนพิเศษ' : 'เพิ่มช่องคะแนนพิเศษ',
      size: 'md',
      body: `
        <form data-extra-form class="cr-form-grid cr-form-grid--2" novalidate>
          <label class="cr-field cr-span-2">
            <span class="cr-label">ชื่อรายการคะแนน *</span>
            <input class="cr-input" name="title" required value="${escapeHtml(edit?.title ?? '')}" placeholder="เช่น สอบกลางภาค, สอบปลายภาค, จิตพิสัย" />
          </label>
          <label class="cr-field">
            <span class="cr-label">คะแนนเต็ม *</span>
            <input type="number" min="0" step="0.5" class="cr-input" name="maxScore" required value="${edit?.maxScore ?? 20}" />
          </label>
          <label class="cr-field justify-end">
            <span class="cr-label">เงื่อนไขผ่านเกณฑ์</span>
            <label class="cr-check-row">
              <input type="checkbox" name="requiredForPass" ${edit?.requiredForPass ? 'checked' : ''} />
              <span>บังคับมีคะแนน (ไม่มี = ติด ${escapeHtml(config.specialRLabel)})</span>
            </label>
          </label>
          <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
        </form>
      `,
      footer: `<button type="button" class="cr-btn cr-btn--ghost" data-cancel>ยกเลิก</button><button type="button" class="cr-btn cr-btn--primary" data-ok>${icon('check', 16)}<span>บันทึก</span></button>`,
    });

    const form = m.body.querySelector('form') as HTMLFormElement;
    const submit = async () => {
      const fd = new FormData(form);
      const title = String(fd.get('title') ?? '').trim();
      const maxScore = Number(fd.get('maxScore'));
      const requiredForPass = fd.get('requiredForPass') === 'on';
      if (!title) {
        toast('กรุณาระบุชื่อรายการคะแนน', 'warn');
        return;
      }
      if (!Number.isFinite(maxScore) || maxScore < 0) {
        toast('คะแนนเต็มต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป', 'warn');
        return;
      }

      const nextExtras = edit
        ? config.extraItems.map((x) => (x.id === edit.id ? { ...x, title, maxScore, requiredForPass } : x))
        : [...config.extraItems, { id: uid(), title, maxScore, requiredForPass, scores: {} }];

      await persistConfig({ ...config, extraItems: nextExtras });
      m.close();
      renderMain();
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void submit();
    });
    m.footer.querySelector('[data-ok]')!.addEventListener('click', () => void submit());
    m.footer.querySelector('[data-cancel]')!.addEventListener('click', () => m.close());
  }

  // ---------- Modal ตั้งค่าเกณฑ์เกรด เวลาเรียน และคะแนนเต็มรายชิ้นงาน ----------
  function openGradingSettingsModal(): void {
    if (!canEdit) return;
    let draft: RoomGradingConfig = JSON.parse(JSON.stringify(config)) as RoomGradingConfig;

    // ซิงก์ assignmentRules & extraItems ลง IndexedDB ทันทีโดยไม่ทับ thresholds ที่อาจกำลังแก้ค้างอยู่
    const persistRulesImmediately = async () => {
      const merged: RoomGradingConfig = {
        ...config,
        assignmentRules: JSON.parse(JSON.stringify(draft.assignmentRules)),
        extraItems: JSON.parse(JSON.stringify(draft.extraItems)),
      };
      await persistConfig(merged, true);
      renderMain();
    };

    const m = openModal({
      title: 'ตั้งค่าเกณฑ์การตัดเกรด เวลาเรียน และคะแนนเต็ม',
      size: 'lg',
      body: `<div data-gs-host></div>`,
      footer: `
        <button type="button" class="cr-btn cr-btn--ghost" data-cancel>ยกเลิก</button>
        <button type="button" class="cr-btn cr-btn--primary" data-save-gs>${icon('check', 16)}<span>บันทึกการตั้งค่า</span></button>
      `,
    });

    const host = m.body.querySelector<HTMLElement>('[data-gs-host]')!;

    const renderSettingsBody = () => {
      host.innerHTML = `
        <div class="space-y-5">
          <!-- 1. โหมดคำนวณคะแนน & แม่แบบเกรด 3 ชุด -->
          <div class="cr-gs-section">
            <h3 class="cr-gs-title">1. โหมดคำนวณคะแนนและแม่แบบเกณฑ์การตัดสินผลการเรียน</h3>
            <div class="cr-form-grid cr-form-grid--2 mt-2">
              <label class="cr-field">
                <span class="cr-label">โหมดคำนวณคะแนนรวม</span>
                <select class="cr-input" data-gs-calc-mode>
                  <option value="raw" ${draft.calcMode === 'raw' ? 'selected' : ''}>รวมคะแนนดิบ (Raw Score — แนะนำเมื่อรวมครบ 100)</option>
                  <option value="percentage" ${draft.calcMode === 'percentage' ? 'selected' : ''}>เทียบเป็นร้อยละ (Percentage 0–100% อัตโนมัติ)</option>
                </select>
              </label>
              <label class="cr-field">
                <span class="cr-label">แม่แบบเกณฑ์การตัดสิน</span>
                <select class="cr-input" data-gs-template>
                  <option value="thai_8_level" ${draft.templateId === 'thai_8_level' ? 'selected' : ''}>${escapeHtml(GRADE_TEMPLATE_PRESETS.thai_8_level.name)}</option>
                  <option value="pass_fail" ${draft.templateId === 'pass_fail' ? 'selected' : ''}>${escapeHtml(GRADE_TEMPLATE_PRESETS.pass_fail.name)}</option>
                  <option value="quality_4_level" ${draft.templateId === 'quality_4_level' ? 'selected' : ''}>${escapeHtml(GRADE_TEMPLATE_PRESETS.quality_4_level.name)}</option>
                  <option value="custom" ${draft.templateId === 'custom' ? 'selected' : ''}>กำหนดเอง (Custom)</option>
                </select>
              </label>
            </div>

            <div class="mt-3">
              <div class="flex items-center justify-between mb-2">
                <span class="cr-label">ตารางช่วงคะแนน (แก้ไข / เพิ่ม / ลบแถวได้)</span>
                <button type="button" class="cr-btn cr-btn--outline cr-btn--sm" data-gs-add-th>
                  ${icon('plus', 14)}
                  <span>เพิ่มแถวเกณฑ์</span>
                </button>
              </div>
              <div class="cr-gs-table-wrap">
                <table class="cr-gs-table">
                  <thead>
                    <tr>
                      <th>ชื่อเกรด</th>
                      <th class="w-36">คะแนนขั้นต่ำ</th>
                      <th class="w-14 text-center">ลบ</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${draft.thresholds
                      .map(
                        (th, idx) => `
                      <tr>
                        <td><input type="text" class="cr-input cr-input--sm" data-th-label="${idx}" value="${escapeHtml(th.label)}" placeholder="เช่น 4, ผ, ดีเยี่ยม" /></td>
                        <td><input type="number" step="0.5" min="0" class="cr-input cr-input--sm text-center" data-th-min="${idx}" value="${th.minScore}" /></td>
                        <td class="text-center">
                          <button type="button" class="cr-icon-btn cr-icon-btn--danger" data-th-del="${idx}" title="ลบแถวเกณฑ์" ${draft.thresholds.length <= 1 ? 'disabled' : ''}>${icon('trash', 15)}</button>
                        </td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- 2. กติกาเวลาเรียนและการแจ้งเตือน มส -->
          <div class="cr-gs-section">
            <h3 class="cr-gs-title">2. กติกาเวลาเรียนและเงื่อนไขติด ${escapeHtml(draft.specialMsLabel)}</h3>
            <div class="cr-form-grid cr-form-grid--2 mt-2">
              <label class="cr-field">
                <span class="cr-label">จำนวนคาบทั้งหมดตลอดเทอม (เว้นว่าง = ใช้จำนวนคาบที่เช็คจริง)</span>
                <input type="number" min="1" step="1" class="cr-input" data-gs-total-periods value="${draft.attendanceRule.totalCoursePeriods ?? ''}" placeholder="เช่น 20 หรือ 40 (ว่าง = ${sessions.length} คาบ)" />
              </label>
              <label class="cr-field">
                <span class="cr-label">เกณฑ์เวลาเรียนขั้นต่ำ (%)</span>
                <input type="number" min="1" max="100" step="1" class="cr-input" data-gs-min-att value="${draft.attendanceRule.minAttendancePercent}" />
              </label>
              <label class="cr-field">
                <span class="cr-label">การนับ "มาสาย"</span>
                <label class="cr-check-row">
                  <input type="checkbox" data-gs-late-conv ${draft.attendanceRule.lateConversionEnabled ? 'checked' : ''} />
                  <span>แปลงมาสายเป็นขาดเรียน (ไม่ติ๊ก = มาสายนับมาเรียน 100%)</span>
                </label>
              </label>
              <label class="cr-field">
                <span class="cr-label">จำนวนครั้งที่มาสาย = ขาด 1 คาบ</span>
                <input type="number" min="1" max="20" step="1" class="cr-input" data-gs-lates-per value="${draft.attendanceRule.latesPerAbsence}" ${draft.attendanceRule.lateConversionEnabled ? '' : 'disabled'} />
              </label>
            </div>
          </div>

          <!-- 3. ตั้งค่าคะแนนเต็มและเงื่อนไขบังคับส่งรายชิ้นงาน -->
          <div class="cr-gs-section">
            <h3 class="cr-gs-title">3. คะแนนเต็มและเงื่อนไขบังคับส่ง (ดึงจากเมนูการส่งงานและช่องคะแนนพิเศษ)</h3>
            ${
              assignments.length === 0 && draft.extraItems.length === 0
                ? `<p class="cr-muted mt-1">ยังไม่มีชิ้นงานในเมนูการส่งงานหรือช่องคะแนนพิเศษ</p>`
                : `<div class="cr-gs-table-wrap mt-2">
                    <table class="cr-gs-table">
                      <thead>
                        <tr>
                          <th>ชื่องาน / รายการคะแนน</th>
                          <th class="w-28 text-center">คะแนนเต็ม</th>
                          <th class="w-44 text-center">
                            <div>รวมคิดเกรด</div>
                            ${
                              canEdit && assignments.length > 0
                                ? `<div class="cr-gs-bulk-bar">
                                    <button type="button" class="cr-gs-bulk-btn" data-bulk-inc="all">เลือกทั้งหมด</button>
                                    <button type="button" class="cr-gs-bulk-btn is-muted" data-bulk-inc="none">เอาออกทั้งหมด</button>
                                  </div>`
                                : ''
                            }
                          </th>
                          <th class="w-44 text-center">
                            <div>บังคับส่ง (ติด ${escapeHtml(draft.specialRLabel)})</div>
                            ${
                              canEdit && (assignments.length > 0 || draft.extraItems.length > 0)
                                ? `<div class="cr-gs-bulk-bar">
                                    <button type="button" class="cr-gs-bulk-btn" data-bulk-req="all">เลือกทั้งหมด</button>
                                    <button type="button" class="cr-gs-bulk-btn is-muted" data-bulk-req="none">เอาออกทั้งหมด</button>
                                  </div>`
                                : ''
                            }
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        ${assignments
                          .map((a: Assignment) => {
                            const rule = draft.assignmentRules[a.id] ?? {
                              maxScore: a.maxScore ?? 10,
                              requiredForPass: true,
                              includeInGrade: true,
                            };
                            draft.assignmentRules[a.id] = rule;
                            return `
                            <tr>
                              <td class="font-medium">${escapeHtml(a.title)}</td>
                              <td><input type="number" min="0" step="0.5" class="cr-input cr-input--sm text-center" data-asg-max="${a.id}" value="${rule.maxScore}" ${canEdit ? '' : 'disabled'} /></td>
                              <td class="text-center">
                                <label class="cr-grade-check-label" title="รวมงานนี้ในการคำนวณเกรด">
                                  <input type="checkbox" class="cr-grade-checkbox" data-asg-inc="${a.id}" ${rule.includeInGrade ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                                </label>
                              </td>
                              <td class="text-center">
                                <label class="cr-grade-check-label" title="บังคับส่ง (ไม่ส่งติด ${escapeHtml(draft.specialRLabel)})">
                                  <input type="checkbox" class="cr-grade-checkbox" data-asg-req="${a.id}" ${rule.requiredForPass ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                                </label>
                              </td>
                            </tr>`;
                          })
                          .join('')}
                        ${draft.extraItems
                          .map(
                            (ex) => `
                            <tr class="cr-gs-extra-row">
                              <td class="font-medium">
                                <span>${escapeHtml(ex.title)}</span>
                                <span class="cr-gs-extra-tag">คะแนนพิเศษ</span>
                              </td>
                              <td><input type="number" min="0" step="0.5" class="cr-input cr-input--sm text-center" data-extra-max="${ex.id}" value="${ex.maxScore}" ${canEdit ? '' : 'disabled'} /></td>
                              <td class="text-center"><span class="cr-muted text-xs">รวมอัตโนมัติ</span></td>
                              <td class="text-center">
                                <label class="cr-grade-check-label" title="บังคับมีคะแนน (ไม่มีคะแนนติด ${escapeHtml(draft.specialRLabel)})">
                                  <input type="checkbox" class="cr-grade-checkbox" data-extra-req="${ex.id}" ${ex.requiredForPass ? 'checked' : ''} ${canEdit ? '' : 'disabled'} />
                                </label>
                              </td>
                            </tr>`,
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
            }
          </div>
        </div>
      `;
    };

    renderSettingsBody();

    host.addEventListener('change', (e) => {
      const target = e.target as HTMLElement;
      if (target.matches('[data-gs-calc-mode]')) {
        draft.calcMode = ((target as HTMLSelectElement).value as ScoreCalcMode) || 'raw';
        return;
      }
      if (target.matches('[data-gs-template]')) {
        const tid = (target as HTMLSelectElement).value as GradeTemplateId;
        draft.templateId = tid;
        if (tid !== 'custom') {
          draft.thresholds = buildThresholdsFromTemplate(tid);
          renderSettingsBody();
        }
        return;
      }
      if (target.matches('[data-gs-late-conv]')) {
        draft.attendanceRule.lateConversionEnabled = (target as HTMLInputElement).checked;
        renderSettingsBody();
        return;
      }
      const incId = target.getAttribute('data-asg-inc');
      if (incId && draft.assignmentRules[incId]) {
        draft.assignmentRules[incId].includeInGrade = (target as HTMLInputElement).checked;
        void persistRulesImmediately();
        return;
      }
      const reqId = target.getAttribute('data-asg-req');
      if (reqId && draft.assignmentRules[reqId]) {
        draft.assignmentRules[reqId].requiredForPass = (target as HTMLInputElement).checked;
        void persistRulesImmediately();
        return;
      }
      const extraReqId = target.getAttribute('data-extra-req');
      if (extraReqId) {
        const ex = draft.extraItems.find((item) => item.id === extraReqId);
        if (ex) {
          ex.requiredForPass = (target as HTMLInputElement).checked;
          void persistRulesImmediately();
        }
      }
    });

    host.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      const thLabelIdx = target.getAttribute('data-th-label');
      if (thLabelIdx !== null) {
        const i = Number(thLabelIdx);
        if (draft.thresholds[i]) {
          draft.thresholds[i].label = target.value;
          draft.templateId = 'custom';
        }
        return;
      }
      const thMinIdx = target.getAttribute('data-th-min');
      if (thMinIdx !== null) {
        const i = Number(thMinIdx);
        if (draft.thresholds[i]) {
          draft.thresholds[i].minScore = Number(target.value);
          draft.templateId = 'custom';
        }
        return;
      }
      if (target.matches('[data-gs-total-periods]')) {
        const raw = target.value.trim();
        draft.attendanceRule.totalCoursePeriods = raw === '' ? null : Math.max(1, Math.floor(Number(raw) || 0));
        return;
      }
      if (target.matches('[data-gs-min-att]')) {
        const v = Number(target.value);
        if (Number.isFinite(v) && v > 0 && v <= 100) draft.attendanceRule.minAttendancePercent = v;
        return;
      }
      if (target.matches('[data-gs-lates-per]')) {
        const v = Math.floor(Number(target.value));
        if (Number.isFinite(v) && v >= 1) draft.attendanceRule.latesPerAbsence = v;
        return;
      }
      const asgMaxId = target.getAttribute('data-asg-max');
      if (asgMaxId && draft.assignmentRules[asgMaxId]) {
        const v = Number(target.value);
        if (Number.isFinite(v) && v >= 0) draft.assignmentRules[asgMaxId].maxScore = v;
        return;
      }
      const extraMaxId = target.getAttribute('data-extra-max');
      if (extraMaxId) {
        const ex = draft.extraItems.find((item) => item.id === extraMaxId);
        const v = Number(target.value);
        if (ex && Number.isFinite(v) && v >= 0) ex.maxScore = v;
      }
    });

    host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const bulkIncBtn = t.closest<HTMLElement>('[data-bulk-inc]');
      if (bulkIncBtn && canEdit) {
        const nextVal = bulkIncBtn.dataset.bulkInc === 'all';
        for (const a of assignments) {
          if (!draft.assignmentRules[a.id]) {
            draft.assignmentRules[a.id] = {
              maxScore: a.maxScore ?? 10,
              requiredForPass: true,
              includeInGrade: nextVal,
            };
          } else {
            draft.assignmentRules[a.id].includeInGrade = nextVal;
          }
        }
        renderSettingsBody();
        void persistRulesImmediately();
        return;
      }
      const bulkReqBtn = t.closest<HTMLElement>('[data-bulk-req]');
      if (bulkReqBtn && canEdit) {
        const nextVal = bulkReqBtn.dataset.bulkReq === 'all';
        for (const a of assignments) {
          if (!draft.assignmentRules[a.id]) {
            draft.assignmentRules[a.id] = {
              maxScore: a.maxScore ?? 10,
              requiredForPass: nextVal,
              includeInGrade: true,
            };
          } else {
            draft.assignmentRules[a.id].requiredForPass = nextVal;
          }
        }
        for (const ex of draft.extraItems) {
          ex.requiredForPass = nextVal;
        }
        renderSettingsBody();
        void persistRulesImmediately();
        return;
      }
      if (t.closest('[data-gs-add-th]')) {
        const lowest = draft.thresholds.reduce((m, r) => Math.min(m, r.minScore), 100);
        const suggested = Math.max(0, lowest - 5);
        const newRow: GradeThresholdRow = { id: uid(), label: '', minScore: suggested };
        draft.thresholds.push(newRow);
        draft.templateId = 'custom';
        renderSettingsBody();
        return;
      }
      const delBtn = t.closest<HTMLElement>('[data-th-del]');
      if (delBtn && draft.thresholds.length > 1) {
        const idx = Number(delBtn.dataset.thDel);
        draft.thresholds.splice(idx, 1);
        draft.templateId = 'custom';
        renderSettingsBody();
      }
    });

    m.footer.querySelector('[data-cancel]')!.addEventListener('click', () => m.close());
    m.footer.querySelector('[data-save-gs]')!.addEventListener('click', async () => {
      const err = validateThresholds(draft.thresholds);
      if (err) {
        toast(err, 'warn');
        return;
      }
      draft.thresholds = [...draft.thresholds].sort((a, b) => b.minScore - a.minScore);
      await persistConfig(draft);
      m.close();
      renderMain();
    });
  }

  renderMain();
}

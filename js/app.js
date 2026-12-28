import { store } from './store.js';
import { cloud } from './cloud.js';
import {
  PRODUCTS,
  USP_OPTIONS,
  TASK_CATEGORIES,
  DAILY_CHECKPOINTS,
  RELEASE_ENVS,
  RELEASE_STATES,
  getISTMinutesNow,
  formatISTTime,
  getP0TimerState,
  getTaskFollowUpState,
  getRequirementFlags,
  isSalesBlocker,
  isDone,
  isOpen,
  buildP0EscalationText,
  buildSathwikDailyReport,
  buildTeamsTagMessage,
  buildMorningBriefing,
  buildSchoolFollowupMessage,
  buildWaitingOnGroups,
  buildISTRemindersICS,
  getCurrentDRI,
  buildDRIReportText,
  addDaysISO,
  todayISO,
} from './turtil-rules.js';
import { esc, copyText, downloadFile, formatShortDate } from './ui.js';
import { renderDashboard } from './views/dashboard.js';
import { renderTurtilTasks } from './views/turtil-tasks.js';
import { renderRequirementsView } from './views/requirements.js';
import { renderSalesView } from './views/sales.js';
import { renderUsageView } from './views/usage.js';
import { renderReleasesView } from './views/releases.js';
import { renderDepsAndTeam } from './views/deps-team.js';
import { renderTaskDrawer } from './drawer.js';
import { renderCalendarModal } from './calendar.js';

const VIEW_META = {
  dashboard: {
    title: 'Turtil Dashboard',
    subtitle: 'P0 2h SLA, Not Done / In Progress / Done tasks, approvals & school usage',
  },
  tasks: {
    title: 'Tasks & P0 Log',
    subtitle: 'Sheet 1 — Not Done, In Progress & Done across all 5 work groups',
  },
  requirements: {
    title: 'Requirements & Design Gate',
    subtitle: 'Sheet 2 — 1-page req rule, Venu approval & Kumar/Ananya tag',
  },
  sales: {
    title: 'Sales & Onboarding Blockers',
    subtitle: 'Sheet 3 — unsupported features against committed onboarding dates',
  },
  usage: {
    title: 'School Usage (Daily Report)',
    subtitle: 'Sheet 4 — per-client, all-schools status across 7 apps & 6 USPs',
  },
  releases: {
    title: 'Releases & Deployments',
    subtitle: 'Sheet 6 — Dev, Staging & Prod versions, closed issues & QA verification',
  },
  map: {
    title: 'Dependencies & Team',
    subtitle: 'Sheet 5 — blocker graph & editable Turtil team ownership',
  },
};

const appState = {
  view: 'dashboard',
  search: '',
  taskCategory: 'All',
  taskStatus: 'All',
  taskPriority: 'All',
  taskDueOnly: false,
  showCompletedTasks: true,
  excludeContactsCsv: false,
  depsTeamTab: 'map',
  mapFocusId: null,
  drawerTaskId: null,
  calendar: {
    open: false,
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    selectedDate: todayISO(),
  },
};

const viewRoot = document.getElementById('view-root');
const syncBanner = document.getElementById('sync-banner');
const p0Banner = document.getElementById('p0-banner');
const drawerEl = document.getElementById('task-drawer');
const drawerBackdrop = document.getElementById('drawer-backdrop');
const modalBackdrop = document.getElementById('modal-backdrop');
const modalContent = document.getElementById('modal-content');
const toastRegion = document.getElementById('toast-region');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const searchInput = document.getElementById('global-search');
const mobileSearchInput = document.getElementById('mobile-search');

let toastTimer = null;
let cloudMeta = { status: 'signed_out', message: '', email: '', dirty: false, rev: 0 };
let pendingRemoteState = null;
let dismissedSizeWarn = false;
let lastFocusedEl = null;
let lastDrawerFocusEl = null;
const firedNotifications = new Set();

function showToast(message, options = {}) {
  toastRegion.innerHTML = '';
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<span>${esc(message)}</span>`;
  if (options.actionLabel && options.onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = options.actionLabel;
    btn.addEventListener('click', () => {
      options.onAction();
      toastRegion.innerHTML = '';
    });
    toast.appendChild(btn);
  }
  toastRegion.appendChild(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastRegion.innerHTML = '';
  }, options.actionLabel ? 5500 : 3200);
}

function showUndoToast(label) {
  showToast(label, {
    actionLabel: 'Undo',
    onAction: () => {
      const undone = store.undo();
      if (undone) showToast(`Undid: ${undone}`);
    },
  });
}

function downloadWorkspaceBackup() {
  downloadFile(`turtil-ops-hub-${todayISO()}.json`, store.exportJSON(), 'application/json');
  showToast('Exported workspace JSON backup');
}

function isUserEditing() {
  if (!modalBackdrop.hidden || Boolean(appState.drawerTaskId)) return true;
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
  return Boolean(viewRoot.contains(el) || drawerEl.contains(el));
}

function flushPendingRemote() {
  if (!pendingRemoteState || isUserEditing()) return;
  const next = pendingRemoteState;
  pendingRemoteState = null;
  store.applyRemoteState(next);
  renderSyncBanner();
  showToast('Applied remote updates');
}

function renderSyncBanner() {
  const el = syncBanner || document.getElementById('sync-banner');
  if (!el) return;

  const rows = [];
  const docSizeBytes = store.getDocSizeBytes();
  const docSizeKB = Math.round(docSizeBytes / 1024);

  if (cloudMeta.status === 'conflict') {
    rows.push(`
      <div class="sync-banner-row is-conflict p0-banner-row is-breached">
        <div style="font-size:13px;font-weight:600;">
          Sync conflict: ${esc(cloudMeta.message || 'Another device saved newer changes.')}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" data-sync-action="reload">Reload Latest</button>
          <button type="button" class="btn btn-secondary btn-sm" data-sync-action="backup">Download Backup JSON</button>
        </div>
      </div>
    `);
  } else if (cloudMeta.status === 'error') {
    rows.push(`
      <div class="sync-banner-row is-error p0-banner-row is-breached">
        <div style="font-size:13px;font-weight:600;">
          Sync error: ${esc(cloudMeta.message || 'Unable to sync with cloud.')}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" data-sync-action="retry">Retry Now</button>
          <button type="button" class="btn btn-secondary btn-sm" data-sync-action="backup">Download Backup JSON</button>
        </div>
      </div>
    `);
  }

  if (pendingRemoteState) {
    rows.push(`
      <div class="sync-banner-row is-remote p0-banner-row" style="background:rgba(15,92,110,0.1);border-color:rgba(15,92,110,0.35);color:var(--accent-strong,#0F5C6E);">
        <div style="font-size:13px;font-weight:600;">
          New changes arrived from another device.
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn btn-primary btn-sm" data-sync-action="apply-remote">Apply Update</button>
        </div>
      </div>
    `);
  }

  if (docSizeBytes > 700 * 1024 && !dismissedSizeWarn) {
    rows.push(`
      <div class="sync-banner-row is-size-warn p0-banner-row is-warn">
        <div style="font-size:13px;font-weight:600;">
          Workspace size warning: ${docSizeKB.toLocaleString()} KB of 1,024 KB Firestore limit used.
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" data-sync-action="archive-90d">Archive Done &gt;90d</button>
          <button type="button" class="btn btn-ghost btn-sm" data-sync-action="dismiss-size">Dismiss</button>
        </div>
      </div>
    `);
  }

  if (rows.length === 0) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }

  el.hidden = false;
  el.innerHTML = rows.join('');

  el.querySelector('[data-sync-action="reload"]')?.addEventListener('click', () => {
    pendingRemoteState = null;
    cloud.reloadLatest();
    renderSyncBanner();
  });
  el.querySelector('[data-sync-action="retry"]')?.addEventListener('click', () => {
    cloud.retryNow();
  });
  el.querySelector('[data-sync-action="backup"]')?.addEventListener('click', downloadWorkspaceBackup);
  el.querySelector('[data-sync-action="apply-remote"]')?.addEventListener('click', () => {
    if (!pendingRemoteState) return;
    const next = pendingRemoteState;
    pendingRemoteState = null;
    store.applyRemoteState(next);
    renderSyncBanner();
    showToast('Applied remote updates');
  });
  el.querySelector('[data-sync-action="archive-90d"]')?.addEventListener('click', () => {
    const cutoff = addDaysISO(todayISO(), -90);
    const eligible = (store.getState().tasks || []).filter((t) => {
      const doneDate = String(t.completedAt || t.dueDate || '').slice(0, 10);
      return isDone(t) && doneDate && doneDate < cutoff;
    });
    if (eligible.length === 0) {
      showToast('No Done tasks older than 90 days to archive');
      return;
    }
    downloadFile(
      `turtil-archived-done-${todayISO()}.json`,
      JSON.stringify({ archivedAt: new Date().toISOString(), tasks: eligible }, null, 2),
      'application/json'
    );
    const archived = store.archiveOldDoneTasks(90);
    renderSyncBanner();
    showUndoToast(`Archived ${archived.length} Done task${archived.length === 1 ? '' : 's'} (>90d)`);
  });
  el.querySelector('[data-sync-action="dismiss-size"]')?.addEventListener('click', () => {
    dismissedSizeWarn = true;
    renderSyncBanner();
  });
}

function renderP0Banner(state) {
  const nowMs = Date.now();
  const timerOpts = { officeHoursOnly: Boolean(state.settings?.officeHoursSla) };
  const openP0s = state.tasks.filter((t) => t.priority === 'P0' && isOpen(t));
  if (openP0s.length === 0) {
    p0Banner.hidden = true;
    p0Banner.innerHTML = '';
    return;
  }

  p0Banner.hidden = false;
  p0Banner.innerHTML = openP0s
    .map((t) => {
      const timer = getP0TimerState(t, nowMs, timerOpts);
      const reportedHHMM = t.reportedToSathwik ? formatISTTime(t.reportedToSathwikAt) : '';
      const btnClass = t.reportedToSathwik
        ? 'btn-secondary'
        : timer.shouldEscalate
        ? 'btn-danger'
        : 'btn-secondary';
      const btnLabel = t.reportedToSathwik
        ? `Reported${reportedHHMM ? ` ${reportedHHMM}` : ''} — re-send`
        : timer.shouldEscalate
        ? 'Escalate to Sathwik'
        : 'Report P0';
      return `
        <div class="p0-banner-row is-${timer.level}">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;">
            <span class="pill pill-p0">P0</span>
            <span class="p0-timer-pill is-${timer.level}" data-live-timer="${esc(t.id)}">${esc(timer.shortTimer)} &middot; ${esc(timer.label)}</span>
            <button type="button" class="task-title-btn" data-banner-open="${esc(t.id)}" style="font-size:13px;">${esc(t.id)}: ${esc(t.title)}</button>
            <span class="pill-stream">${esc(t.product)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="btn ${btnClass} btn-sm" data-banner-escalate="${esc(t.id)}">
              ${esc(btnLabel)}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-banner-done="${esc(t.id)}">Mark Done</button>
          </div>
        </div>
      `;
    })
    .join('');

  p0Banner.querySelectorAll('[data-banner-open]').forEach((b) =>
    b.addEventListener('click', () => openDrawer(b.dataset.bannerOpen))
  );
  p0Banner.querySelectorAll('[data-banner-escalate]').forEach((b) =>
    b.addEventListener('click', () => ctx.copyP0Escalation(b.dataset.bannerEscalate))
  );
  p0Banner.querySelectorAll('[data-banner-done]').forEach((b) =>
    b.addEventListener('click', () => ctx.toggleTaskStatus(b.dataset.bannerDone))
  );
}

function fireBrowserNotification(key, title, body) {
  if (firedNotifications.has(key)) return;
  firedNotifications.add(key);
  try {
    new Notification(title, { body, tag: key });
  } catch {
    // Ignore restricted notification contexts gracefully.
  }
}

function updateLiveTimers() {
  const state = store.getState();
  const now = new Date();
  const nowMs = now.getTime();
  const ist = getISTMinutesNow(now);
  const timerOpts = { officeHoursOnly: Boolean(state.settings?.officeHoursSla) };
  const clockEl = document.getElementById('sidebar-ist-clock');
  if (clockEl) clockEl.textContent = `IST ${ist.label}`;

  document.querySelectorAll('[data-live-timer]').forEach((el) => {
    const taskId = el.dataset.liveTimer;
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const timer = getP0TimerState(task, nowMs, timerOpts);
    if (!timer) return;
    const inTable = el.closest('.data-table');
    el.textContent = inTable ? timer.shortTimer : `${timer.shortTimer} · ${timer.label}`;
    el.className = `p0-timer-pill is-${timer.level}`;
  });

  if (
    state.settings?.browserNotifications &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    for (const cp of DAILY_CHECKPOINTS) {
      if (cp.time === ist.hhmm) {
        fireBrowserNotification(
          `cp:${ist.dateKey}:${cp.id}`,
          `Turtil ${cp.label} IST — ${cp.phase}`,
          cp.title
        );
      }
    }
    for (const task of state.tasks) {
      if (task.priority !== 'P0' || isDone(task)) continue;
      const timer = getP0TimerState(task, nowMs, timerOpts);
      if (timer && timer.level === 'warn') {
        fireBrowserNotification(
          `p0warn:${task.id}:${ist.dateKey}`,
          `P0 SLA < 30m: ${task.id}`,
          `${task.title} — ${timer.label}`
        );
      }
    }
  }
}

function renderDriBanner(state) {
  const el = document.getElementById('dri-banner');
  if (!el) return;
  const dri = getCurrentDRI(state.driRotation, new Date());
  const orderHtml = dri.order
    .map(
      (name, idx) =>
        `<span class="dri-order-pill ${name === dri.current ? 'is-current' : ''}">${esc(name)}</span>${
          idx < dri.order.length - 1 ? '<span aria-hidden="true">&rarr;</span>' : ''
        }`
    )
    .join('');

  el.innerHTML = `
    <div class="dri-banner-main">
      <span class="dri-badge">DRI This Week</span>
      <span class="dri-current">${esc(dri.current)}${dri.isOverridden ? ' <span style="font-size:11px;font-weight:600;color:var(--warn-fg);">(override)</span>' : ''}</span>
      <span class="dri-meta">Next: <strong>${esc(dri.next)}</strong> (${esc(formatShortDate(dri.nextMonday))})</span>
      <span class="dri-order-strip" aria-label="DRI developer rotation order">${orderHtml}</span>
    </div>
    <div class="dri-banner-actions">
      <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-dri-sathwik" title="Copy current week's DRI update for Sathwik">Copy DRI for Sathwik</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-manage-dri">Rotation</button>
    </div>
  `;

  el.querySelector('#btn-copy-dri-sathwik')?.addEventListener('click', () => ctx.copyDriForSathwik());
  el.querySelector('#btn-manage-dri')?.addEventListener('click', () => openDriModal());
}

function updateChrome(state) {
  const nowMs = Date.now();
  const today = todayISO();

  const openP0s = state.tasks.filter((t) => t.priority === 'P0' && isOpen(t)).length;
  const reqActions = state.requirements.filter(
    (r) => isOpen(r) && getRequirementFlags(r).length > 0
  ).length;
  const salesBlockers = state.salesItems.filter((s) => isSalesBlocker(s)).length;
  const staleSchools = state.schools.filter((s) => !isDone(s) && s.lastUpdated !== today).length;
  const nowDate = new Date(nowMs);
  const dueOrMissedTasks = state.tasks.filter((t) => {
    const fu = getTaskFollowUpState(t, nowDate);
    return fu && (fu.code === 'MISSED' || fu.code === 'DUE_TODAY');
  }).length;

  const setBadge = (id, count) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = count;
    el.hidden = count === 0;
  };
  setBadge('nav-badge-p0', openP0s);
  setBadge('nav-badge-req', reqActions);
  setBadge('nav-badge-sales', salesBlockers);
  setBadge('nav-badge-usage', staleSchools);
  setBadge('cal-topbar-badge', dueOrMissedTasks);

  const vm = VIEW_META[appState.view] || VIEW_META.dashboard;
  document.getElementById('page-title').textContent = vm.title;
  document.getElementById('page-subtitle').textContent = vm.subtitle;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === appState.view);
  });

  renderDriBanner(state);
  renderSyncBanner();
  renderP0Banner(state);
  const ist = getISTMinutesNow(new Date(nowMs));
  const clockEl = document.getElementById('sidebar-ist-clock');
  if (clockEl) clockEl.textContent = `IST ${ist.label}`;
}

function closeMobileSidebar() {
  sidebar.classList.remove('is-open');
  sidebarBackdrop.hidden = true;
}

function getFocusableElements(container) {
  if (!container) return [];
  return [
    ...container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ),
  ].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function focusFirst(container) {
  const list = getFocusableElements(container);
  if (list.length > 0) list[0].focus();
}

function openDrawer(taskId) {
  if (!appState.drawerTaskId) {
    lastDrawerFocusEl = document.activeElement;
  }
  appState.drawerTaskId = taskId;
  drawerBackdrop.hidden = false;
  drawerEl.classList.add('is-open');
  drawerEl.setAttribute('aria-hidden', 'false');
  renderTaskDrawer(drawerEl, store.getState(), taskId, ctx);
  if (!drawerEl.contains(document.activeElement)) {
    focusFirst(drawerEl);
  }
}

function closeDrawer() {
  if (!appState.drawerTaskId) return;
  appState.drawerTaskId = null;
  drawerEl.classList.remove('is-open');
  drawerEl.setAttribute('aria-hidden', 'true');
  drawerBackdrop.hidden = true;
  const restoreEl = lastDrawerFocusEl;
  lastDrawerFocusEl = null;
  if (restoreEl && restoreEl.isConnected && typeof restoreEl.focus === 'function') {
    restoreEl.focus();
  }
  flushPendingRemote();
}

function closeModal() {
  appState.calendar.open = false;
  modalContent.classList.remove('modal-calendar');
  modalBackdrop.hidden = true;
  modalContent.innerHTML = '';
  const restoreEl = lastFocusedEl;
  lastFocusedEl = null;
  if (restoreEl && restoreEl.isConnected && typeof restoreEl.focus === 'function') {
    restoreEl.focus();
  }
  flushPendingRemote();
}

function openCalendarModal(presetDate = null) {
  if (modalBackdrop.hidden) {
    lastFocusedEl = document.activeElement;
  }
  if (presetDate) {
    const d = new Date(`${presetDate}T00:00:00`);
    if (!Number.isNaN(d.getTime())) {
      appState.calendar.year = d.getFullYear();
      appState.calendar.month = d.getMonth();
      appState.calendar.selectedDate = presetDate;
    }
  }
  appState.calendar.open = true;
  modalBackdrop.hidden = false;
  renderCalendarModal(modalContent, store.getState(), appState.calendar, ctx);
  if (!modalContent.contains(document.activeElement)) {
    focusFirst(modalContent);
  }
}

function showModal(title, bodyHtml, onBind, submitLabel = 'Save') {
  if (modalBackdrop.hidden) {
    lastFocusedEl = document.activeElement;
  }
  appState.calendar.open = false;
  modalContent.classList.remove('modal-calendar');
  modalContent.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title" style="font-size:17px;">${esc(title)}</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close modal">&times;</button>
    </div>
    <form id="modal-form">
      <div class="modal-body">${bodyHtml}</div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
      </div>
    </form>
  `;
  modalBackdrop.hidden = false;
  modalContent.querySelector('#modal-close').addEventListener('click', closeModal);
  modalContent.querySelector('#modal-cancel').addEventListener('click', closeModal);
  onBind(modalContent.querySelector('#modal-form'));
  if (!modalContent.contains(document.activeElement)) {
    focusFirst(modalContent);
  }
}

function showInfoModal(title, bodyHtml, onBind) {
  if (modalBackdrop.hidden) {
    lastFocusedEl = document.activeElement;
  }
  appState.calendar.open = false;
  modalContent.classList.remove('modal-calendar');
  modalContent.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title" style="font-size:17px;">${esc(title)}</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close modal">&times;</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    <div class="modal-footer">
      <button type="button" class="btn btn-secondary" id="modal-cancel">Close</button>
    </div>
  `;
  modalBackdrop.hidden = false;
  modalContent.querySelector('#modal-close').addEventListener('click', closeModal);
  modalContent.querySelector('#modal-cancel').addEventListener('click', closeModal);
  if (onBind) onBind(modalContent);
  if (!modalContent.contains(document.activeElement)) {
    focusFirst(modalContent);
  }
}

function openNewTaskModal(presetDate = null) {
  const state = store.getState();
  const initialDate = typeof presetDate === 'string' && presetDate.length === 10 ? presetDate : todayISO();
  showModal(
    'New Task / P0 Issue',
    `<div class="drawer-fields">
      <div class="field field-full"><label for="nt-title">Title</label><input id="nt-title" required placeholder="e.g. Onboarding agent failing for School X" /></div>
      <div class="field"><label for="nt-cat">Category</label><select id="nt-cat">${TASK_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label for="nt-prio">Priority</label><select id="nt-prio"><option value="P0">P0 (2-hour SLA timer)</option><option value="P1" selected>P1</option><option value="P2">P2</option></select></div>
      <div class="field"><label for="nt-prod">Product</label><select id="nt-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="nt-usp">USP</label><select id="nt-usp">${USP_OPTIONS.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join('')}</select></div>
      <div class="field"><label for="nt-client">Client / School</label><input id="nt-client" placeholder="e.g. All Clients" value="All Clients" /></div>
      <div class="field"><label for="nt-owner">Owner</label><select id="nt-owner">${state.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="nt-due">Due Date</label><input id="nt-due" type="date" value="${initialDate}" /></div>
      <div class="field"><label for="nt-followup">Follow-Up Date (optional)</label><input id="nt-followup" type="date" value="${initialDate}" /></div>
      <div class="field field-full"><label class="checkbox-row" style="margin:0;"><input type="checkbox" id="nt-sales" /> Sales onboarding blocker</label></div>
      <div class="field field-full"><label for="nt-notes">Notes</label><textarea id="nt-notes" placeholder="Context, reproduction steps, or client commitment…"></textarea></div>
    </div>`,
    (form) => {
      form.querySelector('#nt-title').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const task = store.addTask({
          title: form.querySelector('#nt-title').value,
          category: form.querySelector('#nt-cat').value,
          priority: form.querySelector('#nt-prio').value,
          product: form.querySelector('#nt-prod').value,
          usp: form.querySelector('#nt-usp').value,
          client: form.querySelector('#nt-client').value,
          ownerId: form.querySelector('#nt-owner').value,
          dueDate: form.querySelector('#nt-due').value,
          followUpDate: form.querySelector('#nt-followup').value,
          salesBlocker: form.querySelector('#nt-sales').checked,
          notes: form.querySelector('#nt-notes').value,
        });
        closeModal();
        showToast(`Created ${task.id} (${task.priority})`);
      });
    },
    'Create Task'
  );
}

function openBulkPasteModal() {
  const state = store.getState();
  showModal(
    'Bulk Paste Open Tasks',
    `<p style="margin:0 0 12px;font-size:12.5px;color:var(--ink-secondary);">Paste your 21 Dec open tasks log (one task per line). Every line gets created as <strong>Not Done</strong>.</p>
     <div class="drawer-fields">
      <div class="field field-full"><label for="bp-lines">Tasks (one per line)</label><textarea id="bp-lines" required style="min-height:140px;" placeholder="- Fix onboarding agent retry&#10;- Follow up with Driverz team on GPS ping&#10;- Confirm demo date with Sales"></textarea></div>
      <div class="field"><label for="bp-cat">Category</label><select id="bp-cat">${TASK_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label for="bp-prio">Priority</label><select id="bp-prio"><option value="P0">P0 (2h SLA)</option><option value="P1" selected>P1</option><option value="P2">P2</option></select></div>
      <div class="field"><label for="bp-prod">Product</label><select id="bp-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="bp-owner">Owner</label><select id="bp-owner">${state.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>
     </div>`,
    (form) => {
      form.querySelector('#bp-lines').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const created = store.bulkAddTasks(form.querySelector('#bp-lines').value, {
          category: form.querySelector('#bp-cat').value,
          priority: form.querySelector('#bp-prio').value,
          product: form.querySelector('#bp-prod').value,
          ownerId: form.querySelector('#bp-owner').value,
        });
        closeModal();
        showToast(`Added ${created.length} task${created.length === 1 ? '' : 's'}`);
      });
    },
    'Import Tasks'
  );
}

function openNewReqModal() {
  showModal(
    'New Requirement (Design Gate)',
    `<div class="drawer-fields">
      <div class="field field-full"><label for="rq-title">Requirement Title</label><input id="rq-title" required placeholder="e.g. Bulk CSV error report for Onboarding Agent" /></div>
      <div class="field"><label for="rq-prod">Product</label><select id="rq-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="rq-usp">USP</label><select id="rq-usp">${USP_OPTIONS.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join('')}</select></div>
      <div class="field"><label for="rq-client">Client</label><input id="rq-client" value="All Clients" /></div>
      <div class="field"><label for="rq-doc">One-Page Doc URL</label><input id="rq-doc" type="url" placeholder="https://…" /></div>
      <div class="field field-full"><label for="rq-sum">Short Scope</label><textarea id="rq-sum" placeholder="Key problem, user flow & acceptance criteria…"></textarea></div>
      <div class="field field-full"><label class="checkbox-row" style="margin:0;"><input type="checkbox" id="rq-ready" /> One-page requirement document is already ready</label></div>
    </div>`,
    (form) => {
      form.querySelector('#rq-title').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const req = store.addRequirement({
          title: form.querySelector('#rq-title').value,
          product: form.querySelector('#rq-prod').value,
          usp: form.querySelector('#rq-usp').value,
          client: form.querySelector('#rq-client').value,
          docUrl: form.querySelector('#rq-doc').value,
          summary: form.querySelector('#rq-sum').value,
          onePageDocReady: form.querySelector('#rq-ready').checked,
        });
        closeModal();
        showToast(`Added ${req.id} to Requirements Gate`);
      });
    },
    'Add Requirement'
  );
}

function openNewSalesModal() {
  const state = store.getState();
  showModal(
    'Add Sales Onboarding Item',
    `<div class="drawer-fields">
      <div class="field"><label for="sl-client">Client / School</label><input id="sl-client" required placeholder="e.g. DPS Hyderabad" /></div>
      <div class="field"><label for="sl-date">Committed Onboarding Date</label><input id="sl-date" type="date" required value="${todayISO()}" /></div>
      <div class="field field-full"><label for="sl-feat">Requested Feature</label><input id="sl-feat" required placeholder="e.g. Sibling fee concession import" /></div>
      <div class="field"><label for="sl-prod">Product</label><select id="sl-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="sl-usp">USP</label><select id="sl-usp">${USP_OPTIONS.map((u) => `<option value="${esc(u)}">${esc(u)}</option>`).join('')}</select></div>
      <div class="field"><label for="sl-sup">Supported Right Now?</label><select id="sl-sup"><option value="No">No (Blocker)</option><option value="Partial">Partial (Blocker)</option><option value="Yes">Yes</option></select></div>
      <div class="field"><label for="sl-own">Assigned Owner</label><select id="sl-own">${state.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>
      <div class="field field-full"><label for="sl-notes">Notes</label><textarea id="sl-notes" placeholder="Sales commitment or escalation details…"></textarea></div>
    </div>`,
    (form) => {
      form.querySelector('#sl-client').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const item = store.addSalesItem({
          client: form.querySelector('#sl-client').value,
          onboardingDate: form.querySelector('#sl-date').value,
          feature: form.querySelector('#sl-feat').value,
          product: form.querySelector('#sl-prod').value,
          usp: form.querySelector('#sl-usp').value,
          featureSupported: form.querySelector('#sl-sup').value,
          ownerId: form.querySelector('#sl-own').value,
          notes: form.querySelector('#sl-notes').value,
        });
        closeModal();
        showToast(`Logged ${item.id} for ${item.client}`);
      });
    },
    'Add Item'
  );
}

function openNewSchoolModal() {
  showModal(
    'Add School (SharePoint Columns)',
    `<div class="drawer-fields">
      <div class="field"><label for="sc-name">School Name</label><input id="sc-name" required placeholder="e.g. DPS Madhapur" /></div>
      <div class="field"><label for="sc-city">City / Area</label><input id="sc-city" placeholder="e.g. Suchitra, Hyderabad" /></div>
      <div class="field"><label for="sc-client">Client Group</label><input id="sc-client" placeholder="e.g. Client Group A" /></div>
      <div class="field"><label for="sc-sales">Salesperson</label><input id="sc-sales" placeholder="e.g. Shreya / Venu / Koushik" /></div>
      <div class="field"><label for="sc-contact">Contact &amp; Phone (local only)</label><input id="sc-contact" placeholder="Stays in your browser" /></div>
      <div class="field"><label for="sc-onb">Onboarded?</label><select id="sc-onb"><option value="YES">YES</option><option value="NO">NO</option></select></div>
      <div class="field"><label for="sc-use">Using it now?</label><select id="sc-use"><option value="No">No</option><option value="Yes">Yes</option><option value="">(Blank)</option></select></div>
      <div class="field"><label for="sc-kt">KT given?</label><select id="sc-kt"><option value="Yes">Yes</option><option value="No">No</option></select></div>
      <div class="field"><label for="sc-fdate">Next follow-up date</label><input id="sc-fdate" type="date" /></div>
      <div class="field"><label for="sc-fby">Follow-up by</label><input id="sc-fby" placeholder="e.g. Shreya" /></div>
      <div class="field field-full"><label for="sc-reason">Main reason if not using</label><input id="sc-reason" placeholder="e.g. Staff find it difficult" /></div>
      <div class="field field-full"><label for="sc-needs">What the school needs</label><input id="sc-needs" placeholder="e.g. Previous fee transactions upload" /></div>
      <div class="field"><label for="sc-health">Health</label><select id="sc-health"><option value="Active">Active</option><option value="Low Usage">Low Usage</option><option value="Onboarding">Onboarding</option><option value="Blocked">Blocked</option></select></div>
      <div class="field"><label for="sc-notes">Remarks</label><input id="sc-notes" placeholder="Current notes…" /></div>
    </div>`,
    (form) => {
      form.querySelector('#sc-name').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const sc = store.addSchool({
          schoolName: form.querySelector('#sc-name').value,
          city: form.querySelector('#sc-city').value,
          client: form.querySelector('#sc-client').value,
          salesperson: form.querySelector('#sc-sales').value,
          contact: form.querySelector('#sc-contact').value,
          onboarded: form.querySelector('#sc-onb').value,
          usingNow: form.querySelector('#sc-use').value,
          ktGiven: form.querySelector('#sc-kt').value,
          nextFollowUpDate: form.querySelector('#sc-fdate').value,
          followUpBy: form.querySelector('#sc-fby').value,
          reasonNotUsing: form.querySelector('#sc-reason').value,
          needs: form.querySelector('#sc-needs').value,
          health: form.querySelector('#sc-health').value,
          notes: form.querySelector('#sc-notes').value,
        });
        closeModal();
        showToast(`Added ${sc.schoolName}`);
      });
    },
    'Add School'
  );
}

function openAddMemberModal() {
  showModal(
    'Add Team Member',
    `<div class="drawer-fields">
      <div class="field field-full"><label for="nm-name">Name</label><input id="nm-name" required placeholder="e.g. Priya Sharma" /></div>
      <div class="field"><label for="nm-role">Role</label><input id="nm-role" placeholder="e.g. Developer / Designer / Sales" value="Developer" /></div>
      <div class="field"><label for="nm-team">Team</label><input id="nm-team" placeholder="e.g. Engineering" value="Engineering" /></div>
      <div class="field field-full"><label for="nm-area">Owned Area</label><input id="nm-area" placeholder="e.g. Driverz backend, Expertz App UI…" /></div>
    </div>`,
    (form) => {
      form.querySelector('#nm-name').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const m = store.addMember({
          name: form.querySelector('#nm-name').value,
          role: form.querySelector('#nm-role').value,
          team: form.querySelector('#nm-team').value,
          area: form.querySelector('#nm-area').value,
        });
        closeModal();
        showToast(`Added ${m.name}`);
      });
    },
    'Add Member'
  );
}

function openDriModal() {
  const state = store.getState();
  const dri = getCurrentDRI(state.driRotation, new Date());
  const scheduleHtml = dri.schedule
    .map(
      (row) => `
        <div class="dri-schedule-row ${row.isCurrent ? 'is-current' : ''}">
          <div>
            <strong>${esc(row.name)}</strong>
            ${row.isCurrent ? '<span class="pill pill-p2" style="margin-left:6px;">This Week</span>' : ''}
            ${row.isOverridden ? `<span style="font-size:11px;color:var(--warn-fg);margin-left:6px;">(normal: ${esc(row.rotatedName)})</span>` : ''}
          </div>
          <span class="due-tag">Week of ${esc(row.weekMonday)}</span>
        </div>
      `
    )
    .join('');

  showModal(
    'DRI Rotation — Directly Responsible Person',
    `<div style="margin-bottom:14px;">
      <p style="margin:0 0 8px;font-size:12.5px;color:var(--ink-secondary);">
        Rotates automatically every Monday (IST). Share the current DRI with Sathwik anytime.
      </p>
      ${scheduleHtml}
    </div>
    <div class="drawer-fields">
      <div class="field field-full">
        <label for="dri-order">Rotation Order (comma-separated developers)</label>
        <input id="dri-order" type="text" required value="${esc(dri.order.join(', '))}" />
      </div>
      <div class="field">
        <label for="dri-anchor">Anchor Monday (index 0)</label>
        <input id="dri-anchor" type="date" required value="${esc(dri.anchorMonday)}" />
      </div>
      <div class="field">
        <label for="dri-override">Override This Week (${esc(dri.weekMonday)})</label>
        <select id="dri-override">
          <option value="" ${!dri.isOverridden ? 'selected' : ''}>Use rotation (${esc(dri.rotatedName)})</option>
          ${dri.order.map((name) => `<option value="${esc(name)}" ${dri.isOverridden && dri.current === name ? 'selected' : ''}>${esc(name)}</option>`).join('')}
        </select>
      </div>
    </div>`,
    (form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const order = form
          .querySelector('#dri-order')
          .value.split(/[,→>]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (order.length === 0) {
          showToast('Add at least one developer name.');
          return;
        }
        const anchorMonday = form.querySelector('#dri-anchor').value || '2026-12-28';
        const overrideName = form.querySelector('#dri-override').value;
        store.updateDriRotation({
          order,
          anchorMonday,
          overrideName,
          overrideWeek: overrideName ? dri.weekMonday : '',
        });
        closeModal();
        showToast('Updated weekly DRI rotation');
      });
    },
    'Save Rotation'
  );
}

function openNewReleaseModal() {
  const state = store.getState();
  showModal(
    'Log Release / Deployment',
    `<div class="drawer-fields">
      <div class="field"><label for="rl-prod">Product</label><select id="rl-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="rl-ver">Version / Tag</label><input id="rl-ver" required placeholder="e.g. v2.4.1" /></div>
      <div class="field"><label for="rl-env">Environment</label><select id="rl-env">${RELEASE_ENVS.map((env) => `<option value="${esc(env)}" ${env === 'Staging' ? 'selected' : ''}>${esc(env)}</option>`).join('')}</select></div>
      <div class="field"><label for="rl-state">State</label><select id="rl-state">${RELEASE_STATES.map((st) => `<option value="${esc(st)}" ${st === 'Merged' ? 'selected' : ''}>${esc(st)}</option>`).join('')}</select></div>
      <div class="field"><label for="rl-closed">Issues Closed</label><input id="rl-closed" placeholder="e.g. TRT-101, TRT-102" /></div>
      <div class="field"><label for="rl-verby">Verified By</label><select id="rl-verby">${state.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="rl-date">Release Date</label><input id="rl-date" type="date" value="${todayISO()}" /></div>
      <div class="field field-full"><label for="rl-notes">Notes</label><textarea id="rl-notes" placeholder="QA summary, rollout caveats, or rollback notes…"></textarea></div>
    </div>`,
    (form) => {
      form.querySelector('#rl-ver').focus();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const rel = store.addRelease({
          product: form.querySelector('#rl-prod').value,
          version: form.querySelector('#rl-ver').value,
          environment: form.querySelector('#rl-env').value,
          state: form.querySelector('#rl-state').value,
          issuesClosed: form.querySelector('#rl-closed').value,
          verifiedBy: form.querySelector('#rl-verby').value,
          releasedAt: form.querySelector('#rl-date').value,
          notes: form.querySelector('#rl-notes').value,
        });
        closeModal();
        showToast(`Logged release ${rel.id} (${rel.version})`);
      });
    },
    'Log Release'
  );
}

function openRecurringModal() {
  const renderContent = () => {
    const state = store.getState();
    const list = Array.isArray(state.recurringTasks) ? state.recurringTasks : [];
    const listHtml =
      list.length === 0
        ? `<div class="empty-state" style="padding:18px 12px;"><strong>No recurring templates yet</strong>Add a daily, weekday, weekly, or monthly routine below.</div>`
        : `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
            ${list
              .map(
                (tpl) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface-2,rgba(15,23,42,0.02));flex-wrap:wrap;">
                  <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="font-size:13px;">${esc(tpl.title)}</strong>
                      <span class="pill-stream">${esc(tpl.product || 'Expertz Web')}</span>
                      <span class="pill pill-${tpl.priority === 'P0' ? 'p0' : 'p1'}" style="font-size:10px;">${esc(tpl.priority || 'P2')}</span>
                    </div>
                    <div style="font-size:11.5px;color:var(--ink-muted);margin-top:3px;">
                      ${esc(tpl.frequency || 'weekdays')}${tpl.dueTime ? ` · ${esc(tpl.dueTime)} IST` : ''} · ${esc(tpl.category || 'QA & Bugs')}${tpl.lastGeneratedDate ? ` · Last run: ${esc(tpl.lastGeneratedDate)}` : ''}
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <label class="checkbox-row" style="margin:0;font-size:12px;">
                      <input type="checkbox" data-rec-toggle="${esc(tpl.id)}" ${tpl.enabled !== false ? 'checked' : ''} />
                      Enabled
                    </label>
                    <button type="button" class="btn btn-ghost btn-sm" data-rec-del="${esc(tpl.id)}" style="color:var(--ink-muted);padding:0 6px;" title="Delete template">&times;</button>
                  </div>
                </div>
              `
              )
              .join('')}
          </div>`;

    const bodyHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
        <p style="margin:0;font-size:12.5px;color:var(--ink-secondary);">Auto-generates routine tasks idempotently for IST today.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-rec-run-now">Run due now</button>
      </div>
      ${listHtml}
      <form id="rec-add-form" style="border-top:1px solid var(--border);padding-top:14px;">
        <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">Add recurring template</div>
        <div class="drawer-fields">
          <div class="field field-full"><label for="rec-title">Title</label><input id="rec-title" required placeholder="e.g. Morning P0 queue audit" /></div>
          <div class="field"><label for="rec-freq">Frequency</label><select id="rec-freq"><option value="weekdays">Weekdays (Mon–Sat)</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></div>
          <div class="field"><label for="rec-time">Due Time (IST)</label><input id="rec-time" type="time" value="10:00" /></div>
          <div class="field"><label for="rec-prod">Product</label><select id="rec-prod">${PRODUCTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select></div>
          <div class="field"><label for="rec-cat">Category</label><select id="rec-cat">${TASK_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>
          <div class="field"><label for="rec-prio">Priority</label><select id="rec-prio"><option value="P0">P0</option><option value="P1">P1</option><option value="P2" selected>P2</option></select></div>
        </div>
        <div style="margin-top:10px;display:flex;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary btn-sm">+ Add Template</button>
        </div>
      </form>
    `;

    showInfoModal('Recurring Tasks', bodyHtml, (root) => {
      root.querySelector('#btn-rec-run-now')?.addEventListener('click', () => {
        const count = store.runRecurringGenerator();
        showToast(count > 0 ? `Generated ${count} due recurring task${count === 1 ? '' : 's'}` : 'All due recurring tasks already generated today');
        renderContent();
      });
      root.querySelectorAll('[data-rec-toggle]').forEach((chk) => {
        chk.addEventListener('change', () => {
          store.updateRecurringTask(chk.dataset.recToggle, { enabled: chk.checked });
          showToast(chk.checked ? 'Recurring template enabled' : 'Recurring template paused');
        });
      });
      root.querySelectorAll('[data-rec-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          store.deleteRecurringTask(btn.dataset.recDel);
          showUndoToast(`Deleted recurring template ${btn.dataset.recDel}`);
          renderContent();
        });
      });
      root.querySelector('#rec-add-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = root.querySelector('#rec-title').value.trim();
        if (!title) return;
        const tpl = store.addRecurringTask({
          title,
          frequency: root.querySelector('#rec-freq').value,
          dueTime: root.querySelector('#rec-time').value,
          product: root.querySelector('#rec-prod').value,
          category: root.querySelector('#rec-cat').value,
          priority: root.querySelector('#rec-prio').value,
        });
        showToast(`Added recurring template ${tpl.id}`);
        renderContent();
      });
    });
  };
  renderContent();
}

function openReportArchiveModal() {
  const archive = Array.isArray(store.getState().reportArchive) ? store.getState().reportArchive : [];
  const bodyHtml =
    archive.length === 0
      ? `<div class="empty-state"><strong>No archived reports yet</strong>Use <em>Close the Day</em> on the Dashboard to snapshot schools and archive your daily Report to Sathwik.</div>`
      : `<div style="display:flex;flex-direction:column;gap:10px;">
          ${archive
            .map((entry, idx) => {
              const dt = entry.createdAt ? `${entry.date} · ${formatISTTime(entry.createdAt)} IST` : entry.date || '';
              const p0Count = Array.isArray(entry.coveredP0Ids) ? entry.coveredP0Ids.length : 0;
              return `
                <div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface-2,rgba(15,23,42,0.02));">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      <strong style="font-size:13px;">${esc(dt)}</strong>
                      <span class="pill-stream">${p0Count} open P0${p0Count === 1 ? '' : 's'}</span>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-copy-archive="${idx}">Copy</button>
                  </div>
                  <details style="margin-top:8px;">
                    <summary style="cursor:pointer;font-size:12px;color:var(--accent-strong,#0F5C6E);font-weight:600;">View report text</summary>
                    <pre style="margin:8px 0 0;padding:10px;border-radius:8px;background:var(--bg,#f8fafc);border:1px solid var(--border);font-family:var(--font-mono);font-size:11.5px;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow:auto;">${esc(entry.text || '')}</pre>
                  </details>
                </div>
              `;
            })
            .join('')}
        </div>`;

  showInfoModal('Daily Report Archive', bodyHtml, (root) => {
    root.querySelectorAll('[data-copy-archive]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const entry = archive[Number(btn.dataset.copyArchive)];
        if (!entry) return;
        const ok = await copyText(entry.text || '');
        showToast(ok ? `Copied report from ${entry.date}` : 'Clipboard unavailable');
      });
    });
  });
}

function downloadISTRemindersICS() {
  const ics = buildISTRemindersICS(new Date());
  downloadFile('turtil-daily-checkpoints-ist.ics', ics, 'text/calendar;charset=utf-8');
  showToast('Downloaded .ics with 9:30, 11:30, 1:30, 4:00 & 6:00 IST reminders');
}

const ctx = {
  get search() { return appState.search; },
  get taskCategory() { return appState.taskCategory; },
  set taskCategory(v) { appState.taskCategory = v; },
  get taskStatus() { return appState.taskStatus; },
  set taskStatus(v) { appState.taskStatus = v; },
  get taskPriority() { return appState.taskPriority; },
  set taskPriority(v) { appState.taskPriority = v; },
  get taskDueOnly() { return appState.taskDueOnly; },
  set taskDueOnly(v) { appState.taskDueOnly = Boolean(v); },
  get showCompletedTasks() { return appState.showCompletedTasks; },
  set showCompletedTasks(v) { appState.showCompletedTasks = v; },
  get excludeContactsCsv() { return appState.excludeContactsCsv; },
  set excludeContactsCsv(v) { appState.excludeContactsCsv = Boolean(v); },
  get depsTeamTab() { return appState.depsTeamTab; },
  set depsTeamTab(v) { appState.depsTeamTab = v; },
  get mapFocusId() { return appState.mapFocusId; },
  set mapFocusId(v) { appState.mapFocusId = v; },

  navigate(view, opts = {}) {
    appState.view = view;
    if (opts.taskPriority) appState.taskPriority = opts.taskPriority;
    if (opts.taskStatus) appState.taskStatus = opts.taskStatus;
    if (opts.taskCategory) appState.taskCategory = opts.taskCategory;
    if (opts.taskDueOnly !== undefined) appState.taskDueOnly = Boolean(opts.taskDueOnly);
    else if (view === 'tasks' && !opts.taskPriority && !opts.taskStatus) appState.taskDueOnly = false;
    closeMobileSidebar();
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    viewRoot.focus({ preventScroll: true });
  },
  rerender() { render(); },
  toast: showToast,
  openDrawer,
  closeDrawer,
  openBulkPasteModal,
  openNewReqModal,
  openNewSalesModal,
  openNewSchoolModal,
  openNewReleaseModal,
  openRecurringModal,
  openReportArchiveModal,
  openAddMemberModal,
  openCalendarModal,
  closeCalendar: closeModal,
  openNewTaskModalForDate(dateStr) {
    openNewTaskModal(dateStr);
  },
  selectCalendarDate(dateStr) {
    appState.calendar.selectedDate = dateStr;
    renderCalendarModal(modalContent, store.getState(), appState.calendar, ctx);
  },
  shiftCalendarMonth(delta) {
    let m = appState.calendar.month + delta;
    let y = appState.calendar.year;
    if (m < 0) { m = 11; y -= 1; }
    else if (m > 11) { m = 0; y += 1; }
    appState.calendar.year = y;
    appState.calendar.month = m;
    renderCalendarModal(modalContent, store.getState(), appState.calendar, ctx);
  },
  goCalendarToday() {
    const now = new Date();
    appState.calendar.year = now.getFullYear();
    appState.calendar.month = now.getMonth();
    appState.calendar.selectedDate = todayISO(now);
    renderCalendarModal(modalContent, store.getState(), appState.calendar, ctx);
  },

  pushTaskFollowUpTomorrow(id) {
    const tomorrow = addDaysISO(todayISO(), 1);
    const updated = store.updateTask(id, { followUpDate: tomorrow });
    if (updated) showToast(`${id} follow-up moved to ${tomorrow}`);
  },
  setTaskStatus(id, status) {
    const t = store.setTaskStatus(id, status);
    if (t) showToast(`${t.id} set to ${t.status}`);
  },
  toggleTaskStatus(id) {
    const t = store.toggleTaskStatus(id);
    if (t) showToast(`${t.id} marked ${t.status}`);
  },
  updateTask(id, patch, opts) { return store.updateTask(id, patch, opts); },
  addTaskLink(taskId, label, url) { return store.addTaskLink(taskId, label, url); },
  removeTaskLink(taskId, idx) { return store.removeTaskLink(taskId, idx); },
  deleteTask(id) {
    if (store.deleteTask(id)) {
      closeDrawer();
      showUndoToast(`Deleted ${id}`);
    }
  },
  addDependency(taskId, blockerId) {
    const res = store.addDependency(taskId, blockerId);
    if (res.ok) showToast(`Linked ${blockerId} -> ${taskId}`);
    return res;
  },
  removeDependency(taskId, blockerId) {
    if (store.removeDependency(taskId, blockerId)) showUndoToast(`Removed ${blockerId}`);
  },
  setExternalBlocker(taskId, obj) {
    store.setExternalBlocker(taskId, obj);
    if (obj) showToast(`Flagged external blocker on ${taskId}`);
    else showUndoToast(`Cleared blocker on ${taskId}`);
  },
  toggleCheckpoint(cpId) { store.toggleCheckpoint(cpId); },

  setReqStatus(id, status) {
    const valid = status === 'Done' || status === 'In Progress' ? status : 'Not Done';
    store.updateRequirement(id, { status: valid });
    showToast(`${id} set to ${valid}`);
  },
  toggleReqStatus(id) {
    const r = store.getState().requirements.find((x) => x.id === id);
    if (!r) return;
    const next = isDone(r) ? 'Not Done' : 'Done';
    store.updateRequirement(id, { status: next });
    showToast(`${id} marked ${next}`);
  },
  toggleReqField(id, field) {
    const r = store.getState().requirements.find((x) => x.id === id);
    if (!r) return;
    store.updateRequirement(id, { [field]: !r[field] });
  },
  updateReqField(id, patch, opts) { return store.updateRequirement(id, patch, opts); },
  updateReqPriority(id, value) {
    store.updateRequirement(id, { priorityStatus: value.trim() || 'Pending' });
    showToast(`Updated priority for ${id}`);
  },
  deleteReq(id) {
    store.deleteRequirement(id);
    showUndoToast(`Deleted ${id}`);
  },

  updateSalesSupport(id, val) {
    store.updateSalesItem(id, { featureSupported: val });
    showToast(val === 'Yes' ? 'Blocker cleared' : `Flagged ${id} as unsupported`);
  },
  setSalesStatus(id, status) {
    const valid = status === 'Done' || status === 'In Progress' ? status : 'Not Done';
    store.updateSalesItem(id, { status: valid });
    showToast(`${id} set to ${valid}`);
  },
  toggleSalesStatus(id) {
    const s = store.getState().salesItems.find((x) => x.id === id);
    if (!s) return;
    store.updateSalesItem(id, { status: isDone(s) ? 'Not Done' : 'Done' });
  },
  promoteSalesToP0(id) {
    const task = store.promoteSalesToP0(id);
    if (task) showToast(`Created P0 ${task.id} with 2h SLA timer`);
  },
  deleteSales(id) {
    store.deleteSalesItem(id);
    showUndoToast(`Deleted ${id}`);
  },

  updateSchool(id, patch, opts) { return store.updateSchool(id, patch, opts); },
  markSchoolCheckedToday(id) {
    store.markSchoolCheckedToday(id);
    showToast(`Marked ${id} checked today`);
  },
  setSchoolStatus(id, status) {
    const s = store.getState().schools.find((x) => x.id === id);
    if (!s) return;
    const valid = status === 'Done' || status === 'In Progress' ? status : 'Not Done';
    store.updateSchool(id, { status: valid });
    showToast(`${s.schoolName} set to ${valid}`);
  },
  toggleSchoolStatus(id) {
    const s = store.getState().schools.find((x) => x.id === id);
    if (!s) return;
    const next = isDone(s) ? 'Not Done' : 'Done';
    store.updateSchool(id, { status: next });
    showToast(`${s.schoolName} marked ${next}`);
  },
  toggleSchoolApp(id, app) { store.toggleSchoolApp(id, app); },
  toggleSchoolUsp(id, usp) { store.toggleSchoolUsp(id, usp); },
  deleteSchool(id) {
    store.deleteSchool(id);
    showUndoToast(`Removed ${id}`);
  },
  async copySchoolFollowup() {
    const ok = await copyText(buildSchoolFollowupMessage(store.getState().schools, todayISO()));
    showToast(ok ? 'Copied @Shreya @Koushik @Venu Teams follow-up' : 'Clipboard unavailable');
  },

  updateRelease(id, patch, opts) { return store.updateRelease(id, patch, opts); },
  deleteRelease(id) {
    store.deleteRelease(id);
    showUndoToast(`Deleted ${id}`);
  },

  updateMember(id, patch, opts) {
    const updated = store.updateMember(id, patch, opts);
    if (!opts?.silent) showToast('Updated team member');
    return updated;
  },

  async copyP0Escalation(taskId) {
    const state = store.getState();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const timerOpts = {
      officeHoursOnly: Boolean(state.settings?.officeHoursSla),
      driRotation: state.driRotation,
    };
    const ok = await copyText(buildP0EscalationText(task, state.members, Date.now(), timerOpts));
    if (ok && task.priority === 'P0') {
      store.updateTask(taskId, {
        reportedToSathwik: true,
        reportedToSathwikAt: new Date().toISOString(),
      });
    }
    showToast(ok ? `Copied Report to Sathwik for ${taskId}` : 'Clipboard unavailable');
  },
  async copySathwikReport() {
    const ok = await copyText(buildSathwikDailyReport(store.getState(), new Date()));
    showToast(ok ? 'Copied full daily Report to Sathwik' : 'Clipboard unavailable');
  },
  async closeTheDay() {
    store.snapshotAllSchoolsToday();
    const text = buildSathwikDailyReport(store.getState(), new Date());
    store.archiveReport(text);
    const ok = await copyText(text);
    showToast(
      ok
        ? 'Day closed — snapshotted schools, archived & copied Report to Sathwik'
        : 'Day closed & archived report (clipboard unavailable)'
    );
  },
  async copyWaitingOnNudge(waitingOnId) {
    const groups = buildWaitingOnGroups(store.getState(), new Date());
    const group = groups.find((g) => g.waitingOnId === waitingOnId);
    if (!group) return;
    const lines = [
      `Hi @${group.waitingOnName} — quick follow-up on open items waiting for your input:`,
      ...group.entries.map((entry, idx) => {
        const title = entry.item.title || entry.item.id;
        return `${idx + 1}. **${entry.item.id}: ${title}** (waiting ${entry.chase.daysWaiting}d, asked ${entry.chase.askedAt})`;
      }),
      `Could you please share an update or ETA?`,
    ];
    const ok = await copyText(lines.join('\n'));
    showToast(ok ? `Copied follow-up nudge for ${group.waitingOnName}` : 'Clipboard unavailable');
  },
  toggleOfficeHoursSla(enabled) {
    store.updateSettings({ officeHoursSla: Boolean(enabled) });
    showToast(
      enabled
        ? 'P0 SLA now pauses outside 10:00 AM–7:30 PM IST (Mon–Sat)'
        : 'P0 SLA set to 24x7 clock'
    );
  },
  async toggleBrowserNotifications(enabled) {
    if (enabled) {
      if (typeof Notification === 'undefined') {
        store.updateSettings({ browserNotifications: false });
        showToast('Browser notifications are not supported here');
        return;
      }
      if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          store.updateSettings({ browserNotifications: false });
          showToast('Notification permission denied');
          return;
        }
      } else if (Notification.permission === 'denied') {
        store.updateSettings({ browserNotifications: false });
        showToast('Notifications blocked in browser settings');
        return;
      }
    }
    store.updateSettings({ browserNotifications: Boolean(enabled) });
    showToast(enabled ? 'Browser checkpoint & P0 SLA alerts enabled' : 'Browser notifications disabled');
  },
  async copyTeamsTag(reqId) {
    const r = store.getState().requirements.find((x) => x.id === reqId);
    if (!r) return;
    const ok = await copyText(buildTeamsTagMessage(r));
    if (ok) {
      showToast(`Copied @Kumar @Ananya Teams message for ${reqId}`);
    } else {
      showToast('Clipboard unavailable');
    }
  },
  openDriModal,
  async copyDriForSathwik() {
    const state = store.getState();
    const dri = getCurrentDRI(state.driRotation, new Date());
    const ok = await copyText(buildDRIReportText(state.driRotation, new Date()));
    showToast(ok ? `Copied DRI (${dri.current}) update for Sathwik` : 'Clipboard unavailable');
  },
  async copyMorningBrief() {
    const ok = await copyText(buildMorningBriefing(store.getState(), new Date()));
    showToast(ok ? 'Copied 9:30 AM morning check-in briefing' : 'Clipboard unavailable');
  },
};

function render() {
  const state = store.getState();
  updateChrome(state);

  if (appState.view === 'dashboard') renderDashboard(viewRoot, state, ctx);
  else if (appState.view === 'tasks') renderTurtilTasks(viewRoot, state, ctx);
  else if (appState.view === 'requirements') renderRequirementsView(viewRoot, state, ctx);
  else if (appState.view === 'sales') renderSalesView(viewRoot, state, ctx);
  else if (appState.view === 'usage') renderUsageView(viewRoot, state, ctx);
  else if (appState.view === 'releases') renderReleasesView(viewRoot, state, ctx);
  else if (appState.view === 'map') renderDepsAndTeam(viewRoot, state, ctx);

  if (appState.drawerTaskId) {
    if (state.tasks.some((t) => t.id === appState.drawerTaskId)) {
      renderTaskDrawer(drawerEl, state, appState.drawerTaskId, ctx);
    } else {
      closeDrawer();
    }
  }

  if (appState.calendar.open) {
    renderCalendarModal(modalContent, state, appState.calendar, ctx);
  }
}

document.querySelectorAll('.nav-item').forEach((btn) =>
  btn.addEventListener('click', () => ctx.navigate(btn.dataset.view))
);
document.getElementById('btn-mobile-menu').addEventListener('click', () => {
  const open = sidebar.classList.toggle('is-open');
  sidebarBackdrop.hidden = !open;
});
sidebarBackdrop.addEventListener('click', closeMobileSidebar);
drawerBackdrop.addEventListener('click', closeDrawer);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});

function handleSearchInput(value, sourceEl) {
  appState.search = value;
  if (sourceEl !== searchInput && searchInput) searchInput.value = value;
  if (mobileSearchInput && sourceEl !== mobileSearchInput) mobileSearchInput.value = value;
  render();
}
searchInput.addEventListener('input', (e) => handleSearchInput(e.target.value, searchInput));
if (mobileSearchInput) {
  mobileSearchInput.addEventListener('input', (e) => handleSearchInput(e.target.value, mobileSearchInput));
}

viewRoot.addEventListener('focusout', () => {
  if (pendingRemoteState) {
    setTimeout(flushPendingRemote, 150);
  }
});

document.getElementById('btn-new-task').addEventListener('click', () => openNewTaskModal());
document.getElementById('btn-open-calendar').addEventListener('click', () => openCalendarModal());
document.getElementById('btn-report-sathwik').addEventListener('click', () => ctx.copySathwikReport());
document.getElementById('btn-download-ics').addEventListener('click', downloadISTRemindersICS);

document.getElementById('btn-export-json').addEventListener('click', downloadWorkspaceBackup);
const importInput = document.getElementById('import-file-input');
document.getElementById('btn-import-json').addEventListener('click', () => {
  importInput.value = '';
  importInput.click();
});
importInput.addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    store.importJSON(await f.text());
    closeDrawer();
    showUndoToast(`Imported ${f.name}`);
  } catch (err) {
    showToast(`Import failed: ${err.message}`);
  }
});
document.getElementById('btn-reset-demo').addEventListener('click', () => {
  store.resetDemo();
  closeDrawer();
  showUndoToast('Reset to Turtil sample data');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    const trapRoot = !modalBackdrop.hidden ? modalContent : appState.drawerTaskId ? drawerEl : null;
    if (trapRoot) {
      const focusable = getFocusableElements(trapRoot);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !trapRoot.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !trapRoot.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
  }

  const tag = document.activeElement?.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (e.key === 'Escape') {
    if (!modalBackdrop.hidden) closeModal();
    else if (appState.drawerTaskId) closeDrawer();
    else closeMobileSidebar();
    return;
  }
  if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') {
    e.preventDefault();
    if (searchInput.offsetParent === null && mobileSearchInput) {
      if (!sidebar.classList.contains('is-open')) {
        sidebar.classList.add('is-open');
        sidebarBackdrop.hidden = false;
      }
      mobileSearchInput.focus();
    } else {
      searchInput.focus();
    }
  }
  else if (e.key.toLowerCase() === 'n') { e.preventDefault(); openNewTaskModal(); }
  else if (e.key.toLowerCase() === 'c') { e.preventDefault(); openCalendarModal(); }
  else if (e.key.toLowerCase() === 's') { e.preventDefault(); ctx.copySathwikReport(); }
});

const cloudDot = document.getElementById('cloud-status-dot');
const cloudText = document.getElementById('cloud-status-text');
const cloudBtn = document.getElementById('btn-cloud-auth');
const cloudErr = document.getElementById('cloud-error-msg');

function updateCloudUI(meta) {
  const { status, message, email, dirty, rev } = meta || {};
  cloudMeta = {
    status: status || 'signed_out',
    message: message || '',
    email: email || '',
    dirty: Boolean(dirty),
    rev: Number(rev) || 0,
  };
  cloudDot.className = 'dot-live';
  if (cloudMeta.status === 'signed_out') {
    cloudDot.classList.add('dot-local');
    cloudText.textContent = 'Local only — sign in to sync';
    cloudBtn.textContent = 'Sign in with Google';
    cloudBtn.disabled = false;
  } else if (cloudMeta.status === 'connecting') {
    cloudDot.classList.add('dot-syncing');
    cloudText.textContent = 'Connecting to Firebase…';
    cloudBtn.textContent = 'Connecting…';
    cloudBtn.disabled = true;
  } else if (cloudMeta.status === 'syncing') {
    cloudDot.classList.add('dot-syncing');
    cloudText.textContent = 'Saving to cloud…';
    cloudBtn.textContent = 'Sign out';
    cloudBtn.disabled = false;
  } else if (cloudMeta.status === 'synced') {
    cloudDot.classList.add('dot-synced');
    const shortEmail = cloudMeta.email ? cloudMeta.email.split('@')[0] : 'Synced';
    cloudText.textContent = `Synced · ${shortEmail}`;
    cloudText.title = cloudMeta.email || 'Synced with Firestore';
    cloudBtn.textContent = 'Sign out';
    cloudBtn.disabled = false;
  } else if (cloudMeta.status === 'conflict') {
    cloudDot.classList.add('dot-error');
    cloudText.textContent = 'Sync conflict — action needed';
    cloudBtn.textContent = cloudMeta.email ? 'Sign out' : 'Retry Sign In';
    cloudBtn.disabled = false;
  } else {
    cloudDot.classList.add('dot-error');
    cloudText.textContent = cloudMeta.email ? `Sync paused (${cloudMeta.email.split('@')[0]})` : 'Sync error';
    cloudBtn.textContent = cloudMeta.email ? 'Sign out' : 'Retry Sign In';
    cloudBtn.disabled = false;
  }

  if (cloudMeta.message) {
    cloudErr.textContent = cloudMeta.message;
    cloudErr.hidden = false;
  } else {
    cloudErr.hidden = true;
    cloudErr.textContent = '';
  }

  renderSyncBanner();
}

cloudBtn.addEventListener('click', () => {
  if (cloud.user) cloud.signOut();
  else cloud.signIn();
});

store.subscribe(render);
store.onLocalChange((nextState) => cloud.scheduleSave(nextState));

cloud.init({
  onStatus: updateCloudUI,
  onRemoteState: (remoteState, meta) => {
    if (!meta?.initial && isUserEditing()) {
      pendingRemoteState = remoteState;
      renderSyncBanner();
      showToast('Updated from another device — will apply when you finish editing');
    } else {
      pendingRemoteState = null;
      store.applyRemoteState(remoteState);
      renderSyncBanner();
    }
  },
  getLocalState: () => store.getState(),
});

store.runRecurringGenerator();
render();
setInterval(updateLiveTimers, 1000);

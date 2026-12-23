import { store } from './store.js';
import { cloud } from './cloud.js';
import {
  PRODUCTS,
  USP_OPTIONS,
  TASK_CATEGORIES,
  DAILY_CHECKPOINTS,
  getISTMinutesNow,
  getP0TimerState,
  getTaskFollowUpState,
  getRequirementFlags,
  buildP0EscalationText,
  buildSathwikDailyReport,
  buildTeamsTagMessage,
  buildMorningBriefing,
  buildSchoolFollowupMessage,
  addDaysISO,
  todayISO,
} from './turtil-rules.js';
import { esc, copyText, downloadFile } from './ui.js';
import { renderDashboard } from './views/dashboard.js';
import { renderTurtilTasks } from './views/turtil-tasks.js';
import { renderRequirementsView } from './views/requirements.js';
import { renderSalesView } from './views/sales.js';
import { renderUsageView } from './views/usage.js';
import { renderAttendanceView } from './views/attendance.js';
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
  attendance: {
    title: 'Attendance Log',
    subtitle: 'Daily check-in & check-out against 10:00 AM – 7:30 PM IST office hours',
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
  attendanceMonth: getISTMinutesNow().dateKey.slice(0, 7),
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
const p0Banner = document.getElementById('p0-banner');
const drawerEl = document.getElementById('task-drawer');
const drawerBackdrop = document.getElementById('drawer-backdrop');
const modalBackdrop = document.getElementById('modal-backdrop');
const modalContent = document.getElementById('modal-content');
const toastRegion = document.getElementById('toast-region');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const searchInput = document.getElementById('global-search');

let toastTimer = null;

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

function renderP0Banner(state) {
  const nowMs = Date.now();
  const openP0s = state.tasks.filter((t) => t.priority === 'P0' && t.status !== 'Done');
  if (openP0s.length === 0) {
    p0Banner.hidden = true;
    p0Banner.innerHTML = '';
    return;
  }

  p0Banner.hidden = false;
  p0Banner.innerHTML = openP0s
    .map((t) => {
      const timer = getP0TimerState(t, nowMs);
      return `
        <div class="p0-banner-row is-${timer.level}">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;">
            <span class="pill pill-p0">P0</span>
            <span class="p0-timer-pill is-${timer.level}" data-live-timer="${esc(t.id)}">${esc(timer.shortTimer)} &middot; ${esc(timer.label)}</span>
            <button type="button" class="task-title-btn" data-banner-open="${esc(t.id)}" style="font-size:13px;">${esc(t.id)}: ${esc(t.title)}</button>
            <span class="pill-stream">${esc(t.product)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="btn ${timer.shouldEscalate ? 'btn-danger' : 'btn-secondary'} btn-sm" data-banner-escalate="${esc(t.id)}">
              ${timer.shouldEscalate ? 'Escalate to Sathwik' : 'Report P0'}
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

function updateLiveTimers() {
  const state = store.getState();
  const now = new Date();
  const nowMs = now.getTime();
  const ist = getISTMinutesNow(now);
  const clockEl = document.getElementById('sidebar-ist-clock');
  if (clockEl) clockEl.textContent = `IST ${ist.label}`;

  document.querySelectorAll('[data-live-timer]').forEach((el) => {
    const taskId = el.dataset.liveTimer;
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const timer = getP0TimerState(task, nowMs);
    if (!timer) return;
    const inTable = el.closest('.data-table');
    el.textContent = inTable ? timer.shortTimer : `${timer.shortTimer} · ${timer.label}`;
    el.className = `p0-timer-pill is-${timer.level}`;
  });
}

function updateChrome(state) {
  const nowMs = Date.now();
  const today = todayISO();

  const openP0s = state.tasks.filter((t) => t.priority === 'P0' && t.status !== 'Done').length;
  const reqActions = state.requirements.filter(
    (r) => r.status !== 'Done' && getRequirementFlags(r).length > 0
  ).length;
  const salesBlockers = state.salesItems.filter(
    (s) => s.status !== 'Done' && s.onboardingDate && s.featureSupported !== 'Yes'
  ).length;
  const staleSchools = state.schools.filter((s) => s.lastUpdated !== today).length;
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

  renderP0Banner(state);
  const ist = getISTMinutesNow(new Date(nowMs));
  const clockEl = document.getElementById('sidebar-ist-clock');
  if (clockEl) clockEl.textContent = `IST ${ist.label}`;
}

function closeMobileSidebar() {
  sidebar.classList.remove('is-open');
  sidebarBackdrop.hidden = true;
}

function openDrawer(taskId) {
  appState.drawerTaskId = taskId;
  drawerBackdrop.hidden = false;
  drawerEl.classList.add('is-open');
  drawerEl.setAttribute('aria-hidden', 'false');
  renderTaskDrawer(drawerEl, store.getState(), taskId, ctx);
}

function closeDrawer() {
  appState.drawerTaskId = null;
  drawerEl.classList.remove('is-open');
  drawerEl.setAttribute('aria-hidden', 'true');
  drawerBackdrop.hidden = true;
}

function closeModal() {
  appState.calendar.open = false;
  modalContent.classList.remove('modal-calendar');
  modalBackdrop.hidden = true;
  modalContent.innerHTML = '';
}

function openCalendarModal(presetDate = null) {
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
}

function showModal(title, bodyHtml, onBind, submitLabel = 'Save') {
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

function openAttendanceModal() {
  const ist = getISTMinutesNow();
  showModal(
    'Log Attendance Day',
    `<div class="drawer-fields">
      <div class="field"><label for="at-date">Date</label><input id="at-date" type="date" required value="${ist.dateKey}" /></div>
      <div class="field"><label for="at-mode">Mode</label><select id="at-mode"><option value="Office">Office</option><option value="WFH">WFH</option><option value="Leave">Leave / Off</option></select></div>
      <div class="field"><label for="at-in">Check-In Time</label><input id="at-in" type="time" value="10:00" /></div>
      <div class="field"><label for="at-out">Check-Out Time</label><input id="at-out" type="time" value="19:30" /></div>
      <div class="field field-full"><label for="at-notes">Notes</label><input id="at-notes" placeholder="e.g. Client visit, half day…" /></div>
    </div>`,
    (form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const date = form.querySelector('#at-date').value;
        if (!date) return;
        store.upsertAttendance(date, {
          mode: form.querySelector('#at-mode').value,
          checkIn: form.querySelector('#at-in').value,
          checkOut: form.querySelector('#at-out').value,
          notes: form.querySelector('#at-notes').value.trim(),
        });
        closeModal();
        showToast(`Saved attendance for ${date}`);
      });
    },
    'Save Attendance'
  );
}

function downloadISTRemindersICS() {
  const today = todayISO().replace(/-/g, '');
  const events = DAILY_CHECKPOINTS.map((cp) => {
    const [hh, mm] = cp.time.split(':');
    const start = `${today}T${hh}${mm}00`;
    const endMin = Number(mm) + 15;
    const endH = String(Number(hh) + Math.floor(endMin / 60)).padStart(2, '0');
    const endM = String(endMin % 60).padStart(2, '0');
    const end = `${today}T${endH}${endM}00`;
    return [
      'BEGIN:VEVENT',
      `UID:${cp.id}-turtil@pm-task-hub`,
      `DTSTART;TZID=Asia/Kolkata:${start}`,
      `DTEND;TZID=Asia/Kolkata:${end}`,
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA',
      `SUMMARY:Turtil ${cp.label} — ${cp.phase}`,
      `DESCRIPTION:${cp.title.replace(/,/g, '\\,')} — https://yalamudivyas.github.io/pm-task-hub/`,
      'BEGIN:VALARM',
      'TRIGGER:-PT5M',
      'ACTION:DISPLAY',
      `DESCRIPTION:Turtil ${cp.label} Check-in`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Turtil Ops Hub//Vyas Y//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-TIMEZONE:Asia/Kolkata',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');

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
  get attendanceMonth() { return appState.attendanceMonth; },
  set attendanceMonth(v) { appState.attendanceMonth = v; },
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
  updateTask(id, patch) { store.updateTask(id, patch); },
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
    const next = r.status === 'Done' ? 'Not Done' : 'Done';
    store.updateRequirement(id, { status: next });
    showToast(`${id} marked ${next}`);
  },
  toggleReqField(id, field) {
    const r = store.getState().requirements.find((x) => x.id === id);
    if (!r) return;
    store.updateRequirement(id, { [field]: !r[field] });
  },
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
    store.updateSalesItem(id, { status: s.status === 'Done' ? 'Not Done' : 'Done' });
  },
  promoteSalesToP0(id) {
    const task = store.promoteSalesToP0(id);
    if (task) showToast(`Created P0 ${task.id} with 2h SLA timer`);
  },
  deleteSales(id) {
    store.deleteSalesItem(id);
    showUndoToast(`Deleted ${id}`);
  },

  updateSchool(id, patch) { store.updateSchool(id, patch); },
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
    const next = s.status === 'Done' ? 'Not Done' : 'Done';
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

  updateMember(id, patch) {
    store.updateMember(id, patch);
    showToast('Updated team member');
  },

  async copyP0Escalation(taskId) {
    const state = store.getState();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const ok = await copyText(buildP0EscalationText(task, state.members, Date.now()));
    showToast(ok ? `Copied Report to Sathwik for ${taskId}` : 'Clipboard unavailable');
  },
  async copySathwikReport() {
    const ok = await copyText(buildSathwikDailyReport(store.getState(), new Date()));
    showToast(ok ? 'Copied full daily Report to Sathwik' : 'Clipboard unavailable');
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
  openAttendanceModal,
  checkInToday() {
    const ist = getISTMinutesNow();
    store.upsertAttendance(ist.dateKey, { checkIn: ist.hhmm });
    showToast(`Checked in at ${ist.label} IST`);
  },
  checkOutToday() {
    const ist = getISTMinutesNow();
    store.upsertAttendance(ist.dateKey, { checkOut: ist.hhmm });
    showToast(`Checked out at ${ist.label} IST`);
  },
  updateAttendance(dateStr, patch) {
    store.upsertAttendance(dateStr, patch);
  },
  deleteAttendance(dateStr) {
    store.deleteAttendance(dateStr);
    showUndoToast(`Removed attendance ${dateStr}`);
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
  else if (appState.view === 'attendance') renderAttendanceView(viewRoot, state, ctx);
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
searchInput.addEventListener('input', (e) => {
  appState.search = e.target.value;
  render();
});

document.getElementById('btn-new-task').addEventListener('click', () => openNewTaskModal());
document.getElementById('btn-open-calendar').addEventListener('click', () => openCalendarModal());
document.getElementById('btn-report-sathwik').addEventListener('click', () => ctx.copySathwikReport());
document.getElementById('btn-download-ics').addEventListener('click', downloadISTRemindersICS);

document.getElementById('btn-export-json').addEventListener('click', () => {
  downloadFile(`turtil-ops-hub-${todayISO()}.json`, store.exportJSON(), 'application/json');
  showToast('Exported workspace JSON backup');
});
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
  const tag = document.activeElement?.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (e.key === 'Escape') {
    if (!modalBackdrop.hidden) closeModal();
    else if (appState.drawerTaskId) closeDrawer();
    else closeMobileSidebar();
    return;
  }
  if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
  else if (e.key.toLowerCase() === 'n') { e.preventDefault(); openNewTaskModal(); }
  else if (e.key.toLowerCase() === 'c') { e.preventDefault(); openCalendarModal(); }
  else if (e.key.toLowerCase() === 's') { e.preventDefault(); ctx.copySathwikReport(); }
});

const cloudDot = document.getElementById('cloud-status-dot');
const cloudText = document.getElementById('cloud-status-text');
const cloudBtn = document.getElementById('btn-cloud-auth');
const cloudErr = document.getElementById('cloud-error-msg');

function updateCloudUI({ status, message, email }) {
  cloudDot.className = 'dot-live';
  if (status === 'signed_out') {
    cloudDot.classList.add('dot-local');
    cloudText.textContent = 'Local only — sign in to sync';
    cloudBtn.textContent = 'Sign in with Google';
    cloudBtn.disabled = false;
  } else if (status === 'connecting') {
    cloudDot.classList.add('dot-syncing');
    cloudText.textContent = 'Connecting to Firebase…';
    cloudBtn.textContent = 'Connecting…';
    cloudBtn.disabled = true;
  } else if (status === 'syncing') {
    cloudDot.classList.add('dot-syncing');
    cloudText.textContent = 'Saving to cloud…';
    cloudBtn.textContent = 'Sign out';
    cloudBtn.disabled = false;
  } else if (status === 'synced') {
    cloudDot.classList.add('dot-synced');
    const shortEmail = email ? email.split('@')[0] : 'Synced';
    cloudText.textContent = `Synced · ${shortEmail}`;
    cloudText.title = email || 'Synced with Firestore';
    cloudBtn.textContent = 'Sign out';
    cloudBtn.disabled = false;
  } else {
    cloudDot.classList.add('dot-error');
    cloudText.textContent = email ? `Sync paused (${email.split('@')[0]})` : 'Sync error';
    cloudBtn.textContent = email ? 'Sign out' : 'Retry Sign In';
    cloudBtn.disabled = false;
  }

  if (message) {
    cloudErr.textContent = message;
    cloudErr.hidden = false;
  } else {
    cloudErr.hidden = true;
    cloudErr.textContent = '';
  }
}

cloudBtn.addEventListener('click', () => {
  if (cloud.user) cloud.signOut();
  else cloud.signIn();
});

store.subscribe(render);
store.onLocalChange((nextState) => cloud.scheduleSave(nextState));

cloud.init({
  onStatus: updateCloudUI,
  onRemoteState: (remoteState) => store.applyRemoteState(remoteState),
  getLocalState: () => store.getState(),
});

render();
setInterval(updateLiveTimers, 1000);

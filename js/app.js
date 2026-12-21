import { store } from './store.js';
import {
  analyzeGraph,
  calculateTeamWorkload,
  buildCoordinationDigest,
  buildNudgeMessage,
  daysUntil,
} from './graph.js';
import { esc, copyText, PRIORITY_LABELS, STATUS_LABELS } from './ui.js';
import { renderOverview } from './views/overview.js';
import { renderDepMap } from './views/dep-map.js';
import { renderTasksView } from './views/tasks.js';
import { renderTeamView } from './views/team.js';
import { renderHandoffsView } from './views/handoffs.js';
import { renderTaskDrawer } from './drawer.js';

const VIEW_META = {
  overview: {
    title: 'Coordination Overview',
    subtitle: "What's blocked, who's overloaded, and what needs handoff",
  },
  map: {
    title: 'Dependency Map',
    subtitle: 'Trace upstream blockers and downstream unlock impact',
  },
  tasks: {
    title: 'Blockers & Tasks',
    subtitle: 'Prioritize by unlock impact and clear waiting dependencies',
  },
  team: {
    title: 'Team Workload',
    subtitle: 'Balance capacity hours and drag tasks to reassign ownership',
  },
  handoffs: {
    title: 'Handoffs',
    subtitle: 'Structured context packets, watchouts, and acceptance tracking',
  },
};

const appState = {
  view: 'overview',
  search: '',
  taskGate: 'all',
  taskOwner: 'all',
  taskSort: 'impact',
  mapStream: 'All',
  mapZoom: 1,
  mapHideDone: false,
  mapFocusId: null,
  handoffFilter: 'all',
  drawerTaskId: null,
};

const viewRoot = document.getElementById('view-root');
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

function updateChrome(state) {
  const meta = analyzeGraph(state.tasks);
  const workloads = calculateTeamWorkload(state.members, state.tasks, meta);

  document.getElementById('sidebar-project-name').textContent = state.project.name;
  const launchDelta = daysUntil(state.project.targetLaunch);
  document.getElementById('sidebar-project-meta').textContent =
    launchDelta === null
      ? `${state.tasks.length} tasks tracked`
      : launchDelta > 0
      ? `Target launch in ${launchDelta}d`
      : launchDelta === 0
      ? 'Target launch today'
      : `Launch ${Math.abs(launchDelta)}d overdue`;

  const blockedCount = state.tasks.filter((t) => {
    const g = meta.get(t.id)?.gateState;
    return g === 'blocked' || g === 'at_risk';
  }).length;
  const overloadedCount = workloads.filter((w) => w.loadStatus === 'overloaded').length;
  const openHandoffsCount = state.handoffs.filter((h) => h.status !== 'accepted').length;

  const badgeBlocked = document.getElementById('nav-badge-blocked');
  badgeBlocked.textContent = blockedCount;
  badgeBlocked.hidden = blockedCount === 0;

  const badgeOver = document.getElementById('nav-badge-overloaded');
  badgeOver.textContent = overloadedCount;
  badgeOver.hidden = overloadedCount === 0;

  const badgeHo = document.getElementById('nav-badge-handoffs');
  badgeHo.textContent = openHandoffsCount;
  badgeHo.hidden = openHandoffsCount === 0;

  const vm = VIEW_META[appState.view] || VIEW_META.overview;
  document.getElementById('page-title').textContent = vm.title;
  document.getElementById('page-subtitle').textContent = vm.subtitle;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === appState.view);
  });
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
  modalBackdrop.hidden = true;
  modalContent.innerHTML = '';
}

function openNewTaskModal() {
  const state = store.getState();
  const workstreams = [...new Set([...state.tasks.map((t) => t.workstream), 'Platform', 'Design', 'Web', 'Quality', 'Operations'])];
  const defaultDue = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

  modalContent.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title" style="font-size:17px;">New Task</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close modal">&times;</button>
    </div>
    <form id="new-task-form">
      <div class="modal-body">
        <div class="drawer-fields">
          <div class="field field-full">
            <label for="nt-title">Task Title</label>
            <input id="nt-title" type="text" required placeholder="e.g. Configure payment retry alerts" autofocus />
          </div>
          <div class="field">
            <label for="nt-owner">Owner</label>
            <select id="nt-owner">
              ${state.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.role)})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="nt-stream">Workstream</label>
            <select id="nt-stream">
              ${workstreams.map((ws) => `<option value="${esc(ws)}">${esc(ws)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="nt-priority">Priority</label>
            <select id="nt-priority">
              ${Object.entries(PRIORITY_LABELS).map(([k, v]) => `<option value="${k}" ${k === 'high' ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="nt-status">Initial Status</label>
            <select id="nt-status">
              ${Object.entries(STATUS_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="nt-effort">Effort (hours)</label>
            <input id="nt-effort" type="number" min="1" max="120" value="8" />
          </div>
          <div class="field">
            <label for="nt-due">Due Date</label>
            <input id="nt-due" type="date" value="${defaultDue}" />
          </div>
          <div class="field field-full">
            <label for="nt-blocked-by">Waiting on (optional)</label>
            <select id="nt-blocked-by">
              <option value="">None — ready to start immediately</option>
              ${state.tasks
                .filter((t) => t.status !== 'done')
                .map((t) => `<option value="${esc(t.id)}">${esc(t.id)} — ${esc(t.title)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field field-full">
            <label for="nt-notes">Notes</label>
            <textarea id="nt-notes" placeholder="Scope, acceptance criteria, or key links…"></textarea>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Create Task</button>
      </div>
    </form>
  `;

  modalBackdrop.hidden = false;
  modalContent.querySelector('#modal-close').addEventListener('click', closeModal);
  modalContent.querySelector('#modal-cancel').addEventListener('click', closeModal);
  modalContent.querySelector('#nt-title').focus();

  modalContent.querySelector('#new-task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = modalContent.querySelector('#nt-title').value.trim();
    if (!title) return;
    const depId = modalContent.querySelector('#nt-blocked-by').value;
    const created = store.addTask({
      title,
      assigneeId: modalContent.querySelector('#nt-owner').value,
      workstream: modalContent.querySelector('#nt-stream').value,
      priority: modalContent.querySelector('#nt-priority').value,
      status: modalContent.querySelector('#nt-status').value,
      effortHours: Number(modalContent.querySelector('#nt-effort').value) || 8,
      dueDate: modalContent.querySelector('#nt-due').value,
      blockedBy: depId ? [depId] : [],
      notes: modalContent.querySelector('#nt-notes').value,
    });
    closeModal();
    showToast(`Created ${created.id}: ${created.title}`);
  });
}

function openHandoffModal(presetTaskId = null) {
  const state = store.getState();
  const initialTask = state.tasks.find((t) => t.id === presetTaskId) || state.tasks.find((t) => t.status !== 'done') || state.tasks[0];
  if (!initialTask) {
    showToast('Create a task before logging a handoff.');
    return;
  }

  const defaultFrom = initialTask.assigneeId || state.members[0]?.id;
  const defaultTo = state.members.find((m) => m.id !== defaultFrom)?.id || defaultFrom;

  modalContent.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title" style="font-size:17px;">Log Handoff Note</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close modal">&times;</button>
    </div>
    <form id="new-handoff-form">
      <div class="modal-body">
        <div class="drawer-fields">
          <div class="field field-full">
            <label for="ho-task">Task</label>
            <select id="ho-task">
              ${state.tasks
                .map((t) => `<option value="${esc(t.id)}" ${t.id === initialTask.id ? 'selected' : ''}>${esc(t.id)} — ${esc(t.title)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="ho-from">From</label>
            <select id="ho-from">
              ${state.members.map((m) => `<option value="${esc(m.id)}" ${m.id === defaultFrom ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="ho-to">To (Receiver)</label>
            <select id="ho-to">
              ${state.members.map((m) => `<option value="${esc(m.id)}" ${m.id === defaultTo ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field field-full">
            <label for="ho-summary">What's Done / Context</label>
            <textarea id="ho-summary" required placeholder="Summarize what is ready for pickup and key decisions made…"></textarea>
          </div>
          <div class="field field-full">
            <label for="ho-watchouts">Open Questions / Watchouts (optional)</label>
            <textarea id="ho-watchouts" placeholder="Edge cases, pending approvals, or traps the next owner should know…"></textarea>
          </div>
          <div class="field">
            <label for="ho-link">Deliverable URL (optional)</label>
            <input id="ho-link" type="url" placeholder="https://…" />
          </div>
          <div class="field">
            <label for="ho-status">Initial State</label>
            <select id="ho-status">
              <option value="pending">Pending Acceptance</option>
              <option value="needs_info">Needs Info</option>
            </select>
          </div>
          <div class="field field-full">
            <label class="checkbox-row">
              <input type="checkbox" id="ho-reassign" />
              Also reassign task ownership to the receiver
            </label>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Handoff</button>
      </div>
    </form>
  `;

  modalBackdrop.hidden = false;
  modalContent.querySelector('#modal-close').addEventListener('click', closeModal);
  modalContent.querySelector('#modal-cancel').addEventListener('click', closeModal);
  modalContent.querySelector('#ho-summary').focus();

  modalContent.querySelector('#new-handoff-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const summary = modalContent.querySelector('#ho-summary').value.trim();
    if (!summary) return;
    const taskId = modalContent.querySelector('#ho-task').value;
    store.addHandoff({
      taskId,
      fromMemberId: modalContent.querySelector('#ho-from').value,
      toMemberId: modalContent.querySelector('#ho-to').value,
      summary,
      watchouts: modalContent.querySelector('#ho-watchouts').value,
      link: modalContent.querySelector('#ho-link').value,
      status: modalContent.querySelector('#ho-status').value,
      reassignTask: modalContent.querySelector('#ho-reassign').checked,
    });
    closeModal();
    showToast(`Logged handoff note for ${taskId}`);
  });
}

function openAddMemberModal() {
  modalContent.innerHTML = `
    <div class="modal-header">
      <h2 id="modal-title" style="font-size:17px;">Add Team Member</h2>
      <button type="button" class="icon-btn" id="modal-close" aria-label="Close modal">&times;</button>
    </div>
    <form id="new-member-form">
      <div class="modal-body">
        <div class="drawer-fields">
          <div class="field field-full">
            <label for="nm-name">Full Name</label>
            <input id="nm-name" type="text" required placeholder="e.g. Rohan Mehta" />
          </div>
          <div class="field">
            <label for="nm-role">Role</label>
            <input id="nm-role" type="text" placeholder="e.g. Mobile Engineer" />
          </div>
          <div class="field">
            <label for="nm-team">Team</label>
            <input id="nm-team" type="text" placeholder="e.g. Platform" />
          </div>
          <div class="field field-full">
            <label for="nm-cap">Weekly Capacity (hours)</label>
            <input id="nm-cap" type="number" min="4" max="80" value="32" />
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="modal-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Member</button>
      </div>
    </form>
  `;

  modalBackdrop.hidden = false;
  modalContent.querySelector('#modal-close').addEventListener('click', closeModal);
  modalContent.querySelector('#modal-cancel').addEventListener('click', closeModal);
  modalContent.querySelector('#nm-name').focus();

  modalContent.querySelector('#new-member-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = modalContent.querySelector('#nm-name').value.trim();
    if (!name) return;
    const member = store.addMember({
      name,
      role: modalContent.querySelector('#nm-role').value,
      team: modalContent.querySelector('#nm-team').value,
      capacityHours: Number(modalContent.querySelector('#nm-cap').value) || 32,
    });
    closeModal();
    showToast(`Added ${member.name} to workspace`);
  });
}

const ctx = {
  get search() {
    return appState.search;
  },
  get taskGate() {
    return appState.taskGate;
  },
  set taskGate(v) {
    appState.taskGate = v;
  },
  get taskOwner() {
    return appState.taskOwner;
  },
  set taskOwner(v) {
    appState.taskOwner = v;
  },
  get taskSort() {
    return appState.taskSort;
  },
  set taskSort(v) {
    appState.taskSort = v;
  },
  get mapStream() {
    return appState.mapStream;
  },
  set mapStream(v) {
    appState.mapStream = v;
  },
  get mapZoom() {
    return appState.mapZoom;
  },
  set mapZoom(v) {
    appState.mapZoom = v;
  },
  get mapHideDone() {
    return appState.mapHideDone;
  },
  set mapHideDone(v) {
    appState.mapHideDone = v;
  },
  get mapFocusId() {
    return appState.mapFocusId;
  },
  set mapFocusId(v) {
    appState.mapFocusId = v;
  },
  get handoffFilter() {
    return appState.handoffFilter;
  },
  set handoffFilter(v) {
    appState.handoffFilter = v;
  },
  navigate(view, opts = {}) {
    appState.view = view;
    if (opts.taskGate) appState.taskGate = opts.taskGate;
    closeMobileSidebar();
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    viewRoot.focus({ preventScroll: true });
  },
  rerender() {
    render();
  },
  openDrawer,
  closeDrawer,
  openHandoffModal,
  openAddMemberModal,
  toast: showToast,
  updateTask(id, patch) {
    store.updateTask(id, patch);
  },
  updateTaskStatus(id, status) {
    store.updateTask(id, { status });
    showToast(`${id} marked ${STATUS_LABELS[status] || status}`);
  },
  markTaskDone(id) {
    const task = store.getState().tasks.find((t) => t.id === id);
    if (!task) return;
    const prev = task.status;
    store.updateTask(id, { status: 'done' });
    showToast(`${id} completed — downstream tasks updated`, {
      actionLabel: 'Undo',
      onAction: () => {
        store.updateTask(id, { status: prev });
      },
    });
  },
  reassignTask(taskId, memberId) {
    const state = store.getState();
    const task = state.tasks.find((t) => t.id === taskId);
    const member = state.members.find((m) => m.id === memberId);
    if (!task || !member || task.assigneeId === memberId) return;
    store.updateTask(taskId, { assigneeId: memberId });
    showToast(`Reassigned ${taskId} to ${member.name}`);
  },
  updateCapacity(memberId, hours) {
    store.updateMemberCapacity(memberId, hours);
    showToast('Updated weekly capacity');
  },
  addDependency(taskId, blockerId) {
    const res = store.addDependency(taskId, blockerId);
    if (res.ok) showToast(`Linked ${blockerId} -> ${taskId}`);
    return res;
  },
  removeDependency(taskId, blockerId) {
    if (store.removeDependency(taskId, blockerId)) {
      showUndoToast(`Removed dependency ${blockerId}`);
    }
  },
  setExternalBlocker(taskId, blockerObj) {
    store.setExternalBlocker(taskId, blockerObj);
    if (blockerObj) {
      showToast(`External blocker flagged on ${taskId}`);
    } else {
      showUndoToast(`Cleared external blocker on ${taskId}`);
    }
  },
  deleteTask(taskId) {
    if (store.deleteTask(taskId)) {
      closeDrawer();
      showUndoToast(`Deleted ${taskId}`);
    }
  },
  acceptHandoff(handoffId) {
    store.updateHandoffStatus(handoffId, 'accepted');
    showToast('Handoff accepted');
  },
  updateHandoffStatus(handoffId, status) {
    store.updateHandoffStatus(handoffId, status);
    showToast(status === 'accepted' ? 'Handoff accepted' : status === 'needs_info' ? 'Flagged as needing info' : 'Handoff reopened');
  },
  deleteHandoff(handoffId) {
    store.deleteHandoff(handoffId);
    showUndoToast('Deleted handoff note');
  },
  async copyNudge(taskId) {
    const state = store.getState();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const meta = analyzeGraph(state.tasks).get(taskId);
    const msg = buildNudgeMessage(task, meta, state.members, state.tasks);
    const ok = await copyText(msg);
    showToast(ok ? `Copied nudge message for ${taskId}` : 'Could not access clipboard');
  },
  async copyHandoffBrief(handoffId) {
    const state = store.getState();
    const h = state.handoffs.find((x) => x.id === handoffId);
    if (!h) return;
    const byMember = new Map(state.members.map((m) => [m.id, m]));
    const task = state.tasks.find((t) => t.id === h.taskId);
    const brief = [
      `**Handoff · ${h.taskId}: ${task?.title || ''}**`,
      `From: ${byMember.get(h.fromMemberId)?.name || 'Unknown'} -> To: ${byMember.get(h.toMemberId)?.name || 'Unknown'}`,
      `Summary: ${h.summary}`,
      h.watchouts ? `Watchouts: ${h.watchouts}` : null,
      h.link ? `Deliverable: ${h.link}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copyText(brief);
    showToast(ok ? 'Copied handoff brief to clipboard' : 'Could not access clipboard');
  },
};

function render() {
  const state = store.getState();
  updateChrome(state);

  if (appState.view === 'overview') renderOverview(viewRoot, state, ctx);
  else if (appState.view === 'map') renderDepMap(viewRoot, state, ctx);
  else if (appState.view === 'tasks') renderTasksView(viewRoot, state, ctx);
  else if (appState.view === 'team') renderTeamView(viewRoot, state, ctx);
  else if (appState.view === 'handoffs') renderHandoffsView(viewRoot, state, ctx);

  if (appState.drawerTaskId) {
    if (state.tasks.some((t) => t.id === appState.drawerTaskId)) {
      renderTaskDrawer(drawerEl, state, appState.drawerTaskId, ctx);
    } else {
      closeDrawer();
    }
  }
}

// Wire global chrome listeners
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => ctx.navigate(btn.dataset.view));
});

document.getElementById('btn-mobile-menu').addEventListener('click', () => {
  const isOpen = sidebar.classList.toggle('is-open');
  sidebarBackdrop.hidden = !isOpen;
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

document.getElementById('btn-new-task').addEventListener('click', openNewTaskModal);

document.getElementById('btn-copy-digest').addEventListener('click', async () => {
  const digest = buildCoordinationDigest(store.getState());
  const ok = await copyText(digest);
  showToast(ok ? 'Copied Markdown coordination digest' : 'Could not access clipboard');
});

document.getElementById('btn-export-json').addEventListener('click', () => {
  const blob = new Blob([store.exportJSON()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pm-task-hub-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported workspace JSON');
});

const importInput = document.getElementById('import-file-input');
document.getElementById('btn-import-json').addEventListener('click', () => {
  importInput.value = '';
  importInput.click();
});

importInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    store.importJSON(text);
    closeDrawer();
    showUndoToast(`Imported ${file.name}`);
  } catch (err) {
    showToast(`Import failed: ${err.message}`);
  }
});

document.getElementById('btn-reset-demo').addEventListener('click', () => {
  store.resetDemo();
  closeDrawer();
  showUndoToast('Reset to demo workspace');
});

// Keyboard shortcuts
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

  if (e.key === '/') {
    e.preventDefault();
    searchInput.focus();
  } else if (e.key.toLowerCase() === 'n') {
    e.preventDefault();
    openNewTaskModal();
  } else if (e.key.toLowerCase() === 'h') {
    e.preventDefault();
    openHandoffModal(appState.drawerTaskId);
  }
});

store.subscribe(render);
render();

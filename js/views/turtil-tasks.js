import {
  TASK_CATEGORIES,
  getP0TimerState,
  getTaskFlags,
  getTaskFollowUpState,
  isDone,
  toCSV,
} from '../turtil-rules.js';
import {
  esc,
  renderAvatar,
  renderPriorityPill,
  renderStatusToggle,
  renderFlags,
  formatShortDate,
  downloadFile,
} from '../ui.js';

export function renderTurtilTasks(container, state, ctx) {
  const now = new Date();
  const nowMs = now.getTime();
  const byMember = new Map(state.members.map((m) => [m.id, m]));
  const flagOpts = {
    officeHoursOnly: Boolean(state.settings?.officeHoursSla),
    members: state.members,
  };

  const catFilter = ctx.taskCategory || 'All';
  const statusFilter = ctx.taskStatus || 'All';
  const prioFilter = ctx.taskPriority || 'All';
  const dueOnly = Boolean(ctx.taskDueOnly);
  const query = ctx.search.trim().toLowerCase();

  const missedOrDueCount = state.tasks.filter((t) => {
    const fu = getTaskFollowUpState(t, now);
    return fu && (fu.code === 'MISSED' || fu.code === 'DUE_TODAY');
  }).length;

  const filtered = state.tasks.filter((t) => {
    if (catFilter !== 'All' && t.category !== catFilter) return false;
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;
    if (prioFilter !== 'All' && t.priority !== prioFilter) return false;
    if (dueOnly) {
      const fu = getTaskFollowUpState(t, now);
      if (!fu || (fu.code !== 'MISSED' && fu.code !== 'DUE_TODAY')) return false;
    }
    if (query) {
      const owner = byMember.get(t.ownerId)?.name || '';
      const blob = `${t.id} ${t.title} ${t.category} ${t.product} ${t.usp} ${t.client} ${owner}`.toLowerCase();
      if (!blob.includes(query)) return false;
    }
    return true;
  });

  const pOrder = { P0: 0, P1: 1, P2: 2 };
  const sortByUrgency = (a, b) => {
    const fa = getTaskFollowUpState(a, now);
    const fb = getTaskFollowUpState(b, now);
    const missDiff = (fb?.code === 'MISSED' ? fb.daysLate : 0) - (fa?.code === 'MISSED' ? fa.daysLate : 0);
    const pDiff = (pOrder[a.priority] ?? 2) - (pOrder[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    if (missDiff !== 0) return missDiff;
    return a.id.localeCompare(b.id);
  };

  const openTasks = filtered.filter((t) => !isDone(t)).sort(sortByUrgency);
  const doneTasks = filtered.filter((t) => isDone(t)).sort((a, b) => {
    const aTime = a.completedAt ? new Date(a.completedAt).getTime() : 0;
    const bTime = b.completedAt ? new Date(b.completedAt).getTime() : 0;
    return bTime - aTime || a.id.localeCompare(b.id);
  });

  const showDoneSection = (statusFilter === 'All' && !dueOnly) || statusFilter === 'Done';
  const showOpenSection = statusFilter !== 'Done';
  const completedExpanded = statusFilter === 'Done' ? true : ctx.showCompletedTasks !== false;
  const isFiltered = filtered.length !== state.tasks.length;

  const renderTaskRow = (t, isDoneSection = false) => {
    const owner = byMember.get(t.ownerId);
    const timer = getP0TimerState(t, nowMs, flagOpts);
    const flags = getTaskFlags(t, now, flagOpts);
    const fu = isDoneSection ? null : getTaskFollowUpState(t, now);
    const dateLabel = isDoneSection ? (t.completedAt ? t.completedAt.slice(0, 10) : t.dueDate) : (t.followUpDate || t.dueDate);
    const linkCount = Array.isArray(t.links) ? t.links.length : 0;

    return `
      <tr style="${isDoneSection ? 'background:var(--bg-subtle);' : fu?.code === 'MISSED' ? 'background:#fff9f8;' : ''}">
        <td style="min-width:210px;max-width:270px;">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;">
            <span class="task-id">${esc(t.id)}</span>
            <span class="pill-stream">${esc(t.product)}</span>
            ${t.recurringId ? `<span class="pill-stream" title="Auto-generated recurring task">Routine</span>` : ''}
            ${linkCount > 0 ? `<span class="pill-stream" title="${linkCount} attached link(s)">${linkCount} link${linkCount === 1 ? '' : 's'}</span>` : ''}
            <span style="font-size:10.5px;color:var(--ink-muted);">${esc(t.category)}</span>
          </div>
          <button type="button" class="task-title-btn ${isDoneSection ? 'is-done' : ''}" data-open-task="${esc(t.id)}">${esc(t.title)}</button>
        </td>
        <td style="white-space:nowrap;">
          <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
            ${renderPriorityPill(t.priority)}
            ${
              timer
                ? `<span class="p0-timer-pill is-${timer.level}" ${isDoneSection ? '' : `data-live-timer="${esc(t.id)}"`} style="font-size:10.5px;padding:2px 6px;">${esc(isDoneSection ? timer.label : timer.shortTimer)}</span>`
                : ''
            }
          </div>
        </td>
        <td style="font-size:12.5px;color:var(--ink-secondary);max-width:120px;">${esc(t.client)}</td>
        <td>
          <span class="owner-cell">${renderAvatar(owner, 'sm')} <span style="font-size:12.5px;">${esc(owner?.name?.split(' ')[0] || 'Open')}</span></span>
        </td>
        <td>${renderStatusToggle(t.id, t.status, 'data-toggle-task')}</td>
        <td style="max-width:195px;">${isDoneSection ? `<span class="flag-clear">Completed</span>` : renderFlags(flags)}</td>
        <td class="due-tag ${isDoneSection ? 'muted' : fu?.code === 'MISSED' ? 'overdue' : fu?.code === 'DUE_TODAY' ? 'soon' : ''}" style="white-space:nowrap;">
          ${esc(formatShortDate(dateLabel))}
          ${
            !isDoneSection && fu?.code === 'MISSED'
              ? `<div style="font-size:10px;color:var(--risk-fg);font-weight:600;margin-top:2px;">Carried forward</div>`
              : ''
          }
        </td>
        <td style="text-align:right;white-space:nowrap;">
          <div style="display:inline-flex;gap:4px;">
            ${
              !isDoneSection && (fu?.code === 'MISSED' || fu?.code === 'DUE_TODAY')
                ? `<button type="button" class="btn btn-ghost btn-sm" data-tomorrow-task="${esc(t.id)}" title="Push follow-up to tomorrow">+1d</button>`
                : ''
            }
            <button type="button" class="btn btn-secondary btn-sm" data-escalate-task="${esc(t.id)}" title="Copy Sathwik update">${t.reportedToSathwik ? 'Re-send' : 'Report'}</button>
          </div>
        </td>
      </tr>
    `;
  };

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group" role="group" aria-label="Filter tasks by category">
        <button type="button" class="chip ${dueOnly ? 'is-active' : ''}" id="btn-due-only-chip" style="${!dueOnly && missedOrDueCount > 0 ? 'border-color:var(--risk-border);color:var(--risk-fg);background:var(--risk-bg);' : ''}">
          Due &amp; Missed Follow-Up (${missedOrDueCount})
        </button>
        ${['All', ...TASK_CATEGORIES]
          .map((cat) => {
            const count = cat === 'All' ? state.tasks.length : state.tasks.filter((t) => t.category === cat).length;
            return `<button type="button" class="chip ${!dueOnly && catFilter === cat ? 'is-active' : ''}" data-cat="${esc(cat)}">${esc(cat)} (${count})</button>`;
          })
          .join('')}
      </div>

      <div class="filter-group">
        <select class="select-compact" id="t-status-filter" aria-label="Filter by status">
          <option value="All" ${statusFilter === 'All' ? 'selected' : ''}>Status: All (${state.tasks.length})</option>
          <option value="Not Done" ${statusFilter === 'Not Done' ? 'selected' : ''}>Not Done (${state.tasks.filter((t) => t.status === 'Not Done').length})</option>
          <option value="In Progress" ${statusFilter === 'In Progress' ? 'selected' : ''}>In Progress (${state.tasks.filter((t) => t.status === 'In Progress').length})</option>
          <option value="Done" ${statusFilter === 'Done' ? 'selected' : ''}>Done (${state.tasks.filter((t) => t.status === 'Done').length})</option>
        </select>

        <select class="select-compact" id="t-prio-filter" aria-label="Filter by priority">
          <option value="All" ${prioFilter === 'All' ? 'selected' : ''}>Priority: All</option>
          <option value="P0" ${prioFilter === 'P0' ? 'selected' : ''}>P0 (2h SLA)</option>
          <option value="P1" ${prioFilter === 'P1' ? 'selected' : ''}>P1</option>
          <option value="P2" ${prioFilter === 'P2' ? 'selected' : ''}>P2</option>
        </select>

        <button type="button" class="btn btn-secondary btn-sm" id="btn-bulk-paste">Bulk Paste</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-tasks-csv" title="Export ${isFiltered ? 'filtered' : 'all'} tasks to CSV">${isFiltered ? `CSV (${filtered.length})` : 'CSV'}</button>
      </div>
    </div>

    ${
      showOpenSection
        ? `
          <section class="surface" aria-labelledby="open-tasks-heading">
            <div class="surface-header" style="padding:13px 18px;">
              <div>
                <h2 class="surface-title" id="open-tasks-heading">${
                  dueOnly
                    ? `Due &amp; Missed Follow-Ups (${openTasks.length})`
                    : statusFilter === 'In Progress'
                    ? `In Progress (${openTasks.length})`
                    : statusFilter === 'Not Done'
                    ? `Not Done (${openTasks.length})`
                    : `Open Tasks (${openTasks.length} &mdash; ${openTasks.filter((t) => t.status === 'In Progress').length} In Progress)`
                }</h2>
                <p class="surface-sub">Missed tasks automatically carry forward here with their original date until marked Done or rescheduled</p>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Task / Product</th>
                    <th>Priority &amp; Timer</th>
                    <th>Client</th>
                    <th>Owner</th>
                    <th>Status</th>
                    <th>Auto Flags</th>
                    <th>Due / Follow-Up</th>
                    <th style="text-align:right;">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    openTasks.length === 0
                      ? `<tr><td colspan="8"><div class="empty-state"><strong>No open tasks</strong>${dueOnly ? 'No missed or due follow-ups today!' : 'All matching tasks are completed — or click "+ New Task" to add one.'}</div></td></tr>`
                      : openTasks.map((t) => renderTaskRow(t, false)).join('')
                  }
                </tbody>
              </table>
            </div>
          </section>
        `
        : ''
    }

    ${
      showDoneSection
        ? `
          <section class="surface" style="${showOpenSection ? 'margin-top:18px;' : ''}" aria-labelledby="done-tasks-heading">
            <div class="surface-header" style="padding:13px 18px;">
              <div>
                <h2 class="surface-title" id="done-tasks-heading">Completed Tasks — Done (${doneTasks.length})</h2>
                <p class="surface-sub">Switch status on any row to reopen it back to Open Tasks</p>
              </div>
              ${
                statusFilter === 'All' && doneTasks.length > 0
                  ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-done-section">${completedExpanded ? 'Hide' : 'Show'}</button>`
                  : ''
              }
            </div>
            ${
              completedExpanded
                ? `
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>Task / Product</th>
                          <th>Priority &amp; Close Time</th>
                          <th>Client</th>
                          <th>Owner</th>
                          <th>Status</th>
                          <th>Result</th>
                          <th>Completed</th>
                          <th style="text-align:right;">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${
                          doneTasks.length === 0
                            ? `<tr><td colspan="8"><div class="empty-state"><strong>No completed tasks yet</strong>Tasks marked "Done" will move into this section automatically.</div></td></tr>`
                            : doneTasks.map((t) => renderTaskRow(t, true)).join('')
                        }
                      </tbody>
                    </table>
                  </div>
                `
                : ''
            }
          </section>
        `
        : ''
    }
  `;

  container.querySelector('#btn-due-only-chip')?.addEventListener('click', () => {
    ctx.taskDueOnly = !ctx.taskDueOnly;
    ctx.rerender();
  });

  container.querySelector('#btn-toggle-done-section')?.addEventListener('click', () => {
    ctx.showCompletedTasks = !completedExpanded;
    ctx.rerender();
  });

  container.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.taskDueOnly = false;
      ctx.taskCategory = btn.dataset.cat;
      ctx.rerender();
    });
  });

  container.querySelector('#t-status-filter')?.addEventListener('change', (e) => {
    ctx.taskStatus = e.target.value;
    ctx.rerender();
  });

  container.querySelector('#t-prio-filter')?.addEventListener('change', (e) => {
    ctx.taskPriority = e.target.value;
    ctx.rerender();
  });

  container.querySelector('#btn-bulk-paste')?.addEventListener('click', () => ctx.openBulkPasteModal());

  container.querySelector('#btn-export-tasks-csv')?.addEventListener('click', () => {
    const csvNow = new Date();
    const csv = toCSV(
      [
        'ID', 'Title', 'Category', 'Product', 'USP', 'Client', 'Priority', 'Status',
        'Owner', 'Due Date', 'Follow-Up Date', 'Follow-Up State',
        'Reported To Sathwik', 'Reported At (IST)', 'Waiting On', 'Flags', 'Notes',
      ],
      filtered.map((t) => [
        t.id,
        t.title,
        t.category,
        t.product,
        t.usp,
        t.client,
        t.priority,
        t.status,
        byMember.get(t.ownerId)?.name || '',
        t.dueDate,
        t.followUpDate || '',
        getTaskFollowUpState(t, csvNow)?.label || 'Completed',
        t.reportedToSathwik ? 'Yes' : 'No',
        t.reportedToSathwikAt || '',
        t.waitingOnId ? (byMember.get(t.waitingOnId)?.name || t.waitingOnId) : '',
        getTaskFlags(t, csvNow, flagOpts).map((f) => f.label).join('; '),
        t.notes,
      ])
    );
    downloadFile('turtil-tasks-p0-log.csv', csv);
    ctx.toast(`Exported ${filtered.length} task${filtered.length === 1 ? '' : 's'} to CSV`);
  });

  container.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.openDrawer(el.dataset.openTask));
  });

  container.querySelectorAll('[data-toggle-task]').forEach((el) => {
    el.addEventListener('change', (e) => ctx.setTaskStatus(el.dataset.toggleTask, e.target.value));
  });

  container.querySelectorAll('[data-tomorrow-task]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.pushTaskFollowUpTomorrow(btn.dataset.tomorrowTask));
  });

  container.querySelectorAll('[data-escalate-task]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyP0Escalation(btn.dataset.escalateTask));
  });
}

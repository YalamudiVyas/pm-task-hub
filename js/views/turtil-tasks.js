import {
  TASK_CATEGORIES,
  getP0TimerState,
  getTaskFlags,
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

  const catFilter = ctx.taskCategory || 'All';
  const statusFilter = ctx.taskStatus || 'All';
  const prioFilter = ctx.taskPriority || 'All';
  const query = ctx.search.trim().toLowerCase();

  const filtered = state.tasks.filter((t) => {
    if (catFilter !== 'All' && t.category !== catFilter) return false;
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;
    if (prioFilter !== 'All' && t.priority !== prioFilter) return false;
    if (query) {
      const owner = byMember.get(t.ownerId)?.name || '';
      const blob = `${t.id} ${t.title} ${t.category} ${t.product} ${t.usp} ${t.client} ${owner}`.toLowerCase();
      if (!blob.includes(query)) return false;
    }
    return true;
  });

  const pOrder = { P0: 0, P1: 1, P2: 2 };
  filtered.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'Not Done' ? -1 : 1;
    const pDiff = (pOrder[a.priority] ?? 2) - (pOrder[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    return a.id.localeCompare(b.id);
  });

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group" role="group" aria-label="Filter tasks by category">
        ${['All', ...TASK_CATEGORIES]
          .map((cat) => {
            const count = cat === 'All' ? state.tasks.length : state.tasks.filter((t) => t.category === cat).length;
            return `<button type="button" class="chip ${catFilter === cat ? 'is-active' : ''}" data-cat="${esc(cat)}">${esc(cat)} (${count})</button>`;
          })
          .join('')}
      </div>

      <div class="filter-group">
        <select class="select-compact" id="t-status-filter" aria-label="Filter by status">
          <option value="All" ${statusFilter === 'All' ? 'selected' : ''}>Status: All</option>
          <option value="Not Done" ${statusFilter === 'Not Done' ? 'selected' : ''}>Not Done</option>
          <option value="Done" ${statusFilter === 'Done' ? 'selected' : ''}>Done</option>
        </select>

        <select class="select-compact" id="t-prio-filter" aria-label="Filter by priority">
          <option value="All" ${prioFilter === 'All' ? 'selected' : ''}>Priority: All</option>
          <option value="P0" ${prioFilter === 'P0' ? 'selected' : ''}>P0 (2h SLA)</option>
          <option value="P1" ${prioFilter === 'P1' ? 'selected' : ''}>P1</option>
          <option value="P2" ${prioFilter === 'P2' ? 'selected' : ''}>P2</option>
        </select>

        <button type="button" class="btn btn-secondary btn-sm" id="btn-bulk-paste">Bulk Paste</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-tasks-csv">CSV</button>
      </div>
    </div>

    <section class="surface">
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
              <th>Due</th>
              <th style="text-align:right;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? `<tr><td colspan="8"><div class="empty-state"><strong>No matching tasks</strong>Use "+ New Task" or "Bulk Paste" to add your 21 Dec open tasks list.</div></td></tr>`
                : filtered
                    .map((t) => {
                      const owner = byMember.get(t.ownerId);
                      const timer = getP0TimerState(t, nowMs);
                      const flags = getTaskFlags(t, now);
                      return `
                        <tr>
                          <td style="min-width:220px;max-width:280px;">
                            <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;flex-wrap:wrap;">
                              <span class="task-id">${esc(t.id)}</span>
                              <span class="pill-stream">${esc(t.product)}</span>
                              <span style="font-size:10.5px;color:var(--ink-muted);">${esc(t.category)}</span>
                            </div>
                            <button type="button" class="task-title-btn ${t.status === 'Done' ? 'is-done' : ''}" data-open-task="${esc(t.id)}">${esc(t.title)}</button>
                          </td>
                          <td style="white-space:nowrap;">
                            <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                              ${renderPriorityPill(t.priority)}
                              ${
                                timer
                                  ? `<span class="p0-timer-pill is-${timer.level}" data-live-timer="${esc(t.id)}" style="font-size:10.5px;padding:2px 6px;">${esc(timer.shortTimer)}</span>`
                                  : ''
                              }
                            </div>
                          </td>
                          <td style="font-size:12.5px;color:var(--ink-secondary);max-width:130px;">${esc(t.client)}</td>
                          <td>
                            <span class="owner-cell">${renderAvatar(owner, 'sm')} <span style="font-size:12.5px;">${esc(owner?.name?.split(' ')[0] || 'Open')}</span></span>
                          </td>
                          <td>${renderStatusToggle(t.id, t.status, 'data-toggle-task')}</td>
                          <td style="max-width:170px;">${renderFlags(flags)}</td>
                          <td class="due-tag">${esc(formatShortDate(t.dueDate))}</td>
                          <td style="text-align:right;white-space:nowrap;">
                            <button type="button" class="btn btn-secondary btn-sm" data-escalate-task="${esc(t.id)}" title="Copy Sathwik update">Report</button>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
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
    const csv = toCSV(
      ['ID', 'Title', 'Category', 'Product', 'USP', 'Client', 'Priority', 'Status', 'Owner', 'Due Date', 'Reported At', 'Flags', 'Notes'],
      state.tasks.map((t) => [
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
        t.reportedAt,
        getTaskFlags(t, new Date()).map((f) => f.label).join('; '),
        t.notes,
      ])
    );
    downloadFile('turtil-tasks-p0-log.csv', csv);
    ctx.toast('Exported Tasks & P0 Log CSV');
  });

  container.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.openDrawer(el.dataset.openTask));
  });

  container.querySelectorAll('[data-toggle-task]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleTaskStatus(btn.dataset.toggleTask));
  });

  container.querySelectorAll('[data-escalate-task]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyP0Escalation(btn.dataset.escalateTask));
  });
}

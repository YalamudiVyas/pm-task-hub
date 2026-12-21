import { analyzeGraph } from '../graph.js';
import {
  esc,
  renderAvatar,
  renderGatePill,
  renderPriorityDot,
  formatDueTag,
  STATUS_LABELS,
} from '../ui.js';

export function renderTasksView(container, state, ctx) {
  const { tasks, members } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const meta = analyzeGraph(tasks);

  const gateFilter = ctx.taskGate || 'all';
  const ownerFilter = ctx.taskOwner || 'all';
  const sortBy = ctx.taskSort || 'impact';
  const query = ctx.search.trim().toLowerCase();

  let list = tasks.filter((t) => {
    const m = meta.get(t.id);
    if (gateFilter === 'blocked_risk' && !(m.gateState === 'blocked' || m.gateState === 'at_risk')) {
      return false;
    } else if (
      gateFilter !== 'all' &&
      gateFilter !== 'blocked_risk' &&
      m.gateState !== gateFilter
    ) {
      return false;
    }

    if (ownerFilter !== 'all' && t.assigneeId !== ownerFilter) return false;

    if (query) {
      const owner = byMember.get(t.assigneeId)?.name || '';
      const blob = `${t.id} ${t.title} ${t.workstream} ${owner} ${t.externalBlocker?.reason || ''} ${t.externalBlocker?.waitingOn || ''}`.toLowerCase();
      if (!blob.includes(query)) return false;
    }
    return true;
  });

  const prioRank = { critical: 0, high: 1, medium: 2, low: 3 };
  list.sort((a, b) => {
    const ma = meta.get(a.id);
    const mb = meta.get(b.id);
    if (sortBy === 'impact') {
      return (
        mb.unlockImpact - ma.unlockImpact ||
        Number(mb.hasExternalBlocker) - Number(ma.hasExternalBlocker) ||
        (prioRank[a.priority] ?? 2) - (prioRank[b.priority] ?? 2)
      );
    }
    if (sortBy === 'due') {
      const da = a.dueDate || '9999-12-31';
      const db = b.dueDate || '9999-12-31';
      return da.localeCompare(db);
    }
    if (sortBy === 'effort') {
      return (b.effortHours || 0) - (a.effortHours || 0);
    }
    return a.id.localeCompare(b.id);
  });

  const filters = [
    { key: 'all', label: `All (${tasks.length})` },
    {
      key: 'blocked_risk',
      label: `Blocked / Risk (${tasks.filter((t) => ['blocked', 'at_risk'].includes(meta.get(t.id).gateState)).length})`,
    },
    {
      key: 'waiting',
      label: `Waiting (${tasks.filter((t) => meta.get(t.id).gateState === 'waiting').length})`,
    },
    {
      key: 'ready',
      label: `Ready (${tasks.filter((t) => meta.get(t.id).gateState === 'ready').length})`,
    },
    {
      key: 'done',
      label: `Done (${tasks.filter((t) => t.status === 'done').length})`,
    },
  ];

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group" role="group" aria-label="Filter tasks by blocker state">
        ${filters
          .map(
            (f) => `
              <button type="button" class="chip ${gateFilter === f.key ? 'is-active' : ''}" data-gate="${f.key}">${esc(f.label)}</button>
            `
          )
          .join('')}
      </div>

      <div class="filter-group">
        <select class="select-compact" id="task-owner-filter" aria-label="Filter by assignee">
          <option value="all" ${ownerFilter === 'all' ? 'selected' : ''}>All owners</option>
          ${members
            .map(
              (m) => `<option value="${esc(m.id)}" ${ownerFilter === m.id ? 'selected' : ''}>${esc(m.name)}</option>`
            )
            .join('')}
        </select>

        <select class="select-compact" id="task-sort" aria-label="Sort tasks">
          <option value="impact" ${sortBy === 'impact' ? 'selected' : ''}>Sort: Unlock impact</option>
          <option value="due" ${sortBy === 'due' ? 'selected' : ''}>Sort: Due date</option>
          <option value="effort" ${sortBy === 'effort' ? 'selected' : ''}>Sort: Effort (hrs)</option>
          <option value="id" ${sortBy === 'id' ? 'selected' : ''}>Sort: Task ID</option>
        </select>
      </div>
    </div>

    <section class="surface">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Gate</th>
              <th>Waiting On</th>
              <th>Unblocks</th>
              <th>Owner</th>
              <th>Status</th>
              <th>Due</th>
              <th style="text-align:right;">Hrs</th>
            </tr>
          </thead>
          <tbody>
            ${
              list.length === 0
                ? `<tr><td colspan="8"><div class="empty-state"><strong>No matching tasks</strong>Adjust filters or create a new task.</div></td></tr>`
                : list
                    .map((t) => {
                      const m = meta.get(t.id);
                      const owner = byMember.get(t.assigneeId);

                      const waitingChips = m.upstreamIds.map((id) => {
                        const dep = byTask.get(id);
                        const isDone = dep?.status === 'done';
                        return `<button type="button" class="dep-chip ${isDone ? 'is-done' : 'is-open'}" data-open-task="${esc(id)}" title="${esc(dep?.title || id)}">${esc(id)}</button>`;
                      });

                      if (m.hasExternalBlocker) {
                        waitingChips.unshift(
                          `<span class="dep-chip" style="background:var(--risk-bg);border-color:var(--risk-border);color:var(--risk-fg);" title="${esc(t.externalBlocker.reason)}">${esc(t.externalBlocker.waitingOn)}</span>`
                        );
                      }

                      const unblockChips = m.openDirectDownstreamIds.map((id) => {
                        const dep = byTask.get(id);
                        return `<button type="button" class="dep-chip is-impact" data-open-task="${esc(id)}" title="${esc(dep?.title || id)}">${esc(id)}</button>`;
                      });

                      return `
                        <tr>
                          <td style="min-width:210px;max-width:270px;">
                            <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;flex-wrap:wrap;">
                              <span class="task-id">${esc(t.id)}</span>
                              <span class="pill-stream">${esc(t.workstream)}</span>
                              ${renderPriorityDot(t.priority)}
                            </div>
                            <button type="button" class="task-title-btn ${t.status === 'done' ? 'is-done' : ''}" data-open-task="${esc(t.id)}">${esc(t.title)}</button>
                          </td>
                          <td>${renderGatePill(m.gateState)}</td>
                          <td style="max-width:160px;">
                            ${
                              waitingChips.length
                                ? `<div class="dep-chip-list">${waitingChips.join('')}</div>`
                                : `<span style="color:var(--ink-muted);font-size:12px;">Clear</span>`
                            }
                          </td>
                          <td style="max-width:132px;">
                            ${
                              unblockChips.length
                                ? `<div class="dep-chip-list">${unblockChips.join('')}</div>
                                   ${m.unlockImpact > unblockChips.length ? `<div style="font-size:10.5px;color:var(--ink-muted);margin-top:2px;">${m.unlockImpact} total</div>` : ''}`
                                : `<span style="color:var(--ink-muted);font-size:12px;">&mdash;</span>`
                            }
                          </td>
                          <td>
                            <span class="owner-cell">${renderAvatar(owner, 'sm')} ${esc(owner?.name?.split(' ')[0] || 'Open')}</span>
                          </td>
                          <td>
                            <select class="status-select" data-status-for="${esc(t.id)}" aria-label="Status for ${esc(t.id)}">
                              ${Object.entries(STATUS_LABELS)
                                .map(
                                  ([val, lbl]) => `<option value="${val}" ${t.status === val ? 'selected' : ''}>${lbl}</option>`
                                )
                                .join('')}
                            </select>
                          </td>
                          <td>${formatDueTag(t.dueDate, m.dueDelta, t.status === 'done')}</td>
                          <td style="text-align:right;font-family:var(--font-mono);font-variant-numeric:tabular-nums;white-space:nowrap;">${t.effortHours}h</td>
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

  container.querySelectorAll('[data-gate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.taskGate = btn.dataset.gate;
      ctx.rerender();
    });
  });

  container.querySelector('#task-owner-filter')?.addEventListener('change', (e) => {
    ctx.taskOwner = e.target.value;
    ctx.rerender();
  });

  container.querySelector('#task-sort')?.addEventListener('change', (e) => {
    ctx.taskSort = e.target.value;
    ctx.rerender();
  });

  container.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.openDrawer(el.dataset.openTask));
  });

  container.querySelectorAll('[data-status-for]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      ctx.updateTaskStatus(sel.dataset.statusFor, e.target.value);
    });
  });
}

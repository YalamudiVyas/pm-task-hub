import {
  esc,
  safeUrl,
  renderAvatar,
  formatShortDate,
  HANDOFF_STATUS_LABELS,
} from '../ui.js';

export function renderHandoffsView(container, state, ctx) {
  const { handoffs, members, tasks } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const statusFilter = ctx.handoffFilter || 'all';
  const query = ctx.search.trim().toLowerCase();

  const filtered = handoffs.filter((h) => {
    if (statusFilter !== 'all' && h.status !== statusFilter) return false;
    if (query) {
      const from = byMember.get(h.fromMemberId)?.name || '';
      const to = byMember.get(h.toMemberId)?.name || '';
      const taskTitle = byTask.get(h.taskId)?.title || '';
      const blob = `${h.taskId} ${taskTitle} ${from} ${to} ${h.summary} ${h.watchouts}`.toLowerCase();
      if (!blob.includes(query)) return false;
    }
    return true;
  });

  const filters = [
    { key: 'all', label: `All (${handoffs.length})` },
    { key: 'pending', label: `Pending (${handoffs.filter((h) => h.status === 'pending').length})` },
    { key: 'needs_info', label: `Needs Info (${handoffs.filter((h) => h.status === 'needs_info').length})` },
    { key: 'accepted', label: `Accepted (${handoffs.filter((h) => h.status === 'accepted').length})` },
  ];

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group" role="group" aria-label="Filter handoffs by status">
        ${filters
          .map(
            (f) => `<button type="button" class="chip ${statusFilter === f.key ? 'is-active' : ''}" data-ho-filter="${f.key}">${esc(f.label)}</button>`
          )
          .join('')}
      </div>

      <button type="button" class="btn btn-primary btn-sm" id="btn-new-handoff">+ Log Handoff Note</button>
    </div>

    <div class="handoff-list">
      ${
        filtered.length === 0
          ? `<div class="surface"><div class="empty-state"><strong>No handoff notes here</strong>Log a structured handoff packet so the next owner has full context and watchouts.</div></div>`
          : filtered
              .map((h) => {
                const from = byMember.get(h.fromMemberId);
                const to = byMember.get(h.toMemberId);
                const task = byTask.get(h.taskId);
                const href = safeUrl(h.link);

                return `
                  <article class="handoff-card">
                    <div class="handoff-card-top">
                      <div>
                        <div class="handoff-participants">
                          <span class="owner-cell">${renderAvatar(from, 'sm')} ${esc(from?.name || 'Unknown')}</span>
                          <span style="color:var(--ink-muted);">&rarr;</span>
                          <span class="owner-cell">${renderAvatar(to, 'sm')} ${esc(to?.name || 'Unknown')}</span>
                        </div>
                        <div class="handoff-task-ref">
                          Task: <button type="button" data-open-task="${esc(h.taskId)}">${esc(h.taskId)} &mdash; ${esc(task?.title || 'Deleted task')}</button>
                        </div>
                      </div>

                      <span class="pill pill-handoff-${esc(h.status)}">${esc(HANDOFF_STATUS_LABELS[h.status] || h.status)}</span>
                    </div>

                    <div class="handoff-grid">
                      <div class="handoff-box">
                        <div class="handoff-box-label">What's Done / Context</div>
                        <p>${esc(h.summary)}</p>
                      </div>
                      <div class="handoff-box ${h.watchouts ? 'is-watchout' : ''}">
                        <div class="handoff-box-label">Open Questions &amp; Watchouts</div>
                        <p>${h.watchouts ? esc(h.watchouts) : '<span style="color:var(--ink-muted);">None noted.</span>'}</p>
                      </div>
                    </div>

                    <div class="handoff-card-foot">
                      <div style="display:flex;align-items:center;gap:14px;font-size:12px;color:var(--ink-muted);flex-wrap:wrap;">
                        <span>Logged ${esc(formatShortDate(h.createdAt))}</span>
                        ${h.acceptedAt ? `<span>Accepted ${esc(formatShortDate(h.acceptedAt))}</span>` : ''}
                        ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Open deliverable &#8599;</a>` : ''}
                      </div>

                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-ghost btn-sm" data-copy-ho="${esc(h.id)}">Copy Brief</button>
                        ${
                          h.status !== 'needs_info' && h.status !== 'accepted'
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-ho-status="needs_info" data-ho-id="${esc(h.id)}">Flag Info Needed</button>`
                            : ''
                        }
                        ${
                          h.status !== 'accepted'
                            ? `<button type="button" class="btn btn-primary btn-sm" data-ho-status="accepted" data-ho-id="${esc(h.id)}">Accept Handoff</button>`
                            : `<button type="button" class="btn btn-ghost btn-sm" data-ho-status="pending" data-ho-id="${esc(h.id)}">Reopen</button>`
                        }
                        <button type="button" class="btn btn-ghost btn-sm" data-delete-ho="${esc(h.id)}" title="Delete handoff note" style="color:var(--risk-fg);">Delete</button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')
      }
    </div>
  `;

  container.querySelectorAll('[data-ho-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.handoffFilter = btn.dataset.hoFilter;
      ctx.rerender();
    });
  });

  container.querySelector('#btn-new-handoff')?.addEventListener('click', () => {
    ctx.openHandoffModal();
  });

  container.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.openDrawer(el.dataset.openTask));
  });

  container.querySelectorAll('[data-ho-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.updateHandoffStatus(btn.dataset.hoId, btn.dataset.hoStatus);
    });
  });

  container.querySelectorAll('[data-copy-ho]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyHandoffBrief(btn.dataset.copyHo));
  });

  container.querySelectorAll('[data-delete-ho]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.deleteHandoff(btn.dataset.deleteHo));
  });
}

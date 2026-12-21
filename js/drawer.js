import { analyzeGraph, wouldCreateCycle } from './graph.js';
import {
  esc,
  safeUrl,
  renderAvatar,
  renderGatePill,
  formatShortDate,
  STATUS_LABELS,
  PRIORITY_LABELS,
  HANDOFF_STATUS_LABELS,
} from './ui.js';

export function renderTaskDrawer(drawerEl, state, taskId, ctx) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) {
    drawerEl.innerHTML = '';
    return;
  }

  const byMember = new Map(state.members.map((m) => [m.id, m]));
  const byTask = new Map(state.tasks.map((t) => [t.id, t]));
  const metaMap = analyzeGraph(state.tasks);
  const m = metaMap.get(task.id);
  const taskHandoffs = state.handoffs.filter((h) => h.taskId === task.id);

  // Exclude self and already-linked tasks; mark cycle-creating candidates so the user sees why.
  const depCandidates = state.tasks
    .filter((t) => t.id !== task.id && !(task.blockedBy || []).includes(t.id))
    .map((t) => ({
      task: t,
      causesCycle: wouldCreateCycle(state.tasks, task.id, t.id),
    }));

  const workstreams = [...new Set([...state.tasks.map((t) => t.workstream), 'Platform', 'Design', 'Web', 'Quality', 'Operations'])];

  drawerEl.innerHTML = `
    <div class="drawer-header">
      <div style="min-width:0;flex:1;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
          <span class="task-id">${esc(task.id)}</span>
          ${renderGatePill(m.gateState)}
          ${m.unlockImpact > 0 ? `<span style="font-size:11.5px;font-weight:600;color:var(--accent);">Unblocks ${m.unlockImpact}</span>` : ''}
        </div>
        <h2 style="font-size:17px;line-height:1.3;">${esc(task.title)}</h2>
      </div>
      <button type="button" class="icon-btn" id="drawer-close" aria-label="Close task inspector">&times;</button>
    </div>

    <div class="drawer-body">
      <section>
        <div class="drawer-section-title">Task Details</div>
        <div class="drawer-fields">
          <div class="field field-full">
            <label for="dr-title">Title</label>
            <input id="dr-title" type="text" value="${esc(task.title)}" />
          </div>

          <div class="field">
            <label for="dr-status">Status</label>
            <select id="dr-status">
              ${Object.entries(STATUS_LABELS)
                .map(([k, v]) => `<option value="${k}" ${task.status === k ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="dr-assignee">Owner</label>
            <select id="dr-assignee">
              ${state.members
                .map((mem) => `<option value="${esc(mem.id)}" ${task.assigneeId === mem.id ? 'selected' : ''}>${esc(mem.name)}</option>`)
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="dr-priority">Priority</label>
            <select id="dr-priority">
              ${Object.entries(PRIORITY_LABELS)
                .map(([k, v]) => `<option value="${k}" ${task.priority === k ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="dr-workstream">Workstream</label>
            <select id="dr-workstream">
              ${workstreams
                .map((ws) => `<option value="${esc(ws)}" ${task.workstream === ws ? 'selected' : ''}>${esc(ws)}</option>`)
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="dr-effort">Effort (hours)</label>
            <input id="dr-effort" type="number" min="1" max="120" value="${task.effortHours}" />
          </div>

          <div class="field">
            <label for="dr-due">Due Date</label>
            <input id="dr-due" type="date" value="${esc(task.dueDate || '')}" />
          </div>

          <div class="field field-full">
            <label for="dr-notes">Notes</label>
            <textarea id="dr-notes" placeholder="Scope notes, acceptance criteria, or context…">${esc(task.notes || '')}</textarea>
          </div>
        </div>
      </section>

      <section>
        <div class="drawer-section-title">
          <span>Waiting On (${m.upstreamIds.length})</span>
          <button type="button" class="btn btn-ghost btn-sm" id="dr-copy-nudge" style="height:24px;font-size:11.5px;">Copy Nudge</button>
        </div>

        ${
          m.upstreamIds.length === 0
            ? `<p style="margin:0 0 6px;font-size:12.5px;color:var(--ink-muted);">No upstream task dependencies — clear on internal tasks.</p>`
            : m.upstreamIds
                .map((depId) => {
                  const dep = byTask.get(depId);
                  const isDone = dep?.status === 'done';
                  return `
                    <div class="dep-link-row">
                      <span class="task-id">${esc(depId)}</span>
                      <button type="button" class="link-title" data-jump-task="${esc(depId)}">${esc(dep?.title || depId)}</button>
                      <span class="pill ${isDone ? 'pill-gate-done' : 'pill-gate-waiting'}">${isDone ? 'Done' : 'Open'}</span>
                      <button type="button" class="btn btn-ghost btn-sm" data-rm-dep="${esc(depId)}" style="height:24px;padding:0 6px;color:var(--ink-muted);" aria-label="Remove dependency ${esc(depId)}">&times;</button>
                    </div>
                  `;
                })
                .join('')
        }

        <div class="add-dep-row">
          <select id="dr-add-dep-select" aria-label="Add upstream blocker">
            <option value="">+ Add task this waits on…</option>
            ${depCandidates
              .map(
                ({ task: c, causesCycle }) =>
                  `<option value="${esc(c.id)}">${esc(c.id)} — ${esc(c.title)}${causesCycle ? ' (creates cycle)' : ''}</option>`
              )
              .join('')}
          </select>
          <button type="button" class="btn btn-secondary btn-sm" id="dr-add-dep-btn" style="height:32px;">Link</button>
        </div>
        <div class="drawer-error" id="dr-dep-error" hidden></div>
      </section>

      <section>
        <div class="drawer-section-title">Unblocks Downstream (${m.directDownstreamIds.length})</div>
        ${
          m.directDownstreamIds.length === 0
            ? `<p style="margin:0;font-size:12.5px;color:var(--ink-muted);">No tasks are directly waiting on this task.</p>`
            : m.directDownstreamIds
                .map((downId) => {
                  const down = byTask.get(downId);
                  const dm = metaMap.get(downId);
                  return `
                    <div class="dep-link-row">
                      <span class="task-id">${esc(downId)}</span>
                      <button type="button" class="link-title" data-jump-task="${esc(downId)}">${esc(down?.title || downId)}</button>
                      ${dm ? renderGatePill(dm.gateState) : ''}
                    </div>
                  `;
                })
                .join('')
        }
      </section>

      <section>
        <div class="drawer-section-title">
          <span>External Blocker</span>
          ${
            m.hasExternalBlocker
              ? `<button type="button" class="btn btn-ghost btn-sm" id="dr-clear-ext" style="height:24px;color:var(--risk-fg);">Clear Blocker</button>`
              : ''
          }
        </div>
        ${
          m.hasExternalBlocker
            ? `
              <div class="ext-blocker-card">
                <div style="font-size:12.5px;font-weight:700;color:var(--risk-fg);">Waiting on ${esc(task.externalBlocker.waitingOn)} &middot; ${m.blockedAgeDays}d</div>
                <div style="font-size:12.5px;color:var(--ink-primary);margin-top:4px;">${esc(task.externalBlocker.reason)}</div>
                <div style="font-size:11.5px;color:var(--ink-muted);margin-top:4px;">Flagged since ${esc(formatShortDate(task.externalBlocker.since))}</div>
              </div>
            `
            : `
              <div class="drawer-fields">
                <div class="field field-full">
                  <label for="dr-ext-who">Waiting on (external team / vendor / approver)</label>
                  <input id="dr-ext-who" type="text" placeholder="e.g. Legal Review, Vendor API Team" />
                </div>
                <div class="field field-full">
                  <label for="dr-ext-reason">Reason</label>
                  <input id="dr-ext-reason" type="text" placeholder="e.g. Waiting for signed DPA before staging enablement" />
                </div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="dr-set-ext" style="margin-top:9px;">Flag External Blocker</button>
            `
        }
      </section>

      <section>
        <div class="drawer-section-title">
          <span>Handoff Notes (${taskHandoffs.length})</span>
          <button type="button" class="btn btn-secondary btn-sm" id="dr-new-handoff" style="height:25px;">+ Log Handoff</button>
        </div>
        ${
          taskHandoffs.length === 0
            ? `<p style="margin:0;font-size:12.5px;color:var(--ink-muted);">No handoff notes yet. Log one when passing work to the next owner.</p>`
            : taskHandoffs
                .map((h) => {
                  const from = byMember.get(h.fromMemberId);
                  const to = byMember.get(h.toMemberId);
                  const href = safeUrl(h.link);
                  return `
                    <div class="drawer-handoff">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                        <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;">
                          ${renderAvatar(from, 'sm')} ${esc(from?.name?.split(' ')[0] || '?')} &rarr; ${renderAvatar(to, 'sm')} ${esc(to?.name?.split(' ')[0] || '?')}
                        </span>
                        <span class="pill pill-handoff-${esc(h.status)}">${esc(HANDOFF_STATUS_LABELS[h.status] || h.status)}</span>
                      </div>
                      <p style="margin:0;font-size:12.5px;color:var(--ink-primary);">${esc(h.summary)}</p>
                      ${
                        h.watchouts
                          ? `<p style="margin:6px 0 0;font-size:12px;color:var(--warn-fg);"><strong>Watchout:</strong> ${esc(h.watchouts)}</p>`
                          : ''
                      }
                      <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--ink-muted);">
                        <span>${esc(formatShortDate(h.createdAt))}${href ? ` &middot; <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Link</a>` : ''}</span>
                        ${
                          h.status !== 'accepted'
                            ? `<button type="button" class="btn btn-primary btn-sm" data-dr-accept-ho="${esc(h.id)}" style="height:24px;font-size:11px;">Accept</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </section>

      <section style="border-top:1px solid var(--border);padding-top:14px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;color:var(--ink-muted);">Changes save automatically.</span>
        <button type="button" class="btn btn-danger btn-sm" id="dr-delete-task">Delete Task</button>
      </section>
    </div>
  `;

  drawerEl.querySelector('#drawer-close')?.addEventListener('click', () => ctx.closeDrawer());

  const bindField = (selector, key, transform = (v) => v) => {
    const el = drawerEl.querySelector(selector);
    if (!el) return;
    el.addEventListener('change', () => {
      const value = transform(el.value);
      if (key === 'title' && !String(value).trim()) return;
      ctx.updateTask(task.id, { [key]: value });
    });
  };

  bindField('#dr-title', 'title', (v) => v.trim());
  bindField('#dr-status', 'status');
  bindField('#dr-assignee', 'assigneeId');
  bindField('#dr-priority', 'priority');
  bindField('#dr-workstream', 'workstream');
  bindField('#dr-effort', 'effortHours', (v) => Math.max(1, Number(v) || 1));
  bindField('#dr-due', 'dueDate');
  bindField('#dr-notes', 'notes', (v) => v.trim());

  drawerEl.querySelector('#dr-add-dep-btn')?.addEventListener('click', () => {
    const sel = drawerEl.querySelector('#dr-add-dep-select');
    const errBox = drawerEl.querySelector('#dr-dep-error');
    const blockerId = sel?.value;
    if (!blockerId) return;
    const res = ctx.addDependency(task.id, blockerId);
    if (!res.ok && errBox) {
      errBox.textContent = res.error;
      errBox.hidden = false;
    }
  });

  drawerEl.querySelectorAll('[data-rm-dep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.removeDependency(task.id, btn.dataset.rmDep);
    });
  });

  drawerEl.querySelectorAll('[data-jump-task]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.openDrawer(btn.dataset.jumpTask));
  });

  drawerEl.querySelector('#dr-copy-nudge')?.addEventListener('click', () => ctx.copyNudge(task.id));

  drawerEl.querySelector('#dr-set-ext')?.addEventListener('click', () => {
    const who = drawerEl.querySelector('#dr-ext-who')?.value.trim();
    const reason = drawerEl.querySelector('#dr-ext-reason')?.value.trim();
    if (!who || !reason) {
      ctx.toast('Add both who you are waiting on and the reason.');
      return;
    }
    ctx.setExternalBlocker(task.id, { waitingOn: who, reason });
  });

  drawerEl.querySelector('#dr-clear-ext')?.addEventListener('click', () => {
    ctx.setExternalBlocker(task.id, null);
  });

  drawerEl.querySelector('#dr-new-handoff')?.addEventListener('click', () => {
    ctx.openHandoffModal(task.id);
  });

  drawerEl.querySelectorAll('[data-dr-accept-ho]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.acceptHandoff(btn.dataset.drAcceptHo));
  });

  drawerEl.querySelector('#dr-delete-task')?.addEventListener('click', () => {
    ctx.deleteTask(task.id);
  });
}

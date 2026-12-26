import { analyzeGraph, wouldCreateCycle } from './graph.js';
import {
  PRODUCTS,
  USP_OPTIONS,
  TASK_CATEGORIES,
  getP0TimerState,
  getTaskFlags,
  getTaskFollowUpState,
  getChaseState,
  formatISTTime,
} from './turtil-rules.js';
import {
  esc,
  safeUrl,
  renderPriorityPill,
  renderStatusToggle,
  renderFlags,
  formatShortDate,
} from './ui.js';

export function renderTaskDrawer(drawerEl, state, taskId, ctx) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) {
    drawerEl.innerHTML = '';
    return;
  }

  const now = new Date();
  const byTask = new Map(state.tasks.map((t) => [t.id, t]));
  const metaMap = analyzeGraph(state.tasks);
  const m = metaMap.get(task.id);
  const timerOpts = {
    officeHoursOnly: Boolean(state.settings?.officeHoursSla),
    members: state.members,
  };
  const timer = getP0TimerState(task, now.getTime(), timerOpts);
  const flags = getTaskFlags(task, now, timerOpts);
  const chase = getChaseState(task, state.members, now);
  const links = Array.isArray(task.links) ? task.links : [];

  const depCandidates = state.tasks
    .filter((t) => t.id !== task.id && !(task.blockedBy || []).includes(t.id))
    .map((t) => ({ task: t, causesCycle: wouldCreateCycle(state.tasks, task.id, t.id) }));

  const reportedLabel = task.reportedToSathwik
    ? `Reported${task.reportedToSathwikAt ? ` ${formatISTTime(task.reportedToSathwikAt)} IST` : ''} — re-send`
    : 'Report to Sathwik';

  drawerEl.innerHTML = `
    <div class="drawer-header">
      <div style="min-width:0;flex:1;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <span class="task-id">${esc(task.id)}</span>
          ${renderPriorityPill(task.priority)}
          ${timer ? `<span class="p0-timer-pill is-${timer.level}" data-live-timer="${esc(task.id)}">${esc(timer.shortTimer)} &middot; ${esc(timer.label)}</span>` : ''}
        </div>
        <h2 style="font-size:16.5px;line-height:1.3;">${esc(task.title)}</h2>
        <div style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${renderStatusToggle(task.id, task.status, 'data-dr-toggle-status')}
          <button type="button" class="btn ${task.reportedToSathwik ? 'btn-secondary' : 'btn-primary'} btn-sm" id="dr-report-sathwik">${esc(reportedLabel)}</button>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close" aria-label="Close inspector">&times;</button>
    </div>

    <div class="drawer-body">
      <div>${renderFlags(flags)}</div>

      <section>
        <div class="drawer-section-title">Task Details</div>
        <div class="drawer-fields">
          <div class="field field-full">
            <label for="dr-title">Title</label>
            <input id="dr-title" type="text" value="${esc(task.title)}" />
          </div>
          <div class="field">
            <label for="dr-category">Category</label>
            <select id="dr-category">
              ${TASK_CATEGORIES.map((c) => `<option value="${esc(c)}" ${task.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="dr-priority">Priority</label>
            <select id="dr-priority">
              <option value="P0" ${task.priority === 'P0' ? 'selected' : ''}>P0 (2h SLA)</option>
              <option value="P1" ${task.priority === 'P1' ? 'selected' : ''}>P1</option>
              <option value="P2" ${task.priority === 'P2' ? 'selected' : ''}>P2</option>
            </select>
          </div>
          <div class="field">
            <label for="dr-product">Product</label>
            <select id="dr-product">
              ${PRODUCTS.map((p) => `<option value="${esc(p)}" ${task.product === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="dr-usp">USP</label>
            <select id="dr-usp">
              ${USP_OPTIONS.map((u) => `<option value="${esc(u)}" ${task.usp === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="dr-client">Client / School</label>
            <input id="dr-client" type="text" value="${esc(task.client || '')}" />
          </div>
          <div class="field">
            <label for="dr-owner">Owner</label>
            <select id="dr-owner">
              ${state.members.map((mem) => `<option value="${esc(mem.id)}" ${task.ownerId === mem.id ? 'selected' : ''}>${esc(mem.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="dr-due">Due Date</label>
            <input id="dr-due" type="date" value="${esc(task.dueDate || '')}" />
          </div>
          <div class="field">
            <label for="dr-followup">Next Follow-Up Date</label>
            <div style="display:flex;gap:6px;">
              <input id="dr-followup" type="date" style="flex:1;min-width:0;" value="${esc(task.followUpDate || '')}" />
              <button type="button" class="btn btn-secondary btn-sm" id="dr-tomorrow" title="Push follow-up to tomorrow" style="height:33px;">+1d</button>
            </div>
            ${(() => {
              const fu = getTaskFollowUpState(task, now);
              if (fu?.code === 'MISSED') {
                return `<span style="font-size:11px;color:var(--risk-fg);font-weight:600;">Carried from ${esc(formatShortDate(fu.targetDate))} (${fu.daysLate}d late)</span>`;
              }
              return '';
            })()}
          </div>
          <div class="field field-full" style="flex-direction:row;gap:14px;align-items:center;flex-wrap:wrap;padding-top:2px;">
            <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="dr-req" ${task.hasOnePageReq ? 'checked' : ''} /> 1-Page Req Ready</label>
            <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="dr-sales" ${task.salesBlocker ? 'checked' : ''} /> Sales Blocker</label>
            <label class="checkbox-row" style="margin:0;" title="Toggle if you escalated by phone/call instead of copying text"><input type="checkbox" id="dr-reported-sathwik" ${task.reportedToSathwik ? 'checked' : ''} /> Reported to Sathwik</label>
          </div>
          <div class="field field-full">
            <label for="dr-notes">Notes / Next Action</label>
            <textarea id="dr-notes">${esc(task.notes || '')}</textarea>
          </div>
        </div>
      </section>

      <section>
        <div class="drawer-section-title">
          <span>Waiting On Person (Chase)</span>
          ${chase ? `<span class="flag-chip ${chase.overdue ? 'flag-warn' : 'flag-teal'}">${esc(chase.label)}</span>` : ''}
        </div>
        <div class="drawer-fields" style="grid-template-columns:1.2fr 1fr 0.7fr;">
          <div class="field">
            <label for="dr-waiting-id">Person</label>
            <select id="dr-waiting-id">
              <option value="">(None)</option>
              ${state.members.map((mem) => `<option value="${esc(mem.id)}" ${task.waitingOnId === mem.id ? 'selected' : ''}>${esc(mem.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="dr-asked-at">Asked Date</label>
            <input id="dr-asked-at" type="date" value="${esc(task.askedAt || '')}" />
          </div>
          <div class="field">
            <label for="dr-chase-days">Chase (d)</label>
            <input id="dr-chase-days" type="number" min="1" max="30" value="${esc(task.chaseAfterDays || 2)}" />
          </div>
        </div>
      </section>

      <section>
        <div class="drawer-section-title">Reference Links (${links.length})</div>
        ${
          links.length === 0
            ? `<p style="margin:0 0 6px;font-size:12.5px;color:var(--ink-muted);">Attach Teams message, SharePoint doc, or PR URLs.</p>`
            : links
                .map((l, idx) => {
                  const href = safeUrl(l.url);
                  return `
                    <div class="dep-link-row">
                      ${
                        href
                          ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;">${esc(l.label || href)} &#8599;</a>`
                          : `<span style="flex:1;font-size:12px;color:var(--risk-fg);">${esc(l.label)} (blocked non-http URL)</span>`
                      }
                      <button type="button" class="btn btn-ghost btn-sm" data-rm-link="${idx}" style="height:24px;padding:0 6px;">&times;</button>
                    </div>
                  `;
                })
                .join('')
        }
        <div class="drawer-fields" style="grid-template-columns:1fr 1.6fr auto;gap:6px;margin-top:6px;align-items:end;">
          <div class="field"><label for="dr-link-label">Label</label><input id="dr-link-label" type="text" placeholder="Teams / Doc / PR" /></div>
          <div class="field"><label for="dr-link-url">URL (https://)</label><input id="dr-link-url" type="url" placeholder="https://…" /></div>
          <button type="button" class="btn btn-secondary btn-sm" id="dr-add-link-btn" style="height:33px;">Add</button>
        </div>
      </section>

      <section>
        <div class="drawer-section-title">Waiting On Tasks (${m.upstreamIds.length})</div>
        ${
          m.upstreamIds.length === 0
            ? `<p style="margin:0 0 6px;font-size:12.5px;color:var(--ink-muted);">No upstream dependencies.</p>`
            : m.upstreamIds
                .map((depId) => {
                  const dep = byTask.get(depId);
                  return `
                    <div class="dep-link-row">
                      <span class="task-id">${esc(depId)}</span>
                      <button type="button" class="link-title" data-jump-task="${esc(depId)}">${esc(dep?.title || depId)}</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-rm-dep="${esc(depId)}" style="height:24px;padding:0 6px;">&times;</button>
                    </div>
                  `;
                })
                .join('')
        }
        <div class="add-dep-row">
          <select id="dr-add-dep-select">
            <option value="">+ Add task this waits on…</option>
            ${depCandidates
              .map(({ task: c, causesCycle }) => `<option value="${esc(c.id)}">${esc(c.id)} — ${esc(c.title)}${causesCycle ? ' (creates cycle)' : ''}</option>`)
              .join('')}
          </select>
          <button type="button" class="btn btn-secondary btn-sm" id="dr-add-dep-btn" style="height:32px;">Link</button>
        </div>
        <div class="drawer-error" id="dr-dep-error" hidden></div>
      </section>

      <section>
        <div class="drawer-section-title">
          <span>External Blocker</span>
          ${task.externalBlocker?.active ? `<button type="button" class="btn btn-ghost btn-sm" id="dr-clear-ext" style="height:24px;color:var(--risk-fg);">Clear</button>` : ''}
        </div>
        ${
          task.externalBlocker?.active
            ? `<div class="ext-blocker-card">
                <div style="font-size:12.5px;font-weight:700;color:var(--risk-fg);">Waiting on ${esc(task.externalBlocker.waitingOn)}</div>
                <div style="font-size:12.5px;margin-top:3px;">${esc(task.externalBlocker.reason)}</div>
                <div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">Since ${esc(formatShortDate(task.externalBlocker.since))}</div>
               </div>`
            : `<div class="drawer-fields">
                <div class="field field-full"><label for="dr-ext-who">Waiting on</label><input id="dr-ext-who" type="text" placeholder="e.g. School Admin / Vendor" /></div>
                <div class="field field-full"><label for="dr-ext-reason">Reason</label><input id="dr-ext-reason" type="text" placeholder="e.g. Awaiting logo or API key" /></div>
               </div>
               <button type="button" class="btn btn-secondary btn-sm" id="dr-set-ext" style="margin-top:8px;">Flag Blocker</button>`
        }
      </section>

      <section style="border-top:1px solid var(--border);padding-top:14px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;color:var(--ink-muted);">Auto-saved locally &amp; synced</span>
        <button type="button" class="btn btn-danger btn-sm" id="dr-delete-task">Delete Task</button>
      </section>
    </div>
  `;

  drawerEl.querySelector('#drawer-close')?.addEventListener('click', () => ctx.closeDrawer());
  drawerEl.querySelector('[data-dr-toggle-status]')?.addEventListener('change', (e) => ctx.setTaskStatus(task.id, e.target.value));
  drawerEl.querySelector('#dr-report-sathwik')?.addEventListener('click', () => ctx.copyP0Escalation(task.id));

  const bind = (sel, key, fn = (v) => v, opts = {}) => {
    drawerEl.querySelector(sel)?.addEventListener('change', (e) => {
      const val = fn(e.target.type === 'checkbox' ? e.target.checked : e.target.value);
      ctx.updateTask(task.id, { [key]: val }, opts);
    });
  };
  bind('#dr-title', 'title', (v) => v.trim());
  bind('#dr-category', 'category');
  bind('#dr-priority', 'priority');
  bind('#dr-product', 'product');
  bind('#dr-usp', 'usp');
  bind('#dr-client', 'client', (v) => v.trim(), { silent: true });
  bind('#dr-owner', 'ownerId');
  bind('#dr-due', 'dueDate');
  bind('#dr-followup', 'followUpDate');
  bind('#dr-req', 'hasOnePageReq');
  bind('#dr-sales', 'salesBlocker');
  bind('#dr-notes', 'notes', (v) => v.trim(), { silent: true });
  bind('#dr-waiting-id', 'waitingOnId');
  bind('#dr-asked-at', 'askedAt');
  bind('#dr-chase-days', 'chaseAfterDays', (v) => Math.max(1, Number(v) || 2));

  drawerEl.querySelector('#dr-reported-sathwik')?.addEventListener('change', (e) => {
    const checked = e.target.checked;
    ctx.updateTask(task.id, {
      reportedToSathwik: checked,
      reportedToSathwikAt: checked ? (task.reportedToSathwikAt || new Date().toISOString()) : null,
    });
  });

  drawerEl.querySelector('#dr-tomorrow')?.addEventListener('click', () => {
    ctx.pushTaskFollowUpTomorrow(task.id);
  });

  drawerEl.querySelector('#dr-add-link-btn')?.addEventListener('click', () => {
    const lbl = drawerEl.querySelector('#dr-link-label')?.value.trim();
    const url = drawerEl.querySelector('#dr-link-url')?.value.trim();
    if (!url || !safeUrl(url)) {
      return ctx.toast('Enter a valid https:// or http:// URL.');
    }
    ctx.addTaskLink(task.id, lbl || url, url);
  });
  drawerEl.querySelectorAll('[data-rm-link]').forEach((b) =>
    b.addEventListener('click', () => ctx.removeTaskLink(task.id, Number(b.dataset.rmLink)))
  );

  drawerEl.querySelector('#dr-add-dep-btn')?.addEventListener('click', () => {
    const id = drawerEl.querySelector('#dr-add-dep-select')?.value;
    const err = drawerEl.querySelector('#dr-dep-error');
    if (!id) return;
    const res = ctx.addDependency(task.id, id);
    if (!res.ok && err) {
      err.textContent = res.error;
      err.hidden = false;
    }
  });
  drawerEl.querySelectorAll('[data-rm-dep]').forEach((b) => b.addEventListener('click', () => ctx.removeDependency(task.id, b.dataset.rmDep)));
  drawerEl.querySelectorAll('[data-jump-task]').forEach((b) => b.addEventListener('click', () => ctx.openDrawer(b.dataset.jumpTask)));
  drawerEl.querySelector('#dr-set-ext')?.addEventListener('click', () => {
    const who = drawerEl.querySelector('#dr-ext-who')?.value.trim();
    const reason = drawerEl.querySelector('#dr-ext-reason')?.value.trim();
    if (!who || !reason) return ctx.toast('Add both who you are waiting on and reason.');
    ctx.setExternalBlocker(task.id, { waitingOn: who, reason });
  });
  drawerEl.querySelector('#dr-clear-ext')?.addEventListener('click', () => ctx.setExternalBlocker(task.id, null));
  drawerEl.querySelector('#dr-delete-task')?.addEventListener('click', () => ctx.deleteTask(task.id));
}

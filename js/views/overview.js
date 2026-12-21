import {
  analyzeGraph,
  getTopBottlenecks,
  calculateTeamWorkload,
} from '../graph.js';
import {
  esc,
  renderAvatar,
  renderGatePill,
  formatDueTag,
  LOAD_LABELS,
  HANDOFF_STATUS_LABELS,
} from '../ui.js';

export function renderOverview(container, state, ctx) {
  const { tasks, members, handoffs } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const meta = analyzeGraph(tasks);
  const bottlenecks = getTopBottlenecks(tasks, meta, 5);
  const workloads = calculateTeamWorkload(members, tasks, meta).sort(
    (a, b) => b.utilization - a.utilization
  );

  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const readyCount = tasks.filter((t) => meta.get(t.id)?.gateState === 'ready').length;
  const blockedOrRiskCount = tasks.filter((t) => {
    const g = meta.get(t.id)?.gateState;
    return g === 'blocked' || g === 'at_risk';
  }).length;
  const externalCount = tasks.filter((t) => meta.get(t.id)?.hasExternalBlocker).length;
  const overloadedMembers = workloads.filter((w) => w.loadStatus === 'overloaded');
  const pendingHandoffs = handoffs.filter((h) => h.status !== 'accepted');

  const query = ctx.search.trim().toLowerCase();
  const visibleBottlenecks = query
    ? bottlenecks.filter((b) => {
        const owner = byMember.get(b.task.assigneeId)?.name || '';
        return `${b.task.id} ${b.task.title} ${b.task.workstream} ${owner} ${b.task.externalBlocker?.reason || ''}`
          .toLowerCase()
          .includes(query);
      })
    : bottlenecks;

  container.innerHTML = `
    <section class="metrics-row" aria-label="Coordination metrics">
      <button type="button" class="metric-card" data-nav="tasks" data-filter="blocked_risk">
        <div class="metric-label">Blocked / At Risk</div>
        <div class="metric-value ${blockedOrRiskCount > 0 ? 'is-risk' : 'is-ok'}">${blockedOrRiskCount}</div>
        <div class="metric-foot">${externalCount} external blocker${externalCount === 1 ? '' : 's'}</div>
      </button>

      <button type="button" class="metric-card" data-nav="tasks" data-filter="ready">
        <div class="metric-label">Ready to Execute</div>
        <div class="metric-value is-ok">${readyCount}</div>
        <div class="metric-foot">${doneCount} of ${tasks.length} tasks completed</div>
      </button>

      <button type="button" class="metric-card" data-nav="team">
        <div class="metric-label">Overloaded Members</div>
        <div class="metric-value ${overloadedMembers.length > 0 ? 'is-warn' : 'is-ok'}">${overloadedMembers.length}</div>
        <div class="metric-foot">${
          overloadedMembers.length > 0
            ? `${esc(overloadedMembers[0].member.name)} at ${overloadedMembers[0].utilization}%`
            : 'All teammates within capacity'
        }</div>
      </button>

      <button type="button" class="metric-card" data-nav="handoffs">
        <div class="metric-label">Open Handoffs</div>
        <div class="metric-value">${pendingHandoffs.length}</div>
        <div class="metric-foot">${pendingHandoffs.filter((h) => h.status === 'needs_info').length} needing info</div>
      </button>
    </section>

    <div class="overview-grid">
      <section class="surface" aria-labelledby="bottlenecks-heading">
        <div class="surface-header">
          <div>
            <h2 class="surface-title" id="bottlenecks-heading">Highest-Impact Bottlenecks</h2>
            <p class="surface-sub">Tasks ranked by downstream work they unlock and active blocker risk</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="map">Open Map</button>
        </div>

        <div class="bottleneck-list">
          ${
            visibleBottlenecks.length === 0
              ? `<div class="empty-state"><strong>No active bottlenecks</strong>All dependency chains are clear${query ? ' for your search' : ''}.</div>`
              : visibleBottlenecks
                  .map(({ task, meta: m }) => {
                    const owner = byMember.get(task.assigneeId);
                    return `
                      <article class="bottleneck-item">
                        <div class="bottleneck-main" data-open-task="${esc(task.id)}">
                          <div class="bottleneck-head">
                            <span class="task-id">${esc(task.id)}</span>
                            <span class="bottleneck-title">${esc(task.title)}</span>
                            ${renderGatePill(m.gateState)}
                          </div>
                          <div class="bottleneck-desc">
                            <span class="owner-cell">${renderAvatar(owner, 'sm')} ${esc(owner?.name || 'Unassigned')}</span>
                            <span class="pill-stream">${esc(task.workstream)}</span>
                            ${formatDueTag(task.dueDate, m.dueDelta, false)}
                            ${
                              m.unlockImpact > 0
                                ? `<span class="impact-callout">Unblocks ${m.unlockImpact} task${m.unlockImpact === 1 ? '' : 's'}</span>`
                                : ''
                            }
                          </div>
                          ${
                            m.hasExternalBlocker
                              ? `<div class="ext-reason">External: ${esc(task.externalBlocker.reason)} · waiting on ${esc(task.externalBlocker.waitingOn)} (${m.blockedAgeDays}d)</div>`
                              : ''
                          }
                        </div>
                        <div class="bottleneck-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-nudge-task="${esc(task.id)}" title="Copy follow-up message">Nudge</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-mark-done="${esc(task.id)}" title="Mark task complete">Done</button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')
          }
        </div>
      </section>

      <div class="stack">
        <section class="surface" aria-labelledby="load-heading">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="load-heading">Team Capacity Snapshot</h2>
              <p class="surface-sub">Allocated hours across active tasks</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="team">Rebalance</button>
          </div>
          <div class="surface-body">
            ${workloads
              .map(
                (w) => `
                  <div class="load-row">
                    <div class="load-row-top">
                      <div class="load-person">
                        ${renderAvatar(w.member, 'sm')}
                        <div>
                          <div class="load-name">${esc(w.member.name)}</div>
                          <div class="load-role">${esc(w.member.role)} · ${w.activeTasks.length} active${w.blockedTasks.length ? `, ${w.blockedTasks.length} blocked` : ''}</div>
                        </div>
                      </div>
                      <div class="load-numbers">
                        <strong>${w.allocatedHours}h</strong>/${w.capacityHours}h · ${w.utilization}%
                      </div>
                    </div>
                    <div class="load-track" role="progressbar" aria-valuenow="${w.utilization}" aria-valuemin="0" aria-valuemax="120" aria-label="${esc(w.member.name)} workload ${LOAD_LABELS[w.loadStatus]}">
                      <div class="load-fill ${w.loadStatus}" style="width:${Math.min(100, w.utilization)}%"></div>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>

        <section class="surface" aria-labelledby="pending-handoffs-heading">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="pending-handoffs-heading">Pending Handoffs</h2>
              <p class="surface-sub">Awaiting owner confirmation or open info</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-new-handoff>+ Log</button>
          </div>
          <div class="surface-body">
            ${
              pendingHandoffs.length === 0
                ? `<div class="empty-state"><strong>All caught up</strong>No pending handoffs waiting for acceptance.</div>`
                : pendingHandoffs
                    .slice(0, 3)
                    .map((h) => {
                      const from = byMember.get(h.fromMemberId);
                      const to = byMember.get(h.toMemberId);
                      const task = byTask.get(h.taskId);
                      return `
                        <div class="compact-handoff">
                          <div class="handoff-route">
                            <span>${esc(task?.id || h.taskId)}: ${esc(from?.name || 'Unknown')} &rarr; ${esc(to?.name || 'Unknown')}</span>
                            <span class="pill pill-handoff-${esc(h.status)}">${esc(HANDOFF_STATUS_LABELS[h.status] || h.status)}</span>
                          </div>
                          <p class="handoff-summary">${esc(h.summary)}</p>
                          <div style="display:flex;gap:6px;">
                            <button type="button" class="btn btn-primary btn-sm" data-accept-handoff="${esc(h.id)}">Accept</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-open-task="${esc(h.taskId)}">View Task</button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </section>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.dataset.nav;
      const filter = el.dataset.filter || null;
      ctx.navigate(target, filter ? { taskGate: filter } : {});
    });
  });

  container.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.openDrawer(el.dataset.openTask));
  });

  container.querySelectorAll('[data-nudge-task]').forEach((el) => {
    el.addEventListener('click', () => ctx.copyNudge(el.dataset.nudgeTask));
  });

  container.querySelectorAll('[data-mark-done]').forEach((el) => {
    el.addEventListener('click', () => ctx.markTaskDone(el.dataset.markDone));
  });

  container.querySelectorAll('[data-accept-handoff]').forEach((el) => {
    el.addEventListener('click', () => ctx.acceptHandoff(el.dataset.acceptHandoff));
  });

  container.querySelector('[data-new-handoff]')?.addEventListener('click', () => {
    ctx.openHandoffModal();
  });
}

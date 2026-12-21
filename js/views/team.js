import { analyzeGraph, calculateTeamWorkload } from '../graph.js';
import { esc, renderAvatar, renderGatePill, LOAD_LABELS } from '../ui.js';

export function renderTeamView(container, state, ctx) {
  const { members, tasks } = state;
  const meta = analyzeGraph(tasks);
  const workloads = calculateTeamWorkload(members, tasks, meta);
  const query = ctx.search.trim().toLowerCase();

  const totalAllocated = workloads.reduce((s, w) => s + w.allocatedHours, 0);
  const totalCapacity = workloads.reduce((s, w) => s + w.capacityHours, 0);
  const avgUtil = totalCapacity > 0 ? Math.round((totalAllocated / totalCapacity) * 100) : 0;

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        Team load: <strong>${totalAllocated}h / ${totalCapacity}h</strong> (${avgUtil}% allocated) &middot; Drag any task card to another teammate to rebalance.
      </div>
      <button type="button" class="btn btn-secondary btn-sm" id="btn-add-member">+ Add Member</button>
    </div>

    <div class="team-grid">
      ${workloads
        .map((w) => {
          const cards = w.activeTasks.filter((t) => {
            if (!query) return true;
            return `${t.id} ${t.title} ${t.workstream} ${w.member.name}`.toLowerCase().includes(query);
          });

          const loadPillStyle =
            w.loadStatus === 'overloaded'
              ? 'background:var(--risk-bg);color:var(--risk-fg);border-color:var(--risk-border);'
              : w.loadStatus === 'heavy'
              ? 'background:var(--warn-bg);color:var(--warn-fg);border-color:var(--warn-border);'
              : w.loadStatus === 'balanced'
              ? 'background:var(--ok-bg);color:var(--ok-fg);border-color:var(--ok-border);'
              : 'background:var(--neutral-bg);color:var(--neutral-fg);border-color:var(--neutral-border);';

          return `
            <section class="team-col ${w.loadStatus === 'overloaded' ? 'is-overloaded' : ''}" data-drop-member="${esc(w.member.id)}" aria-label="${esc(w.member.name)} workload">
              <div class="team-col-header">
                <div class="team-col-head-top">
                  <div class="load-person">
                    ${renderAvatar(w.member, 'md')}
                    <div>
                      <div class="load-name" style="font-size:14px;">${esc(w.member.name)}</div>
                      <div class="load-role">${esc(w.member.role)} &middot; ${esc(w.member.team)}</div>
                    </div>
                  </div>
                  <span class="pill" style="${loadPillStyle}">${esc(LOAD_LABELS[w.loadStatus])}</span>
                </div>

                <div class="team-meta-row">
                  <span><strong>${w.allocatedHours}h</strong> assigned (${w.utilization}%)</span>
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--ink-muted);">
                    Cap
                    <input type="number" min="4" max="80" step="2" class="cap-input" data-cap-member="${esc(w.member.id)}" value="${w.capacityHours}" aria-label="Weekly capacity hours for ${esc(w.member.name)}" />h
                  </label>
                </div>

                <div class="load-track">
                  <div class="load-fill ${w.loadStatus}" style="width:${Math.min(100, w.utilization)}%"></div>
                </div>

                <div class="team-stats-strip">
                  <span>${w.activeTasks.length} active &middot; ${w.completedTasks.length} done</span>
                  <span>${w.blockedTasks.length} blocked &middot; ${w.unblockingTasks.length} blocking</span>
                </div>
              </div>

              <div class="team-task-list">
                ${
                  cards.length === 0
                    ? `<div class="empty-state" style="padding:20px 10px;">${w.activeTasks.length === 0 ? 'No active tasks — available to pick up work.' : 'No tasks match search.'}</div>`
                    : cards
                        .map((t) => {
                          const m = meta.get(t.id);
                          return `
                            <article class="team-task-card" draggable="true" data-drag-task="${esc(t.id)}" data-open-task="${esc(t.id)}">
                              <div class="team-card-top">
                                <span class="task-id">${esc(t.id)}</span>
                                ${renderGatePill(m.gateState)}
                              </div>
                              <div class="team-card-title">${esc(t.title)}</div>
                              <div class="team-card-foot">
                                <span style="font-family:var(--font-mono);">${t.effortHours}h &middot; ${esc(t.workstream)}</span>
                                ${m.unlockImpact > 0 ? `<span style="color:var(--accent);font-weight:600;">Unblocks ${m.unlockImpact}</span>` : `<span>${esc(t.priority)}</span>`}
                              </div>
                            </article>
                          `;
                        })
                        .join('')
                }
              </div>
            </section>
          `;
        })
        .join('')}
    </div>
  `;

  container.querySelector('#btn-add-member')?.addEventListener('click', () => {
    ctx.openAddMemberModal();
  });

  container.querySelectorAll('[data-cap-member]').forEach((input) => {
    input.addEventListener('change', (e) => {
      ctx.updateCapacity(input.dataset.capMember, Number(e.target.value));
    });
  });

  container.querySelectorAll('[data-open-task]').forEach((card) => {
    card.addEventListener('click', () => ctx.openDrawer(card.dataset.openTask));
  });

  // Drag & Drop task reassignment between teammates
  let draggedTaskId = null;

  container.querySelectorAll('[data-drag-task]').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      draggedTaskId = card.dataset.dragTask;
      card.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggedTaskId);
    });
    card.addEventListener('dragend', () => {
      draggedTaskId = null;
      card.classList.remove('is-dragging');
      container.querySelectorAll('.team-col').forEach((c) => c.classList.remove('is-drop-target'));
    });
  });

  container.querySelectorAll('[data-drop-member]').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      col.classList.add('is-drop-target');
    });
    col.addEventListener('dragleave', (e) => {
      if (!col.contains(e.relatedTarget)) {
        col.classList.remove('is-drop-target');
      }
    });
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('is-drop-target');
      const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
      const memberId = col.dataset.dropMember;
      if (taskId && memberId) {
        ctx.reassignTask(taskId, memberId);
      }
    });
  });
}

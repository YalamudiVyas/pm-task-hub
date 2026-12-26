import {
  DAILY_CHECKPOINTS,
  USPS,
  getISTMinutesNow,
  getNextCheckpointId,
  getP0TimerState,
  getTaskFlags,
  getTaskFollowUpState,
  getRequirementFlags,
  getSalesBlockerFlags,
  getAttendanceStats,
  getWeeklyCheckpointStreak,
  buildWaitingOnGroups,
  isSalesBlocker,
  isDone,
  isOpen,
  formatTime12h,
  todayISO,
} from '../turtil-rules.js';
import {
  esc,
  renderAvatar,
  renderPriorityPill,
  renderStatusToggle,
  renderFlags,
  formatShortDate,
} from '../ui.js';

export function renderDashboard(container, state, ctx) {
  const now = new Date();
  const nowMs = now.getTime();
  const today = todayISO(now);
  const byMember = new Map(state.members.map((m) => [m.id, m]));
  const timerOpts = {
    officeHoursOnly: Boolean(state.settings?.officeHoursSla),
    members: state.members,
  };

  const openTasks = state.tasks.filter((t) => isOpen(t));
  const openP0s = openTasks.filter((t) => t.priority === 'P0');
  const breachedP0s = openP0s.filter((t) => getP0TimerState(t, nowMs, timerOpts)?.shouldEscalate);
  const unescalatedBreached = breachedP0s.filter((t) => !t.reportedToSathwik);
  const missedFollowUps = openTasks.filter((t) => getTaskFollowUpState(t, now)?.code === 'MISSED');
  const dueTodayFollowUps = openTasks.filter((t) => getTaskFollowUpState(t, now)?.code === 'DUE_TODAY');
  const salesBlockers = state.salesItems.filter((s) => isSalesBlocker(s));
  const pendingReqs = state.requirements.filter((r) => isOpen(r));

  // P1-4: School card counts MUST come from state.schools (not tasks!).
  const updatedTodayCount = state.schools.filter((s) => s.lastUpdated === today).length;
  const scInProgress = state.schools.filter((s) => s.status === 'In Progress').length;
  const scDone = state.schools.filter((s) => isDone(s)).length;

  const ist = getISTMinutesNow(now);
  const nextCpId = getNextCheckpointId(now);
  const checkedMap = state.routine?.checked || {};
  const streak = getWeeklyCheckpointStreak(state.routineLog || [], today);
  const waitingGroups = buildWaitingOnGroups(state, now);
  const archiveCount = Array.isArray(state.reportArchive) ? state.reportArchive.length : 0;

  // Priority queue: P0s first, then carried-forward missed follow-ups, then In Progress, then due today
  const queue = [...openTasks]
    .sort((a, b) => {
      const pOrder = { P0: 0, P1: 1, P2: 2 };
      const pDiff = (pOrder[a.priority] ?? 2) - (pOrder[b.priority] ?? 2);
      if (pDiff !== 0) return pDiff;
      const fa = getTaskFollowUpState(a, now)?.daysLate || 0;
      const fb = getTaskFollowUpState(b, now)?.daysLate || 0;
      if (fb !== fa) return fb - fa;
      return getTaskFlags(b, now, timerOpts).length - getTaskFlags(a, now, timerOpts).length;
    })
    .slice(0, 6);

  // 6-USP adoption across all schools
  const uspStats = USPS.map((usp) => {
    const count = state.schools.filter((s) => (s.activeUsps || []).includes(usp)).length;
    const pct = state.schools.length > 0 ? Math.round((count / state.schools.length) * 100) : 0;
    return { usp, count, pct };
  });

  const officeSlaOn = Boolean(state.settings?.officeHoursSla);
  const notifOn = Boolean(state.settings?.browserNotifications);

  container.innerHTML = `
    <section class="metrics-row" aria-label="Turtil daily metrics">
      <button type="button" class="metric-card" data-nav="tasks" data-preset="p0">
        <div class="metric-label">Open P0s (2h SLA${officeSlaOn ? ' · Office Hrs' : ''})</div>
        <div class="metric-value ${unescalatedBreached.length > 0 ? 'is-risk' : openP0s.length > 0 ? 'is-warn' : 'is-ok'}">${openP0s.length}</div>
        <div class="metric-foot">${
          breachedP0s.length > 0
            ? `${breachedP0s.length} >2h (${unescalatedBreached.length} not yet escalated)`
            : 'All within 2-hour SLA'
        }</div>
      </button>

      <button type="button" class="metric-card" data-nav="tasks" data-preset="due">
        <div class="metric-label">Due &amp; Missed Follow-Ups</div>
        <div class="metric-value ${missedFollowUps.length > 0 ? 'is-risk' : dueTodayFollowUps.length > 0 ? 'is-warn' : 'is-ok'}">${missedFollowUps.length + dueTodayFollowUps.length}</div>
        <div class="metric-foot">${missedFollowUps.length} missed (carried) &middot; ${dueTodayFollowUps.length} today</div>
      </button>

      <button type="button" class="metric-card" data-nav="sales">
        <div class="metric-label">Sales Onboarding Blockers</div>
        <div class="metric-value ${salesBlockers.length > 0 ? 'is-risk' : 'is-ok'}">${salesBlockers.length}</div>
        <div class="metric-foot">Unsupported features w/ launch dates</div>
      </button>

      <button type="button" class="metric-card" data-nav="usage">
        <div class="metric-label">Schools Reported Today</div>
        <div class="metric-value ${updatedTodayCount < state.schools.length ? 'is-warn' : 'is-ok'}">${updatedTodayCount}/${state.schools.length}</div>
        <div class="metric-foot">${scInProgress} In Progress &middot; ${scDone} Done</div>
      </button>
    </section>

    <section class="surface dash-action-bar" style="margin-bottom:18px;padding:12px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;font-size:12.5px;color:var(--ink-secondary);">
        <label class="checkbox-row" style="margin:0;gap:6px;cursor:pointer;" title="Pause 2h P0 SLA clock outside Mon–Sat 10:00–19:30 IST">
          <input type="checkbox" id="chk-office-sla" ${officeSlaOn ? 'checked' : ''} />
          Office-hrs P0 clock
        </label>
        <label class="checkbox-row" style="margin:0;gap:6px;cursor:pointer;" title="Opt-in browser notifications at IST checkpoints and 30m before P0 SLA breach (tab open)">
          <input type="checkbox" id="chk-browser-notif" ${notifOn ? 'checked' : ''} />
          Browser nudges
        </label>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-recurring">Recurring (${(state.recurringTasks || []).length})</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-report-archive">Report Archive (${archiveCount})</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-close-day" title="Snapshot all schools into usage log, copy Report to Sathwik, and archive it">Close the Day</button>
      </div>
    </section>

    <div class="overview-grid">
      <div class="stack">
        <section class="surface" aria-labelledby="p0-queue-title">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="p0-queue-title">Priority P0s, Missed &amp; Due Follow-Ups</h2>
              <p class="surface-sub">Missed tasks automatically carry forward here until marked Done or pushed forward</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-nav="tasks">Full Log</button>
          </div>
          <div class="bottleneck-list">
            ${
              queue.length === 0
                ? `<div class="empty-state"><strong>Everything is Done</strong>No open tasks or P0s right now.</div>`
                : queue
                    .map((task) => {
                      const owner = byMember.get(task.ownerId);
                      const timer = getP0TimerState(task, nowMs, timerOpts);
                      const flags = getTaskFlags(task, now, timerOpts);
                      const fu = getTaskFollowUpState(task, now);
                      return `
                        <article class="bottleneck-item" style="${fu?.code === 'MISSED' ? 'background:#fff9f8;' : ''}">
                          <div class="bottleneck-main" data-open-task="${esc(task.id)}">
                            <div class="bottleneck-head">
                              <span class="task-id">${esc(task.id)}</span>
                              ${renderPriorityPill(task.priority)}
                              <span class="bottleneck-title">${esc(task.title)}</span>
                              ${
                                timer
                                  ? `<span class="p0-timer-pill is-${timer.level}" data-live-timer="${esc(task.id)}">${esc(timer.shortTimer)} &middot; ${esc(timer.label)}</span>`
                                  : ''
                              }
                            </div>
                            <div class="bottleneck-desc" style="margin-top:6px;">
                              <span class="owner-cell">${renderAvatar(owner, 'sm')} ${esc(owner?.name || 'Open')}</span>
                              <span class="pill-stream">${esc(task.product)}</span>
                              <span class="pill-stream">${esc(task.client)}</span>
                              ${
                                fu?.code === 'MISSED'
                                  ? `<span style="font-size:11.5px;color:var(--risk-fg);font-weight:600;">Carried from ${esc(formatShortDate(fu.targetDate))}</span>`
                                  : ''
                              }
                              ${renderFlags(flags)}
                            </div>
                          </div>
                          <div class="bottleneck-actions">
                            ${
                              fu?.code === 'MISSED' || fu?.code === 'DUE_TODAY'
                                ? `<button type="button" class="btn btn-ghost btn-sm" data-tomorrow-task="${esc(task.id)}" title="Push follow-up to tomorrow">+1d</button>`
                                : ''
                            }
                            <button type="button" class="btn btn-secondary btn-sm" data-escalate-task="${esc(task.id)}" title="Copy Sathwik escalation text">${task.reportedToSathwik ? 'Re-send' : 'Report'}</button>
                            ${renderStatusToggle(task.id, task.status, 'data-toggle-task')}
                          </div>
                        </article>
                      `;
                    })
                    .join('')
            }
          </div>
        </section>

        <section class="surface" aria-labelledby="waiting-title">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="waiting-title">Waiting on Others</h2>
              <p class="surface-sub">Sorted by oldest pending response across tasks &amp; requirements</p>
            </div>
            <span class="pill-stream">${waitingGroups.reduce((s, g) => s + g.entries.length, 0)} open</span>
          </div>
          <div class="surface-body">
            ${
              waitingGroups.length === 0
                ? `<div class="empty-state" style="padding:16px 0;"><strong>No pending chases</strong>Set "Waiting on" inside any task inspector or requirement card.</div>`
                : waitingGroups
                    .map((g) => `
                      <div class="compact-handoff">
                        <div class="handoff-route">
                          <span>${esc(g.waitingOnName)} &middot; <span class="pill-stream">${g.entries.length} item${g.entries.length === 1 ? '' : 's'}</span></span>
                          <button type="button" class="btn btn-secondary btn-sm" data-copy-chase="${esc(g.waitingOnId)}">Copy nudge</button>
                        </div>
                        <div style="font-size:12px;color:var(--ink-secondary);margin-top:5px;">
                          ${g.entries
                            .slice(0, 3)
                            .map((e) => `<div>&bull; <span class="task-id">${esc(e.item.id)}</span> ${esc(e.item.title)} <strong style="${e.chase.overdue ? 'color:var(--risk-fg);' : ''}">(${e.chase.daysWaiting}d)</strong></div>`)
                            .join('')}
                        </div>
                      </div>
                    `)
                    .join('')
            }
          </div>
        </section>

        <section class="surface" aria-labelledby="usp-coverage-title">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="usp-coverage-title">Turtil 6-USP Adoption Across Schools</h2>
              <p class="surface-sub">Live count from School Usage sheet (${state.schools.length} schools tracked)</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="usage">Update Usage</button>
          </div>
          <div class="surface-body">
            ${uspStats
              .map(
                (u) => `
                  <div class="load-row">
                    <div class="load-row-top">
                      <span class="load-name">${esc(u.usp)}</span>
                      <span class="load-numbers"><strong>${u.count}/${state.schools.length}</strong> schools (${u.pct}%)</span>
                    </div>
                    <div class="load-track">
                      <div class="load-fill ${u.pct >= 75 ? 'balanced' : u.pct >= 45 ? 'heavy' : 'overloaded'}" style="width:${u.pct}%"></div>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>
      </div>

      <div class="stack">
        ${(() => {
          const attEntry = (state.attendance || []).find((a) => a.date === ist.dateKey) || {
            date: ist.dateKey,
            checkIn: '',
            checkOut: '',
            mode: 'Office',
          };
          const attSt = getAttendanceStats(attEntry);
          const pillCls =
            attSt.status === 'Complete'
              ? 'pill-att-complete'
              : attSt.status === 'Checked In'
              ? 'pill-att-in'
              : attSt.status === 'Leave'
              ? 'pill-att-leave'
              : 'pill-att-none';
          return `
            <section class="surface" aria-labelledby="dash-att-title">
              <div class="surface-header" style="padding:13px 18px;">
                <div>
                  <h2 class="surface-title" id="dash-att-title">Today's Attendance</h2>
                  <p class="surface-sub">${
                    attEntry.checkIn
                      ? `In: <strong>${esc(formatTime12h(attEntry.checkIn))}</strong>${attEntry.checkOut ? ` &middot; Out: <strong>${esc(formatTime12h(attEntry.checkOut))}</strong>` : ''} &middot; ${esc(attSt.workedLabel)}`
                      : 'Office hours: 10:00 AM &ndash; 7:30 PM IST'
                  }</p>
                </div>
                <span class="pill ${pillCls}">${esc(attSt.status)}</span>
              </div>
              <div class="surface-body" style="padding:12px 18px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <button type="button" class="btn btn-primary btn-sm" id="dash-btn-checkin">Check In</button>
                <button type="button" class="btn btn-secondary btn-sm" id="dash-btn-checkout">Check Out</button>
                <button type="button" class="btn btn-ghost btn-sm" data-nav="attendance" style="margin-left:auto;">Full Log</button>
              </div>
            </section>
          `;
        })()}

        <section class="surface" aria-labelledby="routine-title">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="routine-title">Daily Routine Checkpoints (IST)</h2>
              <p class="surface-sub">
                Now: <strong>${esc(ist.label)}</strong> &middot; This week: <strong>${streak.hit}/${streak.total}</strong> hit
              </p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-morning">Morning Brief</button>
          </div>
          <div class="surface-body">
            <div class="routine-list">
              ${DAILY_CHECKPOINTS.map((cp) => {
                const isChecked = Boolean(checkedMap[cp.id]);
                const isCurrent = !isChecked && cp.id === nextCpId;
                return `
                  <label class="routine-item ${isCurrent ? 'is-current' : ''} ${isChecked ? 'is-checked' : ''}">
                    <input type="checkbox" data-toggle-cp="${esc(cp.id)}" ${isChecked ? 'checked' : ''} style="margin-top:3px;" />
                    <div>
                      <div class="routine-time">${esc(cp.label)}</div>
                      <div class="routine-phase">${esc(cp.phase)}</div>
                    </div>
                    <div class="routine-desc">${esc(cp.title)}</div>
                  </label>
                `;
              }).join('')}
            </div>
          </div>
        </section>

        <section class="surface" aria-labelledby="action-alerts-title">
          <div class="surface-header">
            <div>
              <h2 class="surface-title" id="action-alerts-title">Action Queue: Req Gate &amp; Sales</h2>
              <p class="surface-sub">Auto-flagged approvals and onboarding risks</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="requirements">Open Gate</button>
          </div>
          <div class="surface-body">
            ${[
              ...pendingReqs
                .filter((r) => getRequirementFlags(r, { members: state.members, now }).length > 0)
                .slice(0, 3)
                .map(
                  (r) => `
                    <div class="compact-handoff">
                      <div class="handoff-route">
                        <span>${esc(r.id)}: ${esc(r.title)}</span>
                      </div>
                      <div style="margin:5px 0 8px;">${renderFlags(getRequirementFlags(r, { members: state.members, now }))}</div>
                      ${
                        r.venuApproved && !r.taggedKumarAnanya
                          ? `<button type="button" class="btn btn-primary btn-sm" data-copy-req-tag="${esc(r.id)}">Copy @Kumar @Ananya Tag</button>`
                          : `<button type="button" class="btn btn-secondary btn-sm" data-nav="requirements">Review Gate</button>`
                      }
                    </div>
                  `
                ),
              ...salesBlockers.slice(0, 2).map(
                (s) => `
                  <div class="compact-handoff">
                    <div class="handoff-route">
                      <span>${esc(s.client)} — ${esc(s.feature)}</span>
                    </div>
                    <div style="margin:5px 0 8px;">${renderFlags(getSalesBlockerFlags(s, now))}</div>
                    <button type="button" class="btn btn-secondary btn-sm" data-nav="sales">Open Sales Tracker</button>
                  </div>
                `
              ),
            ].join('') || `<div class="empty-state"><strong>Clear queue</strong>No pending approvals or sales blockers.</div>`}
          </div>
        </section>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const preset = el.dataset.preset;
      const opts = {};
      if (preset === 'p0') opts.taskPriority = 'P0';
      if (preset === 'not_done') opts.taskStatus = 'Not Done';
      if (preset === 'due') opts.taskDueOnly = true;
      ctx.navigate(el.dataset.nav, opts);
    });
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

  container.querySelectorAll('[data-copy-chase]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyWaitingOnNudge(btn.dataset.copyChase));
  });

  container.querySelectorAll('[data-toggle-cp]').forEach((chk) => {
    chk.addEventListener('change', () => ctx.toggleCheckpoint(chk.dataset.toggleCp));
  });

  container.querySelectorAll('[data-copy-req-tag]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyTeamsTag(btn.dataset.copyReqTag));
  });

  container.querySelector('#btn-copy-morning')?.addEventListener('click', () => ctx.copyMorningBrief());
  container.querySelector('#dash-btn-checkin')?.addEventListener('click', () => ctx.checkInToday());
  container.querySelector('#dash-btn-checkout')?.addEventListener('click', () => ctx.checkOutToday());
  container.querySelector('#btn-close-day')?.addEventListener('click', () => ctx.closeTheDay());
  container.querySelector('#btn-open-report-archive')?.addEventListener('click', () => ctx.openReportArchiveModal());
  container.querySelector('#btn-open-recurring')?.addEventListener('click', () => ctx.openRecurringModal());
  container.querySelector('#chk-office-sla')?.addEventListener('change', (e) => ctx.toggleOfficeHoursSla(e.target.checked));
  container.querySelector('#chk-browser-notif')?.addEventListener('change', (e) => ctx.toggleBrowserNotifications(e.target.checked));
}

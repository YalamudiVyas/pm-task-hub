/**
 * Full interactive month calendar modal showing tasks, carried-forward
 * missed follow-ups, Sales onboarding dates, and School follow-ups per day.
 */

import {
  getCalendarDayItems,
  getTaskFollowUpState,
  todayISO,
} from './turtil-rules.js';
import {
  esc,
  formatShortDate,
  renderPriorityPill,
  renderStatusToggle,
} from './ui.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toISODate(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthLabel(year, monthIndex) {
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function formatFullDay(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function renderCalendarModal(modalContentEl, state, viewState, ctx) {
  const now = new Date();
  const today = todayISO(now);
  const year = viewState.year;
  const month = viewState.month;
  const selectedDate = viewState.selectedDate || today;
  const byMember = new Map(state.members.map((m) => [m.id, m]));

  // Build Mon-first calendar grid cells (leading blanks + days of month + trailing blanks)
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadBlanks = (firstDay.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const totalCells = Math.ceil((leadBlanks + daysInMonth) / 7) * 7;

  const cellsHtml = [];
  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - leadBlanks + 1;
    if (dayNum < 1 || dayNum > daysInMonth) {
      cellsHtml.push(`<div class="cal-cell is-empty" aria-hidden="true"></div>`);
      continue;
    }

    const dateStr = toISODate(year, month, dayNum);
    const items = getCalendarDayItems(state, dateStr, today);
    const isToday = dateStr === today;
    const isSelected = dateStr === selectedDate;

    const missedCount = items.tasks.filter((t) => getTaskFollowUpState(t, now)?.code === 'MISSED').length;
    const openCount = items.tasks.filter((t) => t.status !== 'Done').length;
    const doneCount = items.tasks.filter((t) => t.status === 'Done').length;
    const carriedCount = items.carriedForwardTasks.length;
    const otherCount = items.sales.length + items.schools.length;

    const dots = [];
    if (missedCount > 0 || carriedCount > 0) {
      dots.push(`<span class="cal-dot is-risk" title="${missedCount + carriedCount} missed / carried follow-up"></span>`);
    }
    if (openCount > missedCount) {
      dots.push(`<span class="cal-dot is-warn" title="${openCount - missedCount} open task(s)"></span>`);
    }
    if (otherCount > 0) {
      dots.push(`<span class="cal-dot is-teal" title="${otherCount} sales / school follow-up(s)"></span>`);
    }
    if (doneCount > 0) {
      dots.push(`<span class="cal-dot is-ok" title="${doneCount} completed task(s)"></span>`);
    }

    const totalItems = items.tasks.length + carriedCount + otherCount;

    cellsHtml.push(`
      <button type="button" class="cal-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}" data-cal-date="${dateStr}" aria-pressed="${isSelected}">
        <span class="cal-day-num">${dayNum}</span>
        ${
          totalItems > 0
            ? `<div class="cal-cell-meta">
                 <div class="cal-dots">${dots.join('')}</div>
                 <span class="cal-count">${carriedCount > 0 ? `${items.tasks.length + otherCount} (+${carriedCount})` : totalItems}</span>
               </div>`
            : ''
        }
      </button>
    `);
  }

  const dayItems = getCalendarDayItems(state, selectedDate, today);
  const selectedIsToday = selectedDate === today;

  const renderAgendaTask = (task, isCarried = false) => {
    const owner = byMember.get(task.ownerId);
    const fu = getTaskFollowUpState(task, now);
    return `
      <div class="cal-agenda-item ${isCarried || fu?.code === 'MISSED' ? 'is-missed' : task.status === 'Done' ? 'is-done' : ''}">
        <div class="cal-agenda-main" data-cal-open-task="${esc(task.id)}">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="task-id">${esc(task.id)}</span>
            ${renderPriorityPill(task.priority)}
            ${
              fu?.code === 'MISSED'
                ? `<span class="flag-chip flag-risk">${esc(fu.label)}</span>`
                : fu?.code === 'DUE_TODAY'
                ? `<span class="flag-chip flag-warn">Due Today</span>`
                : ''
            }
          </div>
          <div class="cal-agenda-title ${task.status === 'Done' ? 'is-done' : ''}">${esc(task.title)}</div>
          <div class="cal-agenda-sub">
            ${esc(task.product)} &middot; ${esc(owner?.name || 'Open')}
            ${isCarried ? ` &middot; <strong>Was ${esc(formatShortDate(fu?.targetDate || task.dueDate))}</strong>` : ''}
          </div>
        </div>
        <div class="cal-agenda-actions">
          ${renderStatusToggle(task.id, task.status, 'data-cal-toggle-task')}
        </div>
      </div>
    `;
  };

  modalContentEl.classList.add('modal-calendar');
  modalContentEl.innerHTML = `
    <div class="modal-header">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <h2 id="modal-title" style="font-size:17px;">Schedule &amp; Follow-Up Calendar</h2>
        <span class="pill-stream">${esc(monthLabel(year, month))}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button type="button" class="btn btn-secondary btn-sm" id="cal-prev" aria-label="Previous month">&lsaquo; Prev</button>
        <button type="button" class="btn btn-ghost btn-sm" id="cal-today">Today</button>
        <button type="button" class="btn btn-secondary btn-sm" id="cal-next" aria-label="Next month">Next &rsaquo;</button>
        <button type="button" class="icon-btn" id="modal-close" aria-label="Close calendar">&times;</button>
      </div>
    </div>

    <div class="cal-layout">
      <div class="cal-grid-wrap">
        <div class="cal-weekdays">
          ${WEEKDAYS.map((d) => `<span>${d}</span>`).join('')}
        </div>
        <div class="cal-grid">${cellsHtml.join('')}</div>
        <div class="cal-legend">
          <span><span class="cal-dot is-risk"></span> Missed / Carried</span>
          <span><span class="cal-dot is-warn"></span> Open / Due</span>
          <span><span class="cal-dot is-teal"></span> Sales / School</span>
          <span><span class="cal-dot is-ok"></span> Done</span>
        </div>
      </div>

      <aside class="cal-agenda" aria-label="Selected day agenda">
        <div class="cal-agenda-head">
          <div>
            <div class="cal-agenda-date">${esc(formatFullDay(selectedDate))}${selectedIsToday ? ' <span class="pill pill-p2" style="margin-left:4px;">Today</span>' : ''}</div>
            <div class="surface-sub">${dayItems.tasks.length} scheduled${dayItems.carriedForwardTasks.length ? ` &middot; ${dayItems.carriedForwardTasks.length} carried forward` : ''}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="cal-add-task-day">+ Task</button>
        </div>

        <div class="cal-agenda-body">
          ${
            dayItems.carriedForwardTasks.length > 0
              ? `
                <div class="cal-group-label is-risk">Carried Forward — Missed Follow-Up (${dayItems.carriedForwardTasks.length})</div>
                ${dayItems.carriedForwardTasks.map((t) => renderAgendaTask(t, true)).join('')}
              `
              : ''
          }

          <div class="cal-group-label">Tasks on ${esc(formatShortDate(selectedDate))} (${dayItems.tasks.length})</div>
          ${
            dayItems.tasks.length === 0
              ? `<p class="cal-empty-note">No tasks scheduled for this date.</p>`
              : dayItems.tasks.map((t) => renderAgendaTask(t, false)).join('')
          }

          ${
            dayItems.sales.length > 0
              ? `
                <div class="cal-group-label">Sales Onboarding (${dayItems.sales.length})</div>
                ${dayItems.sales
                  .map(
                    (s) => `
                      <div class="cal-agenda-item">
                        <div class="cal-agenda-main">
                          <div style="display:flex;align-items:center;gap:6px;">
                            <span class="task-id">${esc(s.id)}</span>
                            <span class="flag-chip ${s.featureSupported === 'Yes' ? 'flag-clear' : 'flag-risk'}">${esc(s.featureSupported)}</span>
                          </div>
                          <div class="cal-agenda-title">${esc(s.client)} — ${esc(s.feature)}</div>
                          <div class="cal-agenda-sub">${esc(s.product)}</div>
                        </div>
                      </div>
                    `
                  )
                  .join('')}
              `
              : ''
          }

          ${
            dayItems.schools.length > 0
              ? `
                <div class="cal-group-label">School Follow-Ups (${dayItems.schools.length})</div>
                ${dayItems.schools
                  .map(
                    (sc) => `
                      <div class="cal-agenda-item">
                        <div class="cal-agenda-main">
                          <div class="cal-agenda-title">${esc(sc.schoolName)}${sc.city ? ` (${esc(sc.city)})` : ''}</div>
                          <div class="cal-agenda-sub">Follow-up by: ${esc(sc.followUpBy || sc.salesperson || 'Unassigned')} &middot; Using: ${esc(sc.usingNow || 'Blank')}</div>
                        </div>
                      </div>
                    `
                  )
                  .join('')}
              `
              : ''
          }
        </div>
      </aside>
    </div>
  `;

  modalContentEl.querySelector('#modal-close')?.addEventListener('click', () => ctx.closeCalendar());
  modalContentEl.querySelector('#cal-prev')?.addEventListener('click', () => ctx.shiftCalendarMonth(-1));
  modalContentEl.querySelector('#cal-next')?.addEventListener('click', () => ctx.shiftCalendarMonth(1));
  modalContentEl.querySelector('#cal-today')?.addEventListener('click', () => ctx.goCalendarToday());
  modalContentEl.querySelector('#cal-add-task-day')?.addEventListener('click', () => ctx.openNewTaskModalForDate(selectedDate));

  modalContentEl.querySelectorAll('[data-cal-date]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.selectCalendarDate(btn.dataset.calDate));
  });

  modalContentEl.querySelectorAll('[data-cal-open-task]').forEach((el) => {
    el.addEventListener('click', () => {
      ctx.closeCalendar();
      ctx.openDrawer(el.dataset.calOpenTask);
    });
  });

  modalContentEl.querySelectorAll('[data-cal-toggle-task]').forEach((el) => {
    el.addEventListener('change', (e) => {
      ctx.setTaskStatus(el.dataset.calToggleTask, e.target.value);
    });
  });
}

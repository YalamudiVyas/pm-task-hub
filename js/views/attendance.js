import {
  OFFICE_HOURS,
  getISTMinutesNow,
  getAttendanceStats,
  formatMinutesHM,
  formatTime12h,
  toCSV,
} from '../turtil-rules.js';
import {
  esc,
  formatShortDate,
  renderFlags,
  downloadFile,
} from '../ui.js';

function statusBadge(status) {
  if (status === 'Complete') return `<span class="pill pill-att-complete">Complete</span>`;
  if (status === 'Checked In') return `<span class="pill pill-att-in">Checked In</span>`;
  if (status === 'Leave') return `<span class="pill pill-att-leave">Leave</span>`;
  return `<span class="pill pill-att-none">Not Checked In</span>`;
}

export function renderAttendanceView(container, state, ctx) {
  const ist = getISTMinutesNow(new Date());
  const todayKey = ist.dateKey;
  const entries = Array.isArray(state.attendance) ? state.attendance : [];
  const todayEntry = entries.find((a) => a.date === todayKey) || {
    date: todayKey,
    checkIn: '',
    checkOut: '',
    mode: 'Office',
    notes: '',
  };
  const todayStats = getAttendanceStats(todayEntry);

  const monthPrefix = ctx.attendanceMonth || todayKey.slice(0, 7);
  const monthOptions = [...new Set([todayKey.slice(0, 7), ...entries.map((e) => (e.date || '').slice(0, 7)).filter(Boolean)])]
    .sort()
    .reverse();

  const monthEntries = entries
    .filter((e) => monthPrefix === 'All' || (e.date || '').startsWith(monthPrefix))
    .sort((a, b) => b.date.localeCompare(a.date));

  const workedEntries = monthEntries
    .map((e) => ({ entry: e, stats: getAttendanceStats(e) }))
    .filter((x) => x.stats.workedMinutes !== null);

  const totalWorkedMins = workedEntries.reduce((sum, x) => sum + x.stats.workedMinutes, 0);
  const avgMins = workedEntries.length > 0 ? Math.round(totalWorkedMins / workedEntries.length) : null;
  const lateDays = monthEntries.filter((e) => getAttendanceStats(e).lateByMinutes > 0).length;
  const leaveDays = monthEntries.filter((e) => e.mode === 'Leave').length;

  container.innerHTML = `
    <section class="surface att-today-card" aria-labelledby="att-today-heading">
      <div class="surface-header">
        <div>
          <h2 class="surface-title" id="att-today-heading">Today's Attendance — ${esc(formatShortDate(todayKey))} (IST)</h2>
          <p class="surface-sub">Office hours: <strong>${esc(OFFICE_HOURS.label)}</strong> &middot; Current time: <strong>${esc(ist.label)} IST</strong></p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span id="att-today-badge">${statusBadge(todayStats.status)}</span>
          <span class="att-worked-chip">Worked: <strong id="att-today-worked">${esc(todayStats.workedLabel)}</strong></span>
        </div>
      </div>

      <div class="surface-body">
        <div class="att-grid">
          <div class="att-time-box">
            <label for="att-today-in">Check-In Time</label>
            <div class="att-time-row">
              <input id="att-today-in" type="time" value="${esc(todayEntry.checkIn || '')}" />
              <button type="button" class="btn btn-primary btn-sm" id="btn-check-in-now">Check In Now</button>
            </div>
            <span class="att-hint" id="att-today-in-hint">${todayEntry.checkIn ? `Logged: ${esc(formatTime12h(todayEntry.checkIn))}` : 'Shift starts at 10:00 AM IST'}</span>
          </div>

          <div class="att-time-box">
            <label for="att-today-out">Check-Out Time</label>
            <div class="att-time-row">
              <input id="att-today-out" type="time" value="${esc(todayEntry.checkOut || '')}" />
              <button type="button" class="btn btn-secondary btn-sm" id="btn-check-out-now">Check Out Now</button>
            </div>
            <span class="att-hint" id="att-today-out-hint">${todayEntry.checkOut ? `Logged: ${esc(formatTime12h(todayEntry.checkOut))}` : 'Shift ends at 7:30 PM IST'}</span>
          </div>

          <div class="att-time-box">
            <label for="att-today-mode">Mode</label>
            <select id="att-today-mode">
              <option value="Office" ${todayEntry.mode === 'Office' ? 'selected' : ''}>Office</option>
              <option value="WFH" ${todayEntry.mode === 'WFH' ? 'selected' : ''}>WFH</option>
              <option value="Leave" ${todayEntry.mode === 'Leave' ? 'selected' : ''}>Leave / Off</option>
            </select>
            <span class="att-hint">Syncs live across laptop &amp; phone</span>
          </div>

          <div class="att-time-box">
            <label for="att-today-notes">Notes</label>
            <input id="att-today-notes" type="text" value="${esc(todayEntry.notes || '')}" placeholder="e.g. Client visit, late deploy…" />
            <div style="margin-top:4px;" id="att-today-flags">${renderFlags(todayStats.flags)}</div>
          </div>
        </div>
      </div>
    </section>

    <section class="metrics-row" style="margin-top:18px;" aria-label="Attendance summary">
      <div class="metric-card">
        <div class="metric-label">Days Logged</div>
        <div class="metric-value">${monthEntries.length}</div>
        <div class="metric-foot">${leaveDays} leave / off</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Total Hours</div>
        <div class="metric-value">${esc(totalWorkedMins > 0 ? formatMinutesHM(totalWorkedMins) : '0m')}</div>
        <div class="metric-foot">${workedEntries.length} complete shift${workedEntries.length === 1 ? '' : 's'}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Average Shift</div>
        <div class="metric-value">${esc(avgMins !== null ? formatMinutesHM(avgMins) : '—')}</div>
        <div class="metric-foot">Target: 9h 30m / day</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Late Check-Ins</div>
        <div class="metric-value ${lateDays > 0 ? 'is-warn' : 'is-ok'}">${lateDays}</div>
        <div class="metric-foot">After 10:00 AM IST</div>
      </div>
    </section>

    <div class="toolbar">
      <div class="filter-group">
        <select class="select-compact" id="att-month-filter" aria-label="Filter attendance by month">
          <option value="All" ${monthPrefix === 'All' ? 'selected' : ''}>All months</option>
          ${monthOptions.map((m) => `<option value="${esc(m)}" ${monthPrefix === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
        </select>
      </div>
      <div class="filter-group">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-add-past-att">+ Log Past Day</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-att-csv">CSV</button>
      </div>
    </div>

    <section class="surface">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Status</th>
              <th>Mode</th>
              <th>Check-In</th>
              <th>Check-Out</th>
              <th>Worked</th>
              <th>Flags</th>
              <th>Notes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${
              monthEntries.length === 0
                ? `<tr><td colspan="9"><div class="empty-state"><strong>No attendance records yet</strong>Click "Check In Now" above to log today's shift.</div></td></tr>`
                : monthEntries
                    .map((e) => {
                      const st = getAttendanceStats(e);
                      return `
                        <tr data-att-row="${esc(e.date)}">
                          <td class="due-tag" style="font-weight:600;white-space:nowrap;">${esc(e.date)}</td>
                          <td data-att-status="${esc(e.date)}">${statusBadge(st.status)}</td>
                          <td>
                            <select class="status-select" data-att-field="mode" data-att-date="${esc(e.date)}" aria-label="Mode for ${esc(e.date)}">
                              <option value="Office" ${e.mode === 'Office' ? 'selected' : ''}>Office</option>
                              <option value="WFH" ${e.mode === 'WFH' ? 'selected' : ''}>WFH</option>
                              <option value="Leave" ${e.mode === 'Leave' ? 'selected' : ''}>Leave</option>
                            </select>
                          </td>
                          <td>
                            <input type="time" class="att-cell-time" data-att-field="checkIn" data-att-date="${esc(e.date)}" value="${esc(e.checkIn || '')}" aria-label="Check-in for ${esc(e.date)}" />
                          </td>
                          <td>
                            <input type="time" class="att-cell-time" data-att-field="checkOut" data-att-date="${esc(e.date)}" value="${esc(e.checkOut || '')}" aria-label="Check-out for ${esc(e.date)}" />
                          </td>
                          <td class="due-tag" style="font-weight:600;white-space:nowrap;" data-att-worked="${esc(e.date)}">${esc(st.workedLabel)}</td>
                          <td data-att-flags="${esc(e.date)}">${renderFlags(st.flags)}</td>
                          <td style="min-width:150px;">
                            <input type="text" class="member-area-input" data-att-field="notes" data-att-date="${esc(e.date)}" value="${esc(e.notes || '')}" placeholder="Note…" aria-label="Notes for ${esc(e.date)}" />
                          </td>
                          <td>
                            <button type="button" class="btn btn-ghost btn-sm" data-del-att="${esc(e.date)}" style="color:var(--ink-muted);padding:0 6px;" title="Delete entry">&times;</button>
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

  function patchRowDOM(dateStr, entry) {
    const st = getAttendanceStats(entry);
    if (dateStr === todayKey) {
      const b = container.querySelector('#att-today-badge');
      if (b) b.innerHTML = statusBadge(st.status);
      const w = container.querySelector('#att-today-worked');
      if (w) w.textContent = st.workedLabel;
      const f = container.querySelector('#att-today-flags');
      if (f) f.innerHTML = renderFlags(st.flags);
      const ih = container.querySelector('#att-today-in-hint');
      if (ih) ih.textContent = entry.checkIn ? `Logged: ${formatTime12h(entry.checkIn)}` : 'Shift starts at 10:00 AM IST';
      const oh = container.querySelector('#att-today-out-hint');
      if (oh) oh.textContent = entry.checkOut ? `Logged: ${formatTime12h(entry.checkOut)}` : 'Shift ends at 7:30 PM IST';
    }
    const rs = container.querySelector(`[data-att-status="${CSS.escape(dateStr)}"]`);
    if (rs) rs.innerHTML = statusBadge(st.status);
    const rw = container.querySelector(`[data-att-worked="${CSS.escape(dateStr)}"]`);
    if (rw) rw.textContent = st.workedLabel;
    const rf = container.querySelector(`[data-att-flags="${CSS.escape(dateStr)}"]`);
    if (rf) rf.innerHTML = renderFlags(st.flags);
  }

  container.querySelector('#btn-check-in-now')?.addEventListener('click', () => ctx.checkInToday());
  container.querySelector('#btn-check-out-now')?.addEventListener('click', () => ctx.checkOutToday());

  container.querySelector('#att-today-in')?.addEventListener('change', (e) => {
    const entry = ctx.updateAttendance(todayKey, { checkIn: e.target.value }, { silent: true });
    if (entry) patchRowDOM(todayKey, entry);
  });
  container.querySelector('#att-today-out')?.addEventListener('change', (e) => {
    const entry = ctx.updateAttendance(todayKey, { checkOut: e.target.value }, { silent: true });
    if (entry) patchRowDOM(todayKey, entry);
  });
  container.querySelector('#att-today-mode')?.addEventListener('change', (e) => {
    const entry = ctx.updateAttendance(todayKey, { mode: e.target.value }, { silent: true });
    if (entry) patchRowDOM(todayKey, entry);
  });
  container.querySelector('#att-today-notes')?.addEventListener('change', (e) => {
    const entry = ctx.updateAttendance(todayKey, { notes: e.target.value.trim() }, { silent: true });
    if (entry) patchRowDOM(todayKey, entry);
  });

  container.querySelector('#att-month-filter')?.addEventListener('change', (e) => {
    ctx.attendanceMonth = e.target.value;
    ctx.rerender();
  });

  container.querySelector('#btn-add-past-att')?.addEventListener('click', () => ctx.openAttendanceModal());

  container.querySelector('#btn-export-att-csv')?.addEventListener('click', () => {
    const csv = toCSV(
      ['Date', 'Status', 'Mode', 'Check-In', 'Check-Out', 'Worked', 'Flags', 'Notes'],
      monthEntries.map((e) => {
        const st = getAttendanceStats(e);
        return [
          e.date,
          st.status,
          e.mode,
          e.checkIn,
          e.checkOut,
          st.workedLabel,
          st.flags.map((f) => f.label).join('; '),
          e.notes,
        ];
      })
    );
    downloadFile(`turtil-attendance-${monthPrefix}.csv`, csv);
    ctx.toast('Exported Attendance CSV');
  });

  container.querySelectorAll('[data-att-field]').forEach((el) => {
    el.addEventListener('change', () => {
      const dateStr = el.dataset.attDate;
      const entry = ctx.updateAttendance(dateStr, { [el.dataset.attField]: el.value.trim() }, { silent: true });
      if (entry) patchRowDOM(dateStr, entry);
    });
  });

  container.querySelectorAll('[data-del-att]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = btn.dataset.delAtt;
      if (!window.confirm(`Delete attendance record for ${d}?`)) return;
      ctx.deleteAttendance(d);
    });
  });
}

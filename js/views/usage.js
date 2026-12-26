import {
  PRODUCTS,
  USPS,
  getSchoolUsageFlags,
  computeClientRollups,
  todayISO,
  toCSV,
  isDone,
} from '../turtil-rules.js';
import {
  esc,
  renderStatusToggle,
  renderFlags,
  formatShortDate,
  downloadFile,
} from '../ui.js';

export function renderUsageView(container, state, ctx) {
  const today = todayISO();
  const query = ctx.search.trim().toLowerCase();

  const filtered = state.schools.filter((s) => {
    if (!query) return true;
    return `${s.client} ${s.schoolName} ${s.city} ${s.salesperson} ${s.followUpBy} ${s.reasonNotUsing} ${s.needs} ${s.notes}`
      .toLowerCase()
      .includes(query);
  });

  const checkedToday = state.schools.filter((s) => s.lastUpdated === today).length;
  const usingYes = state.schools.filter((s) => String(s.usingNow).toLowerCase() === 'yes').length;
  const rollups = computeClientRollups(state.schools, today);
  const usageLog = Array.isArray(state.usageLog) ? state.usageLog : [];
  const excludeContacts = Boolean(ctx.excludeContactsCsv);

  // Build quick per-school snapshot count/last-seen cue from usageLog
  const logCountBySchool = new Map();
  for (const entry of usageLog) {
    logCountBySchool.set(entry.schoolId, (logCountBySchool.get(entry.schoolId) || 0) + 1);
  }

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        <strong id="usage-summary-counts">${usingYes}/${state.schools.length} using now &middot; ${checkedToday}/${state.schools.length} checked today</strong> &middot;
        <em>Contacts sync to private Firestore when signed in (never pushed to GitHub).</em>
      </div>
      <div class="filter-group">
        <label class="checkbox-row" style="margin:0;font-size:12px;gap:5px;white-space:nowrap;">
          <input type="checkbox" id="chk-exclude-contacts" ${excludeContacts ? 'checked' : ''} />
          Exclude contacts in CSV
        </label>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-school-followup">Copy Teams Follow-up</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-usage-report">Report to Sathwik</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-usage-history" title="Export 90-day usage snapshot log">History CSV (${usageLog.length})</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-usage-csv">CSV (SharePoint)</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-school">+ Add School</button>
      </div>
    </div>

    ${
      rollups.length > 0
        ? `
          <section class="client-rollup-strip" aria-label="Per-client rollup summary">
            ${rollups
              .map(
                (r) => `
                  <article class="client-rollup-card ${r.blockedCount > 0 || (r.oldestFollowUpDays || 0) > 0 ? 'is-alert' : ''}">
                    <div class="client-rollup-top">
                      <span class="client-rollup-name">${esc(r.client)}</span>
                      <span class="pill-stream">${r.schoolCount} school${r.schoolCount === 1 ? '' : 's'}</span>
                    </div>
                    <div class="client-rollup-meta">
                      <span><strong>${r.usingCount}/${r.schoolCount}</strong> using</span>
                      <span><strong>${r.checkedToday}/${r.schoolCount}</strong> today</span>
                      ${r.oldestFollowUpDays !== null ? `<span class="is-risk-text">Follow-up ${r.oldestFollowUpDays}d late</span>` : ''}
                    </div>
                    <div class="client-rollup-usps">
                      ${
                        r.darkUsps.length === 0
                          ? `<span class="flag-clear">All ${USPS.length} USPs active</span>`
                          : `<span class="dark-usp-note">Dark USPs: ${esc(r.darkUsps.join(', '))}</span>`
                      }
                    </div>
                  </article>
                `
              )
              .join('')}
          </section>
        `
        : ''
    }

    <div class="handoff-list">
      ${
        filtered.length === 0
          ? `<div class="surface"><div class="empty-state"><strong>No schools match</strong>Click "+ Add School" or clear your search filter.</div></div>`
          : filtered
              .map((sc) => {
                const flags = getSchoolUsageFlags(sc, today);
                const healthClass = sc.health === 'Low Usage' ? 'Low' : sc.health;
                const snapCount = logCountBySchool.get(sc.id) || 0;
                return `
                  <article class="handoff-card" data-school-card="${esc(sc.id)}" style="padding:15px 18px;">
                    <div class="handoff-card-top" style="margin-bottom:10px;">
                      <div style="display:flex;flex-direction:column;gap:4px;min-width:220px;flex:1;">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="task-id">${esc(sc.id)}</span>
                          <input type="text" class="member-area-input" style="font-weight:700;font-size:14px;width:230px;background:transparent;border-color:var(--border);" value="${esc(sc.schoolName)}" data-sc-field="schoolName" data-sc-id="${esc(sc.id)}" placeholder="School name" aria-label="School name" />
                          <input type="text" class="member-area-input" style="width:155px;" value="${esc(sc.city || '')}" data-sc-field="city" data-sc-id="${esc(sc.id)}" placeholder="City / area" aria-label="City or area" />
                          <select class="health-select is-${esc(healthClass)}" data-sc-field="health" data-sc-id="${esc(sc.id)}" aria-label="Health">
                            <option value="Active" ${sc.health === 'Active' ? 'selected' : ''}>Active</option>
                            <option value="Low Usage" ${sc.health === 'Low Usage' ? 'selected' : ''}>Low Usage</option>
                            <option value="Onboarding" ${sc.health === 'Onboarding' ? 'selected' : ''}>Onboarding</option>
                            <option value="Blocked" ${sc.health === 'Blocked' ? 'selected' : ''}>Blocked</option>
                          </select>
                        </div>
                        <div style="margin-top:3px;" data-sc-flags="${esc(sc.id)}">${renderFlags(flags)}</div>
                      </div>

                      <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-sm" data-sc-check="${esc(sc.id)}" title="Mark usage checked today and log snapshot">
                          ${sc.lastUpdated === today ? 'Checked Today &#10003;' : 'Mark Checked'}
                        </button>
                        ${renderStatusToggle(sc.id, sc.status || 'Not Done', 'data-toggle-sc-status')}
                        <button type="button" class="btn btn-ghost btn-sm" data-del-school="${esc(sc.id)}" style="color:var(--ink-muted);padding:0 6px;" title="Remove school">&times;</button>
                      </div>
                    </div>

                    <div class="drawer-fields" style="grid-template-columns:repeat(auto-fit, minmax(150px, 1fr));gap:8px;margin-bottom:10px;">
                      <div class="field">
                        <label>Client Group</label>
                        <input type="text" value="${esc(sc.client || '')}" data-sc-field="client" data-sc-id="${esc(sc.id)}" placeholder="Client group" />
                      </div>
                      <div class="field">
                        <label>Salesperson</label>
                        <input type="text" value="${esc(sc.salesperson || '')}" data-sc-field="salesperson" data-sc-id="${esc(sc.id)}" placeholder="Shreya / Venu / Koushik" />
                      </div>
                      <div class="field">
                        <label>Contact &amp; phone (private Firestore, never GitHub)</label>
                        <input type="text" value="${esc(sc.contact || '')}" data-sc-field="contact" data-sc-id="${esc(sc.id)}" placeholder="Synced privately when signed in" />
                      </div>
                      <div class="field">
                        <label>Onboarded?</label>
                        <select data-sc-field="onboarded" data-sc-id="${esc(sc.id)}">
                          <option value="YES" ${String(sc.onboarded || '').toUpperCase() === 'YES' ? 'selected' : ''}>YES</option>
                          <option value="NO" ${String(sc.onboarded || '').toUpperCase() === 'NO' ? 'selected' : ''}>NO</option>
                        </select>
                      </div>
                      <div class="field">
                        <label>Using it now?</label>
                        <select data-sc-field="usingNow" data-sc-id="${esc(sc.id)}">
                          <option value="" ${!sc.usingNow ? 'selected' : ''}>(Blank)</option>
                          <option value="Yes" ${sc.usingNow === 'Yes' ? 'selected' : ''}>Yes</option>
                          <option value="No" ${sc.usingNow === 'No' ? 'selected' : ''}>No</option>
                        </select>
                      </div>
                      <div class="field">
                        <label>KT given?</label>
                        <select data-sc-field="ktGiven" data-sc-id="${esc(sc.id)}">
                          <option value="Yes" ${sc.ktGiven === 'Yes' ? 'selected' : ''}>Yes</option>
                          <option value="No" ${sc.ktGiven === 'No' ? 'selected' : ''}>No</option>
                        </select>
                      </div>
                      <div class="field">
                        <label>Next follow-up date</label>
                        <input type="date" value="${esc(sc.nextFollowUpDate || '')}" data-sc-field="nextFollowUpDate" data-sc-id="${esc(sc.id)}" />
                      </div>
                      <div class="field">
                        <label>Follow-up by</label>
                        <input type="text" value="${esc(sc.followUpBy || '')}" data-sc-field="followUpBy" data-sc-id="${esc(sc.id)}" placeholder="e.g. Shreya" />
                      </div>
                    </div>

                    <div class="drawer-fields" style="grid-template-columns:repeat(3, minmax(0, 1fr));gap:8px;margin-bottom:10px;">
                      <div class="field">
                        <label>Main reason if not using</label>
                        <input type="text" value="${esc(sc.reasonNotUsing || '')}" data-sc-field="reasonNotUsing" data-sc-id="${esc(sc.id)}" placeholder="e.g. Staff find it difficult" />
                      </div>
                      <div class="field">
                        <label>What the school needs</label>
                        <input type="text" value="${esc(sc.needs || '')}" data-sc-field="needs" data-sc-id="${esc(sc.id)}" placeholder="e.g. Previous fee upload" />
                      </div>
                      <div class="field">
                        <label data-sc-checked-label="${esc(sc.id)}">Remarks (Checked: ${esc(formatShortDate(sc.lastUpdated))}${snapCount > 0 ? ` · ${snapCount} log${snapCount === 1 ? '' : 's'}` : ''})</label>
                        <input type="text" value="${esc(sc.notes || '')}" data-sc-field="notes" data-sc-id="${esc(sc.id)}" placeholder="Daily remarks…" />
                      </div>
                    </div>

                    <div style="display:flex;gap:14px;flex-wrap:wrap;padding-top:9px;border-top:1px solid var(--border);">
                      <div>
                        <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-muted);display:block;margin-bottom:4px;">Apps Active (7)</span>
                        <div class="matrix-pills">
                          ${PRODUCTS.map((app) => {
                            const on = (sc.activeApps || []).includes(app);
                            return `<button type="button" class="toggle-tag ${on ? 'is-on' : ''}" data-school-app="${esc(app)}" data-school-id="${esc(sc.id)}" aria-pressed="${on}">${esc(app)}</button>`;
                          }).join('')}
                        </div>
                      </div>
                      <div>
                        <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-muted);display:block;margin-bottom:4px;">6 USPs Active</span>
                        <div class="matrix-pills">
                          ${USPS.map((usp) => {
                            const on = (sc.activeUsps || []).includes(usp);
                            return `<button type="button" class="toggle-tag is-usp ${on ? 'is-on' : ''}" data-school-usp="${esc(usp)}" data-school-id="${esc(sc.id)}" aria-pressed="${on}">${esc(usp)}</button>`;
                          }).join('')}
                        </div>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')
      }
    </div>
  `;

  container.querySelector('#chk-exclude-contacts')?.addEventListener('change', (e) => {
    ctx.excludeContactsCsv = e.target.checked;
  });

  container.querySelector('#btn-copy-school-followup')?.addEventListener('click', () => ctx.copySchoolFollowup());
  container.querySelector('#btn-usage-report')?.addEventListener('click', () => ctx.copySathwikReport());
  container.querySelector('#btn-add-school')?.addEventListener('click', () => ctx.openNewSchoolModal());

  container.querySelector('#btn-export-usage-history')?.addEventListener('click', () => {
    const csv = toCSV(
      ['Date', 'School ID', 'School Name', 'Client', 'Using Now', 'Health', 'Active Apps', 'Active USPs', 'Note'],
      usageLog.map((e) => [
        e.date,
        e.schoolId,
        e.schoolName || '',
        e.client || '',
        e.usingNow || '',
        e.health || '',
        (e.apps || []).join('; '),
        (e.usps || []).join('; '),
        e.note || '',
      ])
    );
    downloadFile('turtil-school-usage-history-90d.csv', csv);
    ctx.toast(`Exported ${usageLog.length} usage snapshots`);
  });

  container.querySelector('#btn-export-usage-csv')?.addEventListener('click', () => {
    const hideContacts = Boolean(container.querySelector('#chk-exclude-contacts')?.checked);
    const headers = [
      'School name',
      'City / area',
      'Salesperson',
      ...(hideContacts ? [] : ['School contact and phone']),
      'Onboarded',
      'Using it now?',
      'Usage checked on',
      'Main reason if not using',
      'What the school needs',
      'KT given?',
      'Next follow-up date',
      'Follow-up by',
      'Status',
      'Remarks',
      'Active Apps',
      'Active USPs',
    ];
    const rows = state.schools.map((s) => [
      s.schoolName,
      s.city,
      s.salesperson,
      ...(hideContacts ? [] : [s.contact]),
      s.onboarded,
      s.usingNow,
      s.lastUpdated,
      s.reasonNotUsing,
      s.needs,
      s.ktGiven,
      s.nextFollowUpDate,
      s.followUpBy,
      s.status,
      s.notes,
      (s.activeApps || []).join('; '),
      (s.activeUsps || []).join('; '),
    ]);
    downloadFile('turtil-school-usage-sharepoint.csv', toCSV(headers, rows));
    ctx.toast(hideContacts ? 'Exported SharePoint CSV (contacts excluded)' : 'Exported SharePoint-matched CSV');
  });

  // Focus-safe inline updates: update state silently and patch only flags/summary badges in DOM.
  container.querySelectorAll('[data-sc-field]').forEach((el) => {
    el.addEventListener('change', () => {
      const id = el.dataset.scId;
      const field = el.dataset.scField;
      const val = el.value.trim();
      const updated = ctx.updateSchool(id, { [field]: val }, { silent: true });
      if (!updated) return;

      if (field === 'health') {
        const cls = val === 'Low Usage' ? 'Low' : val;
        el.className = `health-select is-${cls}`;
      }
      const flagBox = container.querySelector(`[data-sc-flags="${CSS.escape(id)}"]`);
      if (flagBox) flagBox.innerHTML = renderFlags(getSchoolUsageFlags(updated, today));
      const checkBtn = container.querySelector(`[data-sc-check="${CSS.escape(id)}"]`);
      if (checkBtn) checkBtn.innerHTML = updated.lastUpdated === today ? 'Checked Today &#10003;' : 'Mark Checked';
      const checkedLbl = container.querySelector(`[data-sc-checked-label="${CSS.escape(id)}"]`);
      if (checkedLbl) checkedLbl.textContent = `Remarks (Checked: ${formatShortDate(updated.lastUpdated)})`;

      const summaryEl = container.querySelector('#usage-summary-counts');
      if (summaryEl) {
        const all = state.schools;
        const uYes = all.filter((s) => String(s.usingNow).toLowerCase() === 'yes').length;
        const cToday = all.filter((s) => s.lastUpdated === today).length;
        summaryEl.textContent = `${uYes}/${all.length} using now · ${cToday}/${all.length} checked today`;
      }
      // Update sidebar badge quietly without dropping focus
      const stale = state.schools.filter((s) => s.lastUpdated !== today && !isDone(s)).length;
      const badge = document.getElementById('nav-badge-usage');
      if (badge) {
        badge.textContent = stale;
        badge.hidden = stale === 0;
      }
    });
  });

  container.querySelectorAll('[data-sc-check]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.markSchoolCheckedToday(btn.dataset.scCheck));
  });

  container.querySelectorAll('[data-toggle-sc-status]').forEach((el) => {
    el.addEventListener('change', (e) => ctx.setSchoolStatus(el.dataset.toggleScStatus, e.target.value));
  });

  container.querySelectorAll('[data-school-app]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleSchoolApp(btn.dataset.schoolId, btn.dataset.schoolApp));
  });

  container.querySelectorAll('[data-school-usp]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleSchoolUsp(btn.dataset.schoolId, btn.dataset.schoolUsp));
  });

  container.querySelectorAll('[data-del-school]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delSchool;
      const sc = state.schools.find((s) => s.id === id);
      if (!window.confirm(`Remove "${sc?.schoolName || id}" from the school usage tracker?`)) return;
      ctx.deleteSchool(id);
    });
  });
}

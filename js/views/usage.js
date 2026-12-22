import {
  PRODUCTS,
  USPS,
  getSchoolUsageFlags,
  todayISO,
  toCSV,
} from '../turtil-rules.js';
import { esc, renderFlags, formatShortDate, downloadFile } from '../ui.js';

export function renderUsageView(container, state, ctx) {
  const today = todayISO();
  const query = ctx.search.trim().toLowerCase();

  const filtered = state.schools.filter((s) => {
    if (!query) return true;
    return `${s.client} ${s.schoolName} ${s.health} ${s.notes} ${(s.activeApps || []).join(' ')} ${(s.activeUsps || []).join(' ')}`
      .toLowerCase()
      .includes(query);
  });

  // Group schools per client so daily report to Sathwik covers all schools per client.
  const byClient = new Map();
  for (const s of filtered) {
    const key = s.client || 'Other';
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(s);
  }

  const updatedCount = state.schools.filter((s) => s.lastUpdated === today).length;

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        Daily report is <strong>per client covering all schools</strong> across all 7 apps &amp; 5 USPs. Updated today: <strong>${updatedCount}/${state.schools.length}</strong>.
      </div>
      <div class="filter-group">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-usage-report">Copy Sathwik Report</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-usage-csv">CSV</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-school">+ Add School</button>
      </div>
    </div>

    ${
      byClient.size === 0
        ? `<div class="surface"><div class="empty-state"><strong>No schools logged</strong>Add your clients and schools to track daily app and 5-USP usage.</div></div>`
        : [...byClient.entries()]
            .map(([client, schools]) => {
              return `
                <section class="surface client-group-card">
                  <div class="surface-header">
                    <div>
                      <h2 class="surface-title">${esc(client)}</h2>
                      <p class="surface-sub">${schools.length} school${schools.length === 1 ? '' : 's'} tracked &middot; click any app or USP chip to toggle active usage</p>
                    </div>
                  </div>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>School</th>
                          <th>Health</th>
                          <th>Apps Active (7)</th>
                          <th>5 USPs Active</th>
                          <th>Flags / Updated</th>
                          <th>Notes</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        ${schools
                          .map((sc) => {
                            const flags = getSchoolUsageFlags(sc, today);
                            const healthClass = sc.health === 'Low Usage' ? 'Low' : sc.health;
                            return `
                              <tr>
                                <td style="min-width:150px;">
                                  <div style="font-weight:700;font-size:13px;">${esc(sc.schoolName)}</div>
                                  <div class="task-id">${esc(sc.id)}</div>
                                </td>
                                <td>
                                  <select class="health-select is-${esc(healthClass)}" data-school-health="${esc(sc.id)}" aria-label="Health for ${esc(sc.schoolName)}">
                                    <option value="Active" ${sc.health === 'Active' ? 'selected' : ''}>Active</option>
                                    <option value="Low Usage" ${sc.health === 'Low Usage' ? 'selected' : ''}>Low Usage</option>
                                    <option value="Onboarding" ${sc.health === 'Onboarding' ? 'selected' : ''}>Onboarding</option>
                                    <option value="Blocked" ${sc.health === 'Blocked' ? 'selected' : ''}>Blocked</option>
                                  </select>
                                </td>
                                <td style="min-width:210px;">
                                  <div class="matrix-pills">
                                    ${PRODUCTS.map((app) => {
                                      const on = (sc.activeApps || []).includes(app);
                                      return `<button type="button" class="toggle-tag ${on ? 'is-on' : ''}" data-school-app="${esc(app)}" data-school-id="${esc(sc.id)}" aria-pressed="${on}">${esc(app)}</button>`;
                                    }).join('')}
                                  </div>
                                </td>
                                <td style="min-width:200px;">
                                  <div class="matrix-pills">
                                    ${USPS.map((usp) => {
                                      const on = (sc.activeUsps || []).includes(usp);
                                      return `<button type="button" class="toggle-tag is-usp ${on ? 'is-on' : ''}" data-school-usp="${esc(usp)}" data-school-id="${esc(sc.id)}" aria-pressed="${on}">${esc(usp)}</button>`;
                                    }).join('')}
                                  </div>
                                </td>
                                <td style="min-width:125px;">
                                  ${renderFlags(flags)}
                                  <div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">${esc(formatShortDate(sc.lastUpdated))}</div>
                                </td>
                                <td style="min-width:140px;">
                                  <input type="text" class="member-area-input" data-school-notes="${esc(sc.id)}" value="${esc(sc.notes || '')}" placeholder="Usage note…" aria-label="Usage notes for ${esc(sc.schoolName)}" />
                                </td>
                                <td>
                                  <button type="button" class="btn btn-ghost btn-sm" data-del-school="${esc(sc.id)}" style="color:var(--ink-muted);padding:0 6px;">&times;</button>
                                </td>
                              </tr>
                            `;
                          })
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                </section>
              `;
            })
            .join('')
    }
  `;

  container.querySelector('#btn-usage-report')?.addEventListener('click', () => ctx.copySathwikReport());
  container.querySelector('#btn-add-school')?.addEventListener('click', () => ctx.openNewSchoolModal());

  container.querySelector('#btn-export-usage-csv')?.addEventListener('click', () => {
    const csv = toCSV(
      ['ID', 'Client', 'School', 'Health', 'Active Apps', 'Active USPs', 'USP Count', 'Last Updated', 'Notes'],
      state.schools.map((s) => [
        s.id, s.client, s.schoolName, s.health,
        (s.activeApps || []).join('; '),
        (s.activeUsps || []).join('; '),
        (s.activeUsps || []).length,
        s.lastUpdated,
        s.notes,
      ])
    );
    downloadFile('turtil-school-usage.csv', csv);
    ctx.toast('Exported School Usage CSV');
  });

  container.querySelectorAll('[data-school-health]').forEach((sel) => {
    sel.addEventListener('change', (e) => ctx.updateSchool(sel.dataset.schoolHealth, { health: e.target.value }));
  });

  container.querySelectorAll('[data-school-app]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleSchoolApp(btn.dataset.schoolId, btn.dataset.schoolApp));
  });

  container.querySelectorAll('[data-school-usp]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleSchoolUsp(btn.dataset.schoolId, btn.dataset.schoolUsp));
  });

  container.querySelectorAll('[data-school-notes]').forEach((input) => {
    input.addEventListener('change', (e) => ctx.updateSchool(input.dataset.schoolNotes, { notes: e.target.value.trim() }));
  });

  container.querySelectorAll('[data-del-school]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.deleteSchool(btn.dataset.delSchool));
  });
}

import { getSalesBlockerFlags, toCSV } from '../turtil-rules.js';
import {
  esc,
  renderAvatar,
  renderStatusToggle,
  renderFlags,
  formatShortDate,
  downloadFile,
} from '../ui.js';

export function renderSalesView(container, state, ctx) {
  const now = new Date();
  const byMember = new Map(state.members.map((m) => [m.id, m]));
  const query = ctx.search.trim().toLowerCase();

  const items = state.salesItems.filter((s) => {
    if (!query) return true;
    const owner = byMember.get(s.ownerId)?.name || '';
    return `${s.id} ${s.client} ${s.feature} ${s.product} ${s.usp} ${owner}`.toLowerCase().includes(query);
  });

  const blockerCount = state.salesItems.filter(
    (s) => s.status !== 'Done' && s.onboardingDate && s.featureSupported !== 'Yes'
  ).length;

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        Rule: Whenever Sales commits an <strong>onboarding date</strong> and a requested feature is <strong>No / Partial</strong>, it is auto-flagged as a <strong>Sales Onboarding Blocker</strong> (${blockerCount} active).
      </div>
      <div class="filter-group">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-sales-csv">CSV</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-sales">+ Add Sales Item</button>
      </div>
    </div>

    <section class="surface">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Client &amp; Feature</th>
              <th>Onboarding Date</th>
              <th>Supported?</th>
              <th>Owner</th>
              <th>Auto Flags</th>
              <th>Status</th>
              <th style="text-align:right;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              items.length === 0
                ? `<tr><td colspan="7"><div class="empty-state"><strong>No sales items tracked</strong>Log onboarding dates and requested features from Sales here.</div></td></tr>`
                : items
                    .map((s) => {
                      const owner = byMember.get(s.ownerId);
                      const flags = getSalesBlockerFlags(s, now);
                      return `
                        <tr>
                          <td style="min-width:220px;max-width:280px;">
                            <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;flex-wrap:wrap;">
                              <span class="task-id">${esc(s.id)}</span>
                              <span class="pill-stream">${esc(s.product)}</span>
                              <span style="font-size:11px;color:var(--ink-muted);">${esc(s.usp)}</span>
                            </div>
                            <div style="font-weight:700;font-size:13px;">${esc(s.client)}</div>
                            <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(s.feature)}</div>
                          </td>
                          <td class="due-tag">${esc(formatShortDate(s.onboardingDate))}</td>
                          <td>
                            <select class="status-select" data-sales-support="${esc(s.id)}" aria-label="Feature supported for ${esc(s.id)}">
                              <option value="Yes" ${s.featureSupported === 'Yes' ? 'selected' : ''}>Yes</option>
                              <option value="Partial" ${s.featureSupported === 'Partial' ? 'selected' : ''}>Partial</option>
                              <option value="No" ${s.featureSupported === 'No' ? 'selected' : ''}>No</option>
                            </select>
                          </td>
                          <td>
                            <span class="owner-cell">${renderAvatar(owner, 'sm')} <span style="font-size:12.5px;">${esc(owner?.name?.split(' ')[0] || 'Open')}</span></span>
                          </td>
                          <td>${renderFlags(flags)}</td>
                          <td>${renderStatusToggle(s.id, s.status, 'data-toggle-sales')}</td>
                          <td style="text-align:right;white-space:nowrap;">
                            <div style="display:inline-flex;gap:5px;">
                              ${
                                s.featureSupported !== 'Yes' && s.status !== 'Done'
                                  ? `<button type="button" class="btn btn-danger btn-sm" data-promote-p0="${esc(s.id)}" title="Create P0 with 2-hour SLA timer">Make P0</button>`
                                  : ''
                              }
                              <button type="button" class="btn btn-ghost btn-sm" data-del-sales="${esc(s.id)}" style="color:var(--ink-muted);padding:0 6px;">&times;</button>
                            </div>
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

  container.querySelector('#btn-add-sales')?.addEventListener('click', () => ctx.openNewSalesModal());

  container.querySelector('#btn-export-sales-csv')?.addEventListener('click', () => {
    const csv = toCSV(
      ['ID', 'Client', 'Onboarding Date', 'Feature', 'Product', 'USP', 'Supported', 'Owner', 'Status', 'Flags', 'Notes'],
      state.salesItems.map((s) => [
        s.id, s.client, s.onboardingDate, s.feature, s.product, s.usp, s.featureSupported,
        byMember.get(s.ownerId)?.name || '', s.status,
        getSalesBlockerFlags(s, new Date()).map((f) => f.label).join('; '), s.notes,
      ])
    );
    downloadFile('turtil-sales-blockers.csv', csv);
    ctx.toast('Exported Sales Blockers CSV');
  });

  container.querySelectorAll('[data-sales-support]').forEach((sel) => {
    sel.addEventListener('change', (e) => ctx.updateSalesSupport(sel.dataset.salesSupport, e.target.value));
  });

  container.querySelectorAll('[data-toggle-sales]').forEach((el) => {
    el.addEventListener('change', (e) => ctx.setSalesStatus(el.dataset.toggleSales, e.target.value));
  });

  container.querySelectorAll('[data-promote-p0]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.promoteSalesToP0(btn.dataset.promoteP0));
  });

  container.querySelectorAll('[data-del-sales]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.deleteSales(btn.dataset.delSales));
  });
}

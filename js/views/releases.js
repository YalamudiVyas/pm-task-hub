import {
  RELEASE_ENVS,
  RELEASE_STATES,
  toCSV,
} from '../turtil-rules.js';
import {
  esc,
  formatShortDate,
  downloadFile,
} from '../ui.js';

function releaseStateClass(state) {
  if (state === 'Verified') return 'pill-att-complete';
  if (state === 'Deployed') return 'pill-att-in';
  if (state === 'Blocked') return 'pill-p0';
  return 'pill-att-leave';
}

export function renderReleasesView(container, state, ctx) {
  const releases = Array.isArray(state.releases) ? state.releases : [];
  const byMember = new Map((state.members || []).map((m) => [m.id, m]));
  const query = ctx.search.trim().toLowerCase();

  const filtered = releases.filter((r) => {
    if (!query) return true;
    const verifier = byMember.get(r.verifiedBy)?.name || r.verifiedBy || '';
    return `${r.id} ${r.product} ${r.version} ${r.environment} ${r.state} ${r.issuesClosed} ${verifier} ${r.notes}`
      .toLowerCase()
      .includes(query);
  });

  const prodCount = releases.filter((r) => r.environment === 'Prod' && r.state === 'Verified').length;
  const blockedCount = releases.filter((r) => r.state === 'Blocked').length;

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        <strong>${prodCount}</strong> verified in Prod &middot; <strong>${blockedCount}</strong> blocked &middot; Included automatically in <em>Report to Sathwik</em>.
      </div>
      <div class="filter-group">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-rel-csv">CSV</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-release">+ Log Release</button>
      </div>
    </div>

    <section class="surface">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Release</th>
              <th>Environment</th>
              <th>State</th>
              <th>Issues Closed</th>
              <th>Verified By</th>
              <th>Date</th>
              <th>Notes</th>
              <th style="text-align:right;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? `<tr><td colspan="8"><div class="empty-state"><strong>No releases logged</strong>Click "+ Log Release" to track deployments across Dev, Staging &amp; Prod.</div></td></tr>`
                : filtered
                    .map((r) => `
                      <tr>
                        <td style="min-width:170px;">
                          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span class="task-id">${esc(r.id)}</span>
                            <span class="pill-stream">${esc(r.product)}</span>
                          </div>
                          <div style="font-family:var(--font-mono);font-size:13px;font-weight:700;margin-top:3px;">${esc(r.version || 'TBD')}</div>
                        </td>
                        <td>
                          <select class="status-select" data-rel-field="environment" data-rel-id="${esc(r.id)}" aria-label="Environment for ${esc(r.id)}">
                            ${RELEASE_ENVS.map((env) => `<option value="${esc(env)}" ${r.environment === env ? 'selected' : ''}>${esc(env)}</option>`).join('')}
                          </select>
                        </td>
                        <td>
                          <select class="status-pill-select ${r.state === 'Verified' ? 'is-done' : r.state === 'Deployed' ? 'is-progress' : r.state === 'Blocked' ? 'is-risk-pill' : 'is-open'}" data-rel-field="state" data-rel-id="${esc(r.id)}" aria-label="State for ${esc(r.id)}">
                            ${RELEASE_STATES.map((st) => `<option value="${esc(st)}" ${r.state === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                          </select>
                        </td>
                        <td style="min-width:130px;">
                          <input type="text" class="member-area-input" data-rel-field="issuesClosed" data-rel-id="${esc(r.id)}" value="${esc(r.issuesClosed || '')}" placeholder="e.g. TRT-101, TRT-102" aria-label="Issues closed for ${esc(r.id)}" />
                        </td>
                        <td>
                          <select class="status-select" data-rel-field="verifiedBy" data-rel-id="${esc(r.id)}" aria-label="Verified by for ${esc(r.id)}">
                            ${(state.members || []).map((m) => `<option value="${esc(m.id)}" ${r.verifiedBy === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
                          </select>
                        </td>
                        <td class="due-tag" style="white-space:nowrap;">${esc(formatShortDate(r.releasedAt))}</td>
                        <td style="min-width:180px;">
                          <input type="text" class="member-area-input" data-rel-field="notes" data-rel-id="${esc(r.id)}" value="${esc(r.notes || '')}" placeholder="QA / rollback notes…" aria-label="Notes for ${esc(r.id)}" />
                        </td>
                        <td style="text-align:right;white-space:nowrap;">
                          <button type="button" class="btn btn-ghost btn-sm" data-del-rel="${esc(r.id)}" style="color:var(--ink-muted);padding:0 6px;" title="Delete release">&times;</button>
                        </td>
                      </tr>
                    `)
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelector('#btn-add-release')?.addEventListener('click', () => ctx.openNewReleaseModal());

  container.querySelector('#btn-export-rel-csv')?.addEventListener('click', () => {
    const csv = toCSV(
      ['ID', 'Product', 'Version', 'Environment', 'State', 'Issues Closed', 'Verified By', 'Date', 'Notes'],
      releases.map((r) => [
        r.id,
        r.product,
        r.version,
        r.environment,
        r.state,
        r.issuesClosed,
        byMember.get(r.verifiedBy)?.name || r.verifiedBy || '',
        r.releasedAt,
        r.notes,
      ])
    );
    downloadFile('turtil-releases.csv', csv);
    ctx.toast('Exported Releases CSV');
  });

  container.querySelectorAll('[data-rel-field]').forEach((el) => {
    el.addEventListener('change', () => {
      const silent = el.tagName === 'INPUT';
      ctx.updateRelease(el.dataset.relId, { [el.dataset.relField]: el.value.trim() }, { silent });
      if (silent) ctx.toast(`Saved ${el.dataset.relId}`);
    });
  });

  container.querySelectorAll('[data-del-rel]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.deleteRelease(btn.dataset.delRel));
  });
}

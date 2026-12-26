import { getRequirementFlags, toCSV } from '../turtil-rules.js';
import {
  esc,
  safeUrl,
  renderStatusToggle,
  renderFlags,
  downloadFile,
} from '../ui.js';

export function renderRequirementsView(container, state, ctx) {
  const now = new Date();
  const query = ctx.search.trim().toLowerCase();
  const byMember = new Map((state.members || []).map((m) => [m.id, m]));
  const list = state.requirements.filter((r) => {
    if (!query) return true;
    return `${r.id} ${r.title} ${r.product} ${r.usp} ${r.client} ${r.priorityStatus}`.toLowerCase().includes(query);
  });

  container.innerHTML = `
    <div class="toolbar">
      <div class="team-hint">
        Rule: Every design needs a <strong>one-page requirement</strong> &rarr; <strong>Venu approval in Teams</strong> &rarr; post to Product Internal chat tagging <strong>@Kumar @Ananya</strong> &rarr; track priority status.
      </div>
      <div class="filter-group">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-export-req-csv">CSV</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-req">+ New Requirement</button>
      </div>
    </div>

    <div class="handoff-list">
      ${
        list.length === 0
          ? `<div class="surface"><div class="empty-state"><strong>No requirements logged</strong>Add a one-page requirement to track Venu's approval and Kumar/Ananya follow-up.</div></div>`
          : list
              .map((r) => {
                const flags = getRequirementFlags(r, { members: state.members, now });
                const docHref = safeUrl(r.docUrl);
                return `
                  <article class="handoff-card">
                    <div class="handoff-card-top">
                      <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="task-id">${esc(r.id)}</span>
                          <span class="pill-stream">${esc(r.product)}</span>
                          <span class="pill-stream">${esc(r.usp)}</span>
                          <span style="font-size:12px;color:var(--ink-muted);">${esc(r.client)}</span>
                        </div>
                        <h3 style="font-size:15.5px;margin-top:6px;${r.status === 'Done' ? 'text-decoration:line-through;color:var(--ink-muted);' : ''}">${esc(r.title)}</h3>
                      </div>

                      <div style="display:flex;align-items:center;gap:8px;">
                        ${renderStatusToggle(r.id, r.status, 'data-toggle-req-status')}
                      </div>
                    </div>

                    ${r.summary ? `<p style="margin:8px 0 0;font-size:13px;color:var(--ink-secondary);">${esc(r.summary)}</p>` : ''}

                    <div style="margin-top:10px;" data-req-flags="${esc(r.id)}">${renderFlags(flags)}</div>

                    <div class="req-steps" role="group" aria-label="Approval gate steps">
                      <button type="button" class="req-step-btn ${r.onePageDocReady ? 'is-done' : 'is-warn'}" data-req-toggle="onePageDocReady" data-req-id="${esc(r.id)}">
                        ${r.onePageDocReady ? '&#10003;' : '1.'} 1-Page Req Ready
                      </button>
                      <button type="button" class="req-step-btn ${r.venuApproved ? 'is-done' : ''}" data-req-toggle="venuApproved" data-req-id="${esc(r.id)}">
                        ${r.venuApproved ? '&#10003;' : '2.'} Venu Approved (Teams)
                      </button>
                      <button type="button" class="req-step-btn ${r.taggedKumarAnanya ? 'is-done' : ''}" data-req-toggle="taggedKumarAnanya" data-req-id="${esc(r.id)}">
                        ${r.taggedKumarAnanya ? '&#10003;' : '3.'} Tagged @Kumar @Ananya
                      </button>
                      <button type="button" class="req-step-btn ${r.designStarted && !r.onePageDocReady ? 'is-warn' : ''}" data-req-toggle="designStarted" data-req-id="${esc(r.id)}">
                        ${r.designStarted ? 'Design Started' : 'Design Not Started'}
                      </button>
                    </div>

                    <div class="handoff-card-foot" style="flex-direction:column;align-items:stretch;gap:10px;">
                      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                        <label style="font-size:12px;color:var(--ink-secondary);display:inline-flex;align-items:center;gap:6px;">
                          Priority Status:
                          <input type="text" class="cap-input" style="width:140px;text-align:left;padding:0 8px;" value="${esc(r.priorityStatus || 'Pending')}" data-req-priority="${esc(r.id)}" aria-label="Priority status for ${esc(r.id)}" />
                        </label>
                        <label style="font-size:12px;color:var(--ink-secondary);display:inline-flex;align-items:center;gap:6px;">
                          Waiting on:
                          <select class="status-select" data-req-field="waitingOnId" data-req-id="${esc(r.id)}" aria-label="Waiting on for ${esc(r.id)}">
                            <option value="">(None)</option>
                            ${(state.members || []).map((m) => `<option value="${esc(m.id)}" ${r.waitingOnId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
                          </select>
                        </label>
                        <label style="font-size:12px;color:var(--ink-secondary);display:inline-flex;align-items:center;gap:6px;">
                          Asked:
                          <input type="date" class="att-cell-time" style="font-size:12px;" value="${esc(r.askedAt || '')}" data-req-field="askedAt" data-req-id="${esc(r.id)}" aria-label="Date asked for ${esc(r.id)}" />
                        </label>
                        <label style="font-size:12px;color:var(--ink-secondary);display:inline-flex;align-items:center;gap:5px;">
                          Chase (d):
                          <input type="number" min="1" max="30" class="cap-input" style="width:48px;" value="${esc(r.chaseAfterDays || 2)}" data-req-field="chaseAfterDays" data-req-id="${esc(r.id)}" aria-label="Chase after days for ${esc(r.id)}" />
                        </label>
                        ${docHref ? `<a href="${esc(docHref)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;">Open 1-page doc &#8599;</a>` : ''}
                      </div>

                      <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" data-copy-req-tag="${esc(r.id)}">Copy @Kumar @Ananya Msg</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-del-req="${esc(r.id)}" style="color:var(--risk-fg);">Delete</button>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')
      }
    </div>
  `;

  container.querySelector('#btn-add-req')?.addEventListener('click', () => ctx.openNewReqModal());

  container.querySelector('#btn-export-req-csv')?.addEventListener('click', () => {
    const csv = toCSV(
      ['ID', 'Title', 'Product', 'USP', 'Client', '1-Page Req', 'Venu Approved', 'Tagged Kumar & Ananya', 'Priority Status', 'Design Started', 'Waiting On', 'Asked At', 'Status', 'Doc URL'],
      state.requirements.map((r) => [
        r.id, r.title, r.product, r.usp, r.client,
        r.onePageDocReady ? 'Yes' : 'No',
        r.venuApproved ? 'Yes' : 'No',
        r.taggedKumarAnanya ? 'Yes' : 'No',
        r.priorityStatus,
        r.designStarted ? 'Yes' : 'No',
        r.waitingOnId ? (byMember.get(r.waitingOnId)?.name || r.waitingOnId) : '',
        r.askedAt || '',
        r.status,
        r.docUrl,
      ])
    );
    downloadFile('turtil-requirements-gate.csv', csv);
    ctx.toast('Exported Requirements Gate CSV');
  });

  container.querySelectorAll('[data-toggle-req-status]').forEach((el) => {
    el.addEventListener('change', (e) => ctx.setReqStatus(el.dataset.toggleReqStatus, e.target.value));
  });

  container.querySelectorAll('[data-req-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.toggleReqField(btn.dataset.reqId, btn.dataset.reqToggle));
  });

  container.querySelectorAll('[data-req-priority]').forEach((input) => {
    input.addEventListener('change', (e) => ctx.updateReqPriority(input.dataset.reqPriority, e.target.value));
  });

  container.querySelectorAll('[data-req-field]').forEach((el) => {
    el.addEventListener('change', () => {
      const id = el.dataset.reqId;
      const field = el.dataset.reqField;
      const val = field === 'chaseAfterDays' ? Number(el.value) || 2 : el.value;
      ctx.updateReqField(id, { [field]: val }, { silent: false });
    });
  });

  container.querySelectorAll('[data-copy-req-tag]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.copyTeamsTag(btn.dataset.copyReqTag));
  });

  container.querySelectorAll('[data-del-req]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.deleteReq(btn.dataset.delReq));
  });
}

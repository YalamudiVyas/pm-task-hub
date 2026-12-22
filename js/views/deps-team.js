import {
  analyzeGraph,
  computeGraphLayout,
  getUpstreamChain,
  getDownstreamChain,
} from '../graph.js';
import { esc, renderAvatar } from '../ui.js';

const GATE_COLORS = {
  ready: { fill: '#EAF5EF', stroke: '#156E4A', text: '#156E4A' },
  waiting: { fill: '#FDF3E1', stroke: '#9A5B06', text: '#9A5B06' },
  at_risk: { fill: '#FCECEB', stroke: '#B3261E', text: '#B3261E' },
  blocked: { fill: '#FCECEB', stroke: '#B3261E', text: '#B3261E' },
  done: { fill: '#EFEFEF', stroke: '#52525B', text: '#52525B' },
};

const GATE_LABELS = {
  ready: 'Ready',
  waiting: 'Waiting',
  at_risk: 'At Risk',
  blocked: 'Blocked',
  done: 'Done',
};

function truncate(str, maxLen = 26) {
  if (!str) return '';
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

export function renderDepsAndTeam(container, state, ctx) {
  const mode = ctx.depsTeamTab || 'map';

  const headerHtml = `
    <div class="toolbar">
      <div class="subtabs" role="tablist" aria-label="Dependency map and team directory">
        <button type="button" class="subtab ${mode === 'map' ? 'is-active' : ''}" data-subtab="map" role="tab" aria-selected="${mode === 'map'}">Dependency Map</button>
        <button type="button" class="subtab ${mode === 'team' ? 'is-active' : ''}" data-subtab="team" role="tab" aria-selected="${mode === 'team'}">Team &amp; Owners (${state.members.length})</button>
      </div>
      ${
        mode === 'team'
          ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-member">+ Add Member</button>`
          : `<span class="team-hint">Click a node to trace upstream &amp; downstream &middot; Double-click to inspect</span>`
      }
    </div>
    <div id="deps-team-body"></div>
  `;

  container.innerHTML = headerHtml;

  container.querySelectorAll('[data-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.depsTeamTab = btn.dataset.subtab;
      ctx.rerender();
    });
  });

  const body = container.querySelector('#deps-team-body');
  if (mode === 'team') {
    container.querySelector('#btn-add-member')?.addEventListener('click', () => ctx.openAddMemberModal());
    renderTeamDirectory(body, state, ctx);
  } else {
    renderMiniDepMap(body, state, ctx);
  }
}

function renderTeamDirectory(container, state, ctx) {
  container.innerHTML = `
    <p class="team-hint" style="margin:0 0 14px;">
      Edit names or product areas inline — updates immediately across Tasks, Requirements, Sales, and Sathwik reports.
    </p>
    <div class="team-directory-grid">
      ${state.members
        .map((m) => {
          const openCount = state.tasks.filter((t) => t.ownerId === m.id && t.status === 'Not Done').length;
          const p0Count = state.tasks.filter((t) => t.ownerId === m.id && t.status === 'Not Done' && t.priority === 'P0').length;
          return `
            <article class="member-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                  ${renderAvatar(m, 'md')}
                  <div style="min-width:0;">
                    <input type="text" class="member-area-input" style="font-weight:700;background:transparent;border-color:transparent;padding:2px 4px;" data-mem-name="${esc(m.id)}" value="${esc(m.name)}" aria-label="Name for ${esc(m.name)}" />
                    <div style="font-size:11.5px;color:var(--ink-muted);padding-left:4px;">${esc(m.role)} &middot; ${esc(m.team)}</div>
                  </div>
                </div>
              </div>
              <label style="font-size:11px;font-weight:600;color:var(--ink-muted);text-transform:uppercase;letter-spacing:0.05em;">
                Owned Area / Scope
                <input type="text" class="member-area-input" style="margin-top:4px;font-weight:400;" data-mem-area="${esc(m.id)}" value="${esc(m.area || '')}" placeholder="e.g. Expertz App, Driverz…" />
              </label>
              <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-secondary);padding-top:4px;border-top:1px solid var(--border);">
                <span><strong>${openCount}</strong> Not Done</span>
                <span style="${p0Count > 0 ? 'color:var(--risk-fg);font-weight:700;' : ''}">${p0Count} P0 open</span>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  container.querySelectorAll('[data-mem-name]').forEach((input) => {
    input.addEventListener('change', (e) => {
      if (e.target.value.trim()) ctx.updateMember(input.dataset.memName, { name: e.target.value.trim() });
    });
  });

  container.querySelectorAll('[data-mem-area]').forEach((input) => {
    input.addEventListener('change', (e) => {
      ctx.updateMember(input.dataset.memArea, { area: e.target.value.trim() });
    });
  });
}

function renderMiniDepMap(container, state, ctx) {
  const { tasks, members } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const meta = analyzeGraph(tasks);
  const layout = computeGraphLayout(tasks);
  const focusId = ctx.mapFocusId && tasks.some((t) => t.id === ctx.mapFocusId) ? ctx.mapFocusId : null;
  const upstreamSet = focusId ? getUpstreamChain(tasks, focusId) : new Set();
  const downstreamSet = focusId ? getDownstreamChain(tasks, focusId) : new Set();

  const edgeSvg = layout.edges
    .map((e) => {
      const x1 = e.from.x + e.from.width;
      const y1 = e.from.y + e.from.height / 2;
      const x2 = e.to.x;
      const y2 = e.to.y + e.to.height / 2;
      const dx = Math.max(38, Math.round((x2 - x1) * 0.48));
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`;

      const classes = ['dep-edge'];
      let marker = 'url(#arrow-default)';
      if (focusId) {
        const isUpEdge = upstreamSet.has(e.fromId) && (e.toId === focusId || upstreamSet.has(e.toId));
        const isDownEdge = downstreamSet.has(e.toId) && (e.fromId === focusId || downstreamSet.has(e.fromId));
        if (isUpEdge) {
          classes.push('is-upstream');
          marker = 'url(#arrow-up)';
        } else if (isDownEdge) {
          classes.push('is-downstream');
          marker = 'url(#arrow-down)';
        } else {
          classes.push('is-dimmed');
        }
      } else if (e.external) {
        classes.push('is-external');
        marker = 'url(#arrow-ext)';
      } else if (e.resolved) {
        classes.push('is-resolved');
        marker = 'url(#arrow-ok)';
      }
      return `<path class="${classes.join(' ')}" d="${d}" marker-end="${marker}" />`;
    })
    .join('');

  const nodeSvg = layout.nodes
    .map(({ task, x, y, width, height }) => {
      const m = meta.get(task.id);
      const owner = byMember.get(task.ownerId);
      const colors = GATE_COLORS[m?.gateState || 'ready'];
      const classes = ['dep-node'];
      if (m?.gateState === 'done') classes.push('is-done');
      if (m?.gateState === 'blocked' || m?.gateState === 'at_risk') classes.push('is-blocked');
      if (focusId) {
        if (task.id === focusId) classes.push('is-selected');
        else if (upstreamSet.has(task.id)) classes.push('is-upstream');
        else if (downstreamSet.has(task.id)) classes.push('is-downstream');
        else classes.push('is-dimmed');
      }
      const badgeText = task.priority === 'P0' ? 'P0' : GATE_LABELS[m?.gateState || 'ready'];
      return `
        <g class="${classes.join(' ')}" transform="translate(${x}, ${y})" data-node-id="${esc(task.id)}" role="button" tabindex="0">
          <rect class="dep-node-rect" width="${width}" height="${height}" rx="10" />
          <rect x="0" y="0" width="5" height="${height}" rx="2.5" fill="${task.priority === 'P0' && task.status !== 'Done' ? '#B3261E' : colors.stroke}" />
          <text x="15" y="24" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" fill="#78736A">${esc(task.id)}</text>
          <rect x="${width - 68}" y="11" width="56" height="19" rx="9.5" fill="${task.priority === 'P0' && task.status !== 'Done' ? '#B3261E' : colors.fill}" />
          <text x="${width - 40}" y="24" text-anchor="middle" font-family="Inter, sans-serif" font-size="10.5" font-weight="700" fill="${task.priority === 'P0' && task.status !== 'Done' ? '#FFFFFF' : colors.text}">${esc(badgeText)}</text>
          <text x="15" y="47" font-family="Plus Jakarta Sans, sans-serif" font-size="12.5" font-weight="700" fill="${m?.gateState === 'done' ? '#71717A' : '#18181B'}">${esc(truncate(task.title, 25))}</text>
          <text x="15" y="65" font-family="Inter, sans-serif" font-size="11" fill="#78736A">${esc(task.product)}</text>
          <circle cx="23" cy="80" r="8" fill="${esc(owner?.color || '#78736A')}" />
          <text x="23" y="83.5" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="7.5" font-weight="700" fill="#FFFFFF">${esc(owner?.initials || '?')}</text>
          <text x="36" y="83.5" font-family="Inter, sans-serif" font-size="11" fill="#524F49">${esc(owner?.name?.split(' ')[0] || 'Open')}</text>
          <text x="${width - 12}" y="83.5" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" fill="${m?.unlockImpact > 0 ? '#0F5C6E' : '#78736A'}">${m?.unlockImpact > 0 ? `Unblocks ${m.unlockImpact}` : esc(task.status)}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="map-shell">
      <div class="map-legend-bar">
        <div class="legend-items">
          <span class="legend-swatch"><span class="swatch-dot" style="background:#B3261E"></span>P0 / Blocked</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#156E4A"></span>Ready</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#D97706"></span>Upstream blocker</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#0F5C6E"></span>Downstream unlocked</span>
        </div>
        ${focusId ? `<button type="button" class="btn btn-ghost btn-sm" id="map-clear-focus">Clear trace</button>` : ''}
      </div>
      <div class="map-viewport">
        <svg class="dep-svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">
          <defs>
            <marker id="arrow-default" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#b9b4a8" /></marker>
            <marker id="arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#7ab896" /></marker>
            <marker id="arrow-ext" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#d9827d" /></marker>
            <marker id="arrow-up" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" /></marker>
            <marker id="arrow-down" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#0f5c6e" /></marker>
          </defs>
          <g>${edgeSvg}</g>
          <g>${nodeSvg}</g>
        </svg>
      </div>
    </div>
  `;

  container.querySelector('#map-clear-focus')?.addEventListener('click', () => {
    ctx.mapFocusId = null;
    ctx.rerender();
  });

  container.querySelectorAll('[data-node-id]').forEach((node) => {
    const id = node.dataset.nodeId;
    node.addEventListener('click', () => {
      ctx.mapFocusId = ctx.mapFocusId === id ? null : id;
      ctx.rerender();
    });
    node.addEventListener('dblclick', () => ctx.openDrawer(id));
  });
}

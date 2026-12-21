import {
  analyzeGraph,
  computeGraphLayout,
  getUpstreamChain,
  getDownstreamChain,
} from '../graph.js';
import { esc, GATE_LABELS } from '../ui.js';

const GATE_COLORS = {
  ready: { fill: '#EAF5EF', stroke: '#156E4A', text: '#156E4A' },
  waiting: { fill: '#FDF3E1', stroke: '#9A5B06', text: '#9A5B06' },
  at_risk: { fill: '#FCECEB', stroke: '#B3261E', text: '#B3261E' },
  blocked: { fill: '#FCECEB', stroke: '#B3261E', text: '#B3261E' },
  done: { fill: '#EFEFEF', stroke: '#52525B', text: '#52525B' },
};

function truncate(str, maxLen = 27) {
  if (!str) return '';
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

export function renderDepMap(container, state, ctx) {
  const { tasks, members } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const workstreams = ['All', ...new Set(tasks.map((t) => t.workstream))];

  const activeStream = ctx.mapStream || 'All';
  const zoom = ctx.mapZoom || 1;
  const hideDone = Boolean(ctx.mapHideDone);
  const query = ctx.search.trim().toLowerCase();

  let filteredTasks = tasks.filter((t) => {
    if (hideDone && t.status === 'done') return false;
    if (activeStream !== 'All' && t.workstream !== activeStream) return false;
    return true;
  });

  if (query) {
    const matchedIds = new Set(
      filteredTasks
        .filter((t) => {
          const owner = byMember.get(t.assigneeId)?.name || '';
          return `${t.id} ${t.title} ${owner} ${t.workstream}`.toLowerCase().includes(query);
        })
        .map((t) => t.id)
    );
    // Keep neighbors visible when searching so chains remain readable.
    if (matchedIds.size > 0) {
      const keep = new Set(matchedIds);
      for (const t of filteredTasks) {
        if (matchedIds.has(t.id)) {
          (t.blockedBy || []).forEach((id) => keep.add(id));
        } else if ((t.blockedBy || []).some((id) => matchedIds.has(id))) {
          keep.add(t.id);
        }
      }
      filteredTasks = filteredTasks.filter((t) => keep.has(t.id));
    } else {
      filteredTasks = [];
    }
  }

  const meta = analyzeGraph(tasks);
  const layout = computeGraphLayout(filteredTasks);
  const focusId = ctx.mapFocusId && filteredTasks.some((t) => t.id === ctx.mapFocusId)
    ? ctx.mapFocusId
    : null;
  const upstreamSet = focusId ? getUpstreamChain(filteredTasks, focusId) : new Set();
  const downstreamSet = focusId ? getDownstreamChain(filteredTasks, focusId) : new Set();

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
        const isUpEdge =
          upstreamSet.has(e.fromId) &&
          (e.toId === focusId || upstreamSet.has(e.toId));
        const isDownEdge =
          downstreamSet.has(e.toId) &&
          (e.fromId === focusId || downstreamSet.has(e.fromId));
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
      const owner = byMember.get(task.assigneeId);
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

      const impactLabel =
        m && m.unlockImpact > 0
          ? `Unblocks ${m.unlockImpact}`
          : m?.hasExternalBlocker
          ? 'External blocker'
          : `${task.effortHours}h`;

      return `
        <g class="${classes.join(' ')}" transform="translate(${x}, ${y})" data-node-id="${esc(task.id)}" role="button" tabindex="0" aria-label="${esc(task.id)} ${esc(task.title)} (${esc(GATE_LABELS[m?.gateState || 'ready'])})">
          <rect class="dep-node-rect" width="${width}" height="${height}" rx="10" />
          <rect x="0" y="0" width="5" height="${height}" rx="2.5" fill="${colors.stroke}" />
          <text x="15" y="24" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" fill="#78736A">${esc(task.id)}</text>
          <rect x="${width - 74}" y="11" width="62" height="19" rx="9.5" fill="${colors.fill}" />
          <text x="${width - 43}" y="24" text-anchor="middle" font-family="Inter, sans-serif" font-size="10.5" font-weight="600" fill="${colors.text}">${esc(GATE_LABELS[m?.gateState || 'ready'])}</text>
          <text x="15" y="47" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="12.8" font-weight="700" fill="${m?.gateState === 'done' ? '#71717A' : '#18181B'}">${esc(truncate(task.title, 26))}</text>
          <text x="15" y="65" font-family="Inter, sans-serif" font-size="11" fill="#78736A">${esc(task.workstream)}</text>
          <circle cx="23" cy="80" r="8" fill="${esc(owner?.color || '#78736A')}" />
          <text x="23" y="83.5" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="7.5" font-weight="700" fill="#FFFFFF">${esc(owner?.initials || '?')}</text>
          <text x="36" y="83.5" font-family="Inter, sans-serif" font-size="11" fill="#524F49">${esc(owner?.name?.split(' ')[0] || 'Open')}</text>
          <text x="${width - 12}" y="83.5" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="${m?.unlockImpact > 0 ? '600' : '400'}" fill="${m?.unlockImpact > 0 ? '#0F5C6E' : '#78736A'}">${esc(impactLabel)}</text>
        </g>
      `;
    })
    .join('');

  const focusTask = focusId ? tasks.find((t) => t.id === focusId) : null;

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group" role="group" aria-label="Filter dependency map by workstream">
        ${workstreams
          .map(
            (ws) => `
              <button type="button" class="chip ${activeStream === ws ? 'is-active' : ''}" data-stream="${esc(ws)}">${esc(ws)}</button>
            `
          )
          .join('')}
        <label class="checkbox-row" style="margin:0 0 0 8px;cursor:pointer;font-size:12.5px;">
          <input type="checkbox" id="map-hide-done" ${hideDone ? 'checked' : ''} />
          Hide completed
        </label>
      </div>

      <div class="map-controls">
        ${focusTask ? `<button type="button" class="btn btn-ghost btn-sm" id="map-clear-focus">Clear trace</button>` : ''}
        <button type="button" class="icon-btn" id="map-zoom-out" title="Zoom out" aria-label="Zoom out">&minus;</button>
        <span class="due-tag" style="min-width:42px;text-align:center;">${Math.round(zoom * 100)}%</span>
        <button type="button" class="icon-btn" id="map-zoom-in" title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" class="btn btn-secondary btn-sm" id="map-zoom-reset">Reset</button>
      </div>
    </div>

    <div class="map-shell">
      <div class="map-legend-bar">
        <div class="legend-items">
          <span class="legend-swatch"><span class="swatch-dot" style="background:#156E4A"></span>Ready</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#9A5B06"></span>Waiting</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#B3261E"></span>Blocked / At Risk</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#0F5C6E"></span>Downstream unlocked</span>
          <span class="legend-swatch"><span class="swatch-dot" style="background:#D97706"></span>Upstream blocker</span>
        </div>
        <span style="font-size:12px;color:var(--ink-muted);">Click a node to trace chain &middot; Double-click to edit</span>
      </div>

      <div class="map-viewport">
        ${
          filteredTasks.length === 0
            ? `<div class="empty-state" style="padding:72px 20px;"><strong>No tasks match this view</strong>Clear filters or add a task to visualize dependencies.</div>`
            : `
              <svg class="dep-svg" width="${Math.round(layout.width * zoom)}" height="${Math.round(layout.height * zoom)}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="Task dependency graph">
                <defs>
                  <marker id="arrow-default" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#b9b4a8" />
                  </marker>
                  <marker id="arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#7ab896" />
                  </marker>
                  <marker id="arrow-ext" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#d9827d" />
                  </marker>
                  <marker id="arrow-up" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
                  </marker>
                  <marker id="arrow-down" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#0f5c6e" />
                  </marker>
                </defs>
                <g>${edgeSvg}</g>
                <g>${nodeSvg}</g>
              </svg>
            `
        }
      </div>

      <div class="node-hint-strip">
        ${
          focusTask
            ? `<span>Tracing <strong>${esc(focusTask.id)}: ${esc(focusTask.title)}</strong> &mdash; ${upstreamSet.size} upstream blocker${upstreamSet.size === 1 ? '' : 's'}, ${downstreamSet.size} downstream task${downstreamSet.size === 1 ? '' : 's'}.</span>
               <div style="display:flex;gap:6px;">
                 <button type="button" class="btn btn-secondary btn-sm" id="map-open-drawer">Inspect &amp; Edit Links</button>
                 <button type="button" class="btn btn-ghost btn-sm" id="map-nudge-focus">Copy Nudge</button>
               </div>`
            : `<span>Showing <strong>${filteredTasks.length}</strong> tasks and <strong>${layout.edges.length}</strong> dependency link${layout.edges.length === 1 ? '' : 's'} across ${layout.maxCol + 1} stage${layout.maxCol === 0 ? '' : 's'}.</span>
               <span style="color:var(--ink-muted);">Cycle protection prevents circular links automatically.</span>`
        }
      </div>
    </div>
  `;

  container.querySelectorAll('[data-stream]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.mapStream = btn.dataset.stream;
      ctx.rerender();
    });
  });

  container.querySelector('#map-hide-done')?.addEventListener('change', (e) => {
    ctx.mapHideDone = e.target.checked;
    ctx.rerender();
  });

  container.querySelector('#map-zoom-in')?.addEventListener('click', () => {
    ctx.mapZoom = Math.min(1.5, Number(((ctx.mapZoom || 1) + 0.12).toFixed(2)));
    ctx.rerender();
  });

  container.querySelector('#map-zoom-out')?.addEventListener('click', () => {
    ctx.mapZoom = Math.max(0.64, Number(((ctx.mapZoom || 1) - 0.12).toFixed(2)));
    ctx.rerender();
  });

  container.querySelector('#map-zoom-reset')?.addEventListener('click', () => {
    ctx.mapZoom = 1;
    ctx.rerender();
  });

  container.querySelector('#map-clear-focus')?.addEventListener('click', () => {
    ctx.mapFocusId = null;
    ctx.rerender();
  });

  container.querySelector('#map-open-drawer')?.addEventListener('click', () => {
    if (focusId) ctx.openDrawer(focusId);
  });

  container.querySelector('#map-nudge-focus')?.addEventListener('click', () => {
    if (focusId) ctx.copyNudge(focusId);
  });

  container.querySelectorAll('[data-node-id]').forEach((node) => {
    const id = node.dataset.nodeId;
    node.addEventListener('click', () => {
      ctx.mapFocusId = ctx.mapFocusId === id ? null : id;
      ctx.rerender();
    });
    node.addEventListener('dblclick', () => {
      ctx.openDrawer(id);
    });
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        ctx.openDrawer(id);
      }
    });
  });
}

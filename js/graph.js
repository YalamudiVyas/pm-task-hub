/**
 * Pure dependency graph, blocker resolution, workload balance,
 * and coordination digest calculations for PM Task Hub.
 * Works identically in the browser (ES modules) and Node test runner.
 */

export const ACTIVE_STATUSES = new Set(['todo', 'in_progress', 'review']);

/**
 * Returns true if adding dependency (taskId depends on blockerId)
 * would introduce a cycle or self-loop in the task graph.
 */
export function wouldCreateCycle(tasks, taskId, blockerId) {
  if (!taskId || !blockerId) return false;
  if (taskId === blockerId) return true;

  const byId = new Map(tasks.map((t) => [t.id, t]));
  // Check whether blockerId already depends (directly or transitively) on taskId.
  const stack = [blockerId];
  const visited = new Set();

  while (stack.length > 0) {
    const current = stack.pop();
    if (current === taskId) return true;
    if (visited.has(current)) continue;
    visited.add(current);

    const node = byId.get(current);
    if (!node || !Array.isArray(node.blockedBy)) continue;
    for (const depId of node.blockedBy) {
      if (!visited.has(depId)) stack.push(depId);
    }
  }
  return false;
}

/**
 * Builds reverse adjacency map: taskId -> array of task IDs directly waiting on it.
 */
export function buildDependentsMap(tasks) {
  const dependents = new Map();
  for (const t of tasks) dependents.set(t.id, []);

  for (const t of tasks) {
    for (const depId of t.blockedBy || []) {
      if (dependents.has(depId)) {
        dependents.get(depId).push(t.id);
      }
    }
  }
  return dependents;
}

/**
 * Returns all transitive upstream blocker IDs (what taskId waits on).
 */
export function getUpstreamChain(tasks, taskId) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const result = new Set();
  const stack = [...(byId.get(taskId)?.blockedBy || [])];

  while (stack.length > 0) {
    const curr = stack.pop();
    if (result.has(curr) || curr === taskId) continue;
    if (!byId.has(curr)) continue;
    result.add(curr);
    for (const next of byId.get(curr).blockedBy || []) {
      if (!result.has(next)) stack.push(next);
    }
  }
  return result;
}

/**
 * Returns all transitive downstream dependent IDs (what taskId unblocks).
 */
export function getDownstreamChain(tasks, taskId, dependentsMap = null) {
  const rev = dependentsMap || buildDependentsMap(tasks);
  const result = new Set();
  const stack = [...(rev.get(taskId) || [])];

  while (stack.length > 0) {
    const curr = stack.pop();
    if (result.has(curr) || curr === taskId) continue;
    result.add(curr);
    for (const next of rev.get(curr) || []) {
      if (!result.has(next)) stack.push(next);
    }
  }
  return result;
}

/**
 * Returns integer days between an ISO date string (YYYY-MM-DD or timestamp) and refDate.
 * Positive = days in the future; negative = days overdue.
 */
export function daysUntil(dateStr, refDate = new Date()) {
  if (!dateStr) return null;
  const target = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  const ref = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  if (Number.isNaN(target.getTime())) return null;
  const tDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((tDay.getTime() - ref.getTime()) / 86400000);
}

/**
 * Returns integer days elapsed since a date/timestamp up to refDate.
 */
export function daysSince(dateStr, refDate = new Date()) {
  const d = daysUntil(dateStr, refDate);
  return d === null ? 0 : Math.max(0, -d);
}

/**
 * Computes enriched blocker/dependency metadata for every task.
 */
export function analyzeGraph(tasks, refDate = new Date()) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const dependentsMap = buildDependentsMap(tasks);
  const meta = new Map();

  for (const task of tasks) {
    const upstreamIds = (task.blockedBy || []).filter((id) => byId.has(id));
    const isTaskDone = (t) => t?.status === 'Done' || t?.status === 'done';
    const openUpstreamIds = upstreamIds.filter((id) => !isTaskDone(byId.get(id)));
    const directDownstreamIds = dependentsMap.get(task.id) || [];
    const openDirectDownstreamIds = directDownstreamIds.filter((id) => !isTaskDone(byId.get(id)));
    const transitiveDownstream = getDownstreamChain(tasks, task.id, dependentsMap);
    const openTransitiveDownstreamIds = [...transitiveDownstream].filter(
      (id) => !isTaskDone(byId.get(id))
    );

    const hasExternalBlocker = Boolean(task.externalBlocker?.active);
    const dueDelta = daysUntil(task.dueDate, refDate);
    const isOverdue = !isTaskDone(task) && dueDelta !== null && dueDelta < 0;
    const isDueSoon = !isTaskDone(task) && dueDelta !== null && dueDelta >= 0 && dueDelta <= 2;

    const hasOverdueUpstream = openUpstreamIds.some((id) => {
      const up = byId.get(id);
      const d = daysUntil(up.dueDate, refDate);
      return (d !== null && d < 0) || Boolean(up.externalBlocker?.active);
    });

    let gateState = 'ready';
    if (isTaskDone(task)) {
      gateState = 'done';
    } else if (hasExternalBlocker) {
      gateState = 'blocked';
    } else if (openUpstreamIds.length > 0) {
      gateState = hasOverdueUpstream || isOverdue || isDueSoon ? 'at_risk' : 'waiting';
    } else {
      gateState = 'ready';
    }

    const unlockImpact = isTaskDone(task) ? 0 : openTransitiveDownstreamIds.length;
    const blockedAgeDays = hasExternalBlocker
      ? daysSince(task.externalBlocker.since, refDate)
      : 0;

    meta.set(task.id, {
      upstreamIds,
      openUpstreamIds,
      directDownstreamIds,
      openDirectDownstreamIds,
      openTransitiveDownstreamIds,
      hasExternalBlocker,
      gateState,
      unlockImpact,
      dueDelta,
      isOverdue,
      isDueSoon,
      blockedAgeDays,
    });
  }

  return meta;
}

/**
 * Ranks active tasks that are blocking other open tasks (or have active external blockers)
 * so the PM immediately sees the highest-leverage bottlenecks.
 */
export function getTopBottlenecks(tasks, meta, limit = 6) {
  return tasks
    .filter((t) => t.status !== 'done' && t.status !== 'Done')
    .map((task) => {
      const m = meta.get(task.id);
      const score =
        m.unlockImpact * 10 +
        (m.hasExternalBlocker ? 14 : 0) +
        (m.isOverdue ? 8 : 0) +
        (task.priority === 'critical' || task.priority === 'P0' ? 6 : task.priority === 'high' || task.priority === 'P1' ? 3 : 0);
      return { task, meta: m, score };
    })
    .filter((item) => item.meta.unlockImpact > 0 || item.meta.hasExternalBlocker)
    .sort((a, b) => b.score - a.score || b.meta.unlockImpact - a.meta.unlockImpact)
    .slice(0, limit);
}

/**
 * Computes layered topological column positions for the SVG dependency graph.
 * Guarantees deterministic, overlap-free placement.
 */
export function computeGraphLayout(tasks, options = {}) {
  const {
    nodeWidth = 228,
    nodeHeight = 96,
    colGap = 86,
    rowGap = 28,
    padX = 40,
    padY = 40,
  } = options;

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const depthMemo = new Map();
  const visiting = new Set();

  function getDepth(id) {
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (visiting.has(id)) return 0; // safety guard if bad import contains cycle
    visiting.add(id);

    const task = byId.get(id);
    const deps = (task?.blockedBy || []).filter((d) => byId.has(d));
    let depth = 0;
    for (const d of deps) {
      depth = Math.max(depth, getDepth(d) + 1);
    }
    visiting.delete(id);
    depthMemo.set(id, depth);
    return depth;
  }

  for (const t of tasks) getDepth(t.id);

  const columns = new Map();
  for (const t of tasks) {
    const col = depthMemo.get(t.id) || 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(t);
  }

  const priorityRank = { P0: 0, critical: 0, P1: 1, high: 1, P2: 2, medium: 2, low: 3 };
  const maxCol = columns.size > 0 ? Math.max(...columns.keys()) : 0;

  let maxRows = 1;
  for (let c = 0; c <= maxCol; c++) {
    const colTasks = columns.get(c) || [];
    colTasks.sort((a, b) => {
      const pDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2);
      if (pDiff !== 0) return pDiff;
      return a.id.localeCompare(b.id);
    });
    maxRows = Math.max(maxRows, colTasks.length);
  }

  const nodes = [];
  const positions = new Map();
  const totalHeight = Math.max(
    420,
    padY * 2 + maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap
  );

  for (let c = 0; c <= maxCol; c++) {
    const colTasks = columns.get(c) || [];
    const colHeight = colTasks.length * nodeHeight + Math.max(0, colTasks.length - 1) * rowGap;
    const startY = Math.max(padY, Math.round((totalHeight - colHeight) / 2));

    colTasks.forEach((task, idx) => {
      const x = padX + c * (nodeWidth + colGap);
      const y = startY + idx * (nodeHeight + rowGap);
      positions.set(task.id, { x, y, col: c, row: idx, width: nodeWidth, height: nodeHeight });
      nodes.push({ task, x, y, col: c, row: idx, width: nodeWidth, height: nodeHeight });
    });
  }

  const edges = [];
  for (const task of tasks) {
    const to = positions.get(task.id);
    if (!to) continue;
    for (const depId of task.blockedBy || []) {
      const from = positions.get(depId);
      if (!from) continue;
      const fromTask = byId.get(depId);
      edges.push({
        id: `${depId}->${task.id}`,
        fromId: depId,
        toId: task.id,
        from,
        to,
        resolved: fromTask?.status === 'done',
        external: Boolean(fromTask?.externalBlocker?.active),
      });
    }
  }

  const width = Math.max(
    720,
    padX * 2 + (maxCol + 1) * nodeWidth + maxCol * colGap
  );

  return { nodes, edges, positions, width, height: totalHeight, maxCol };
}

/**
 * Calculates team member workload, utilization %, active/blocked counts,
 * and balance band.
 */
export function calculateTeamWorkload(members, tasks, meta = null) {
  const graphMeta = meta || analyzeGraph(tasks);
  return members.map((member) => {
    const assigned = tasks.filter((t) => t.assigneeId === member.id);
    const activeTasks = assigned.filter((t) => ACTIVE_STATUSES.has(t.status));
    const completedTasks = assigned.filter((t) => t.status === 'done');
    const blockedTasks = activeTasks.filter((t) => {
      const m = graphMeta.get(t.id);
      return m && (m.gateState === 'blocked' || m.gateState === 'waiting' || m.gateState === 'at_risk');
    });
    const unblockingTasks = activeTasks.filter((t) => {
      const m = graphMeta.get(t.id);
      return m && m.unlockImpact > 0;
    });

    const allocatedHours = activeTasks.reduce((sum, t) => sum + (Number(t.effortHours) || 0), 0);
    const capacityHours = Math.max(1, Number(member.capacityHours) || 40);
    const utilization = Math.round((allocatedHours / capacityHours) * 100);
    const availableHours = Math.max(0, capacityHours - allocatedHours);

    let loadStatus = 'balanced';
    if (utilization > 100) loadStatus = 'overloaded';
    else if (utilization >= 85) loadStatus = 'heavy';
    else if (utilization < 55) loadStatus = 'light';

    return {
      member,
      assigned,
      activeTasks,
      completedTasks,
      blockedTasks,
      unblockingTasks,
      allocatedHours,
      capacityHours,
      availableHours,
      utilization,
      loadStatus,
    };
  });
}

/**
 * Generates a Slack / standup-ready Markdown coordination digest.
 */
export function buildCoordinationDigest(state, refDate = new Date()) {
  const { project, members, tasks, handoffs } = state;
  const byMember = new Map(members.map((m) => [m.id, m]));
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const meta = analyzeGraph(tasks, refDate);
  const bottlenecks = getTopBottlenecks(tasks, meta, 5);
  const workloads = calculateTeamWorkload(members, tasks, meta);
  const overloaded = workloads.filter((w) => w.loadStatus === 'overloaded');
  const pendingHandoffs = handoffs.filter((h) => h.status === 'pending' || h.status === 'needs_info');
  const dateLabel = refDate.toISOString().slice(0, 10);

  const lines = [
    `## ${project.name} — Coordination Digest (${dateLabel})`,
    '',
  ];

  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const blockedCount = tasks.filter((t) => {
    const s = meta.get(t.id)?.gateState;
    return s === 'blocked' || s === 'at_risk';
  }).length;
  lines.push(
    `**Snapshot:** ${doneCount}/${tasks.length} done · ${blockedCount} blocked/at-risk · ${pendingHandoffs.length} pending handoffs`
  );
  lines.push('');

  lines.push('### Top Blockers & Unlock Leverage');
  if (bottlenecks.length === 0) {
    lines.push('- No active bottlenecks.');
  } else {
    for (const item of bottlenecks) {
      const owner = byMember.get(item.task.assigneeId)?.name || 'Unassigned';
      const ext = item.meta.hasExternalBlocker
        ? ` [External: ${item.task.externalBlocker.reason} — waiting on ${item.task.externalBlocker.waitingOn}]`
        : '';
      lines.push(
        `- **${item.task.id} ${item.task.title}** (${owner}) — unblocks ${item.meta.unlockImpact} task${item.meta.unlockImpact === 1 ? '' : 's'}${ext}`
      );
    }
  }
  lines.push('');

  lines.push('### Workload Alerts');
  if (overloaded.length === 0) {
    lines.push('- Team capacity is balanced across all members.');
  } else {
    for (const w of overloaded) {
      lines.push(
        `- **${w.member.name}** (${w.member.role}): ${w.allocatedHours}h / ${w.capacityHours}h (${w.utilization}% — ${w.allocatedHours - w.capacityHours}h over)`
      );
    }
  }
  lines.push('');

  lines.push('### Pending Handoffs');
  if (pendingHandoffs.length === 0) {
    lines.push('- All handoffs acknowledged.');
  } else {
    for (const h of pendingHandoffs) {
      const from = byMember.get(h.fromMemberId)?.name || 'Unknown';
      const to = byMember.get(h.toMemberId)?.name || 'Unknown';
      const taskTitle = byTask.get(h.taskId)?.title || h.taskId;
      lines.push(`- **${h.taskId}** (${taskTitle}): ${from} -> ${to} — ${h.summary}`);
    }
  }

  return lines.join('\n');
}

/**
 * Generates a concise nudge message for a single blocked or bottleneck task.
 */
export function buildNudgeMessage(task, meta, members, allTasks) {
  const byMember = new Map(members.map((m) => [m.id, m]));
  const byTask = new Map(allTasks.map((t) => [t.id, t]));
  const owner = byMember.get(task.assigneeId)?.name || 'Team';
  const target = meta?.hasExternalBlocker ? task.externalBlocker.waitingOn : owner;

  const downstreamTitles = (meta?.openTransitiveDownstreamIds || [])
    .slice(0, 3)
    .map((id) => byTask.get(id)?.id || id);
  const moreCount = Math.max(0, (meta?.openTransitiveDownstreamIds?.length || 0) - 3);
  const downstreamText =
    downstreamTitles.length > 0
      ? ` It currently unblocks ${downstreamTitles.join(', ')}${moreCount > 0 ? ` (+${moreCount} more)` : ''}.`
      : '';

  if (meta?.hasExternalBlocker) {
    return `Hi ${target} — checking in on **${task.id}: ${task.title}** (${task.externalBlocker.reason}, waiting ${meta.blockedAgeDays}d).${downstreamText} Do you have an ETA or anything you need from us to clear this?`;
  }

  return `Hi ${target} — quick sync on **${task.id}: ${task.title}** (due ${task.dueDate || 'TBD'}).${downstreamText} Let me know if anything is blocking progress or if we should shift load.`;
}

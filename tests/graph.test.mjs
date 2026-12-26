import test from 'node:test';
import assert from 'node:assert/strict';

import {
  wouldCreateCycle,
  getUpstreamChain,
  getDownstreamChain,
  analyzeGraph,
  getTopBottlenecks,
  computeGraphLayout,
  calculateTeamWorkload,
  buildCoordinationDigest,
  buildNudgeMessage,
} from '../js/graph.js';

const sampleTasks = [
  { id: 'T-1', title: 'Spec', status: 'In Progress', priority: 'P0', ownerId: 'a', effortHours: 10, dueDate: '2026-12-20', blockedBy: [], externalBlocker: null },
  { id: 'T-2', title: 'API', status: 'Not Done', priority: 'P1', ownerId: 'a', effortHours: 18, dueDate: '2026-12-22', blockedBy: ['T-1'], externalBlocker: null },
  { id: 'T-3', title: 'UI', status: 'Not Done', priority: 'P1', ownerId: 'b', effortHours: 12, dueDate: '2026-12-23', blockedBy: ['T-2'], externalBlocker: null },
  { id: 'T-4', title: 'Legal', status: 'In Progress', priority: 'P0', ownerId: 'b', effortHours: 6, dueDate: '2026-12-19', blockedBy: [], externalBlocker: { active: true, waitingOn: 'Legal', reason: 'Approval pending', since: '2026-12-17' } },
  { id: 'T-5', title: 'Launch', status: 'Not Done', priority: 'P0', ownerId: 'b', effortHours: 8, dueDate: '2026-12-28', blockedBy: ['T-3', 'T-4'], externalBlocker: null },
  { id: 'T-6', title: 'Archived Note', status: 'Done', priority: 'P2', ownerId: 'a', effortHours: 20, dueDate: '2026-12-10', blockedBy: [], externalBlocker: null },
];

const sampleMembers = [
  { id: 'a', name: 'Alex', role: 'Backend', capacityHours: 24 },
  { id: 'b', name: 'Bella', role: 'Frontend', capacityHours: 32 },
];

test('wouldCreateCycle detects self-loops, direct cycles, and transitive cycles', () => {
  assert.equal(wouldCreateCycle(sampleTasks, 'T-1', 'T-1'), true);
  assert.equal(wouldCreateCycle(sampleTasks, 'T-1', 'T-2'), true);
  assert.equal(wouldCreateCycle(sampleTasks, 'T-1', 'T-5'), true);
  assert.equal(wouldCreateCycle(sampleTasks, 'T-4', 'T-2'), false);
  assert.equal(wouldCreateCycle(sampleTasks, 'T-5', 'T-1'), false);
});

test('upstream and downstream chain traversal matches transitive dependencies', () => {
  assert.deepEqual([...getUpstreamChain(sampleTasks, 'T-5')].sort(), ['T-1', 'T-2', 'T-3', 'T-4']);
  assert.deepEqual([...getDownstreamChain(sampleTasks, 'T-1')].sort(), ['T-2', 'T-3', 'T-5']);
  assert.deepEqual([...getDownstreamChain(sampleTasks, 'T-5')], []);
});

test('analyzeGraph computes gate states and unlock impact accurately', () => {
  const ref = new Date('2026-12-21T12:00:00Z');
  const meta = analyzeGraph(sampleTasks, ref);

  assert.equal(meta.get('T-1').gateState, 'ready');
  assert.equal(meta.get('T-1').unlockImpact, 3);
  assert.equal(meta.get('T-1').isOverdue, true);

  // T-2 waits on overdue T-1 so it should be flagged at_risk.
  assert.equal(meta.get('T-2').gateState, 'at_risk');
  assert.equal(meta.get('T-4').gateState, 'blocked');
  assert.equal(meta.get('T-4').blockedAgeDays, 4);
  assert.equal(meta.get('T-6').gateState, 'done');

  const top = getTopBottlenecks(sampleTasks, meta, 3);
  assert.equal(top[0].task.id, 'T-1');
});

test('computeGraphLayout assigns strictly increasing columns for directed edges', () => {
  const layout = computeGraphLayout(sampleTasks);
  assert.equal(layout.nodes.length, sampleTasks.length);
  assert.equal(layout.edges.length, 4);
  for (const edge of layout.edges) {
    assert.ok(edge.from.col < edge.to.col, `${edge.fromId} should precede ${edge.toId}`);
  }
});

test('computeGraphLayout marks outgoing edges from Done blockers as resolved', () => {
  const tasks = [
    { id: 'T-A', title: 'Upstream Done', status: 'Done', priority: 'P0', ownerId: 'a', blockedBy: [] },
    { id: 'T-B', title: 'Middle Open', status: 'In Progress', priority: 'P1', ownerId: 'b', blockedBy: ['T-A'] },
    { id: 'T-C', title: 'Downstream Open', status: 'Not Done', priority: 'P2', ownerId: 'b', blockedBy: ['T-B'] },
  ];
  const layout = computeGraphLayout(tasks);
  const doneEdge = layout.edges.find((e) => e.id === 'T-A->T-B');
  const openEdge = layout.edges.find((e) => e.id === 'T-B->T-C');
  assert.ok(doneEdge, 'expected edge T-A->T-B');
  assert.ok(openEdge, 'expected edge T-B->T-C');
  assert.equal(doneEdge.resolved, true);
  assert.equal(openEdge.resolved, false);
});

test('calculateTeamWorkload excludes completed tasks and flags overload', () => {
  const workloads = calculateTeamWorkload(sampleMembers, sampleTasks);
  const alex = workloads.find((w) => w.member.id === 'a');
  const bella = workloads.find((w) => w.member.id === 'b');

  // Alex: T-1 (10h) + T-2 (18h) = 28h / 24h (T-6 is Done, excluded).
  assert.equal(alex.allocatedHours, 28);
  assert.equal(alex.loadStatus, 'overloaded');
  assert.equal(alex.utilization, 117);

  // Bella: T-3 (12h) + T-4 (6h) + T-5 (8h) = 26h / 32h = 81%.
  assert.equal(bella.allocatedHours, 26);
  assert.equal(bella.loadStatus, 'balanced');
});

test('buildCoordinationDigest and buildNudgeMessage include key coordination context', () => {
  const state = {
    project: { name: 'Demo Launch' },
    members: sampleMembers,
    tasks: sampleTasks,
    handoffs: [
      { id: 'H-1', taskId: 'T-2', fromMemberId: 'a', toMemberId: 'b', status: 'pending', summary: 'API ready for review' },
    ],
  };
  const digest = buildCoordinationDigest(state, new Date('2026-12-21T12:00:00Z'));
  assert.match(digest, /Demo Launch/);
  assert.match(digest, /T-1 Spec/);
  assert.match(digest, /Alex/);
  assert.match(digest, /API ready for review/);

  const meta = analyzeGraph(sampleTasks, new Date('2026-12-21T12:00:00Z'));
  const nudge = buildNudgeMessage(sampleTasks[3], meta.get('T-4'), sampleMembers, sampleTasks);
  assert.match(nudge, /Legal/);
  assert.match(nudge, /T-5/);
});

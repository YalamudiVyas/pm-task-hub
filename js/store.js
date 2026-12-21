/**
 * Lightweight client-side store backed by localStorage with
 * reactive subscriptions, undo snapshots, and JSON import/export.
 */

import { createSeedState } from './seed.js';
import { wouldCreateCycle } from './graph.js';

const STORAGE_KEY = 'pm-task-hub:workspace:v1';

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function loadInitialState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.members)) {
      return createSeedState();
    }
    if (!Array.isArray(parsed.handoffs)) parsed.handoffs = [];
    if (!parsed.project) parsed.project = createSeedState().project;
    return parsed;
  } catch {
    return createSeedState();
  }
}

class WorkspaceStore {
  constructor() {
    this.state = loadInitialState();
    this.listeners = new Set();
    this.undoSnapshot = null;
    this.undoLabel = '';
  }

  getState() {
    return this.state;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota / privacy mode errors gracefully.
    }
    for (const fn of this.listeners) fn(this.state);
  }

  captureUndo(label) {
    this.undoSnapshot = clone(this.state);
    this.undoLabel = label;
  }

  canUndo() {
    return Boolean(this.undoSnapshot);
  }

  undo() {
    if (!this.undoSnapshot) return null;
    const label = this.undoLabel;
    this.state = this.undoSnapshot;
    this.undoSnapshot = null;
    this.undoLabel = '';
    this.emit();
    return label;
  }

  nextTaskId() {
    let maxNum = 100;
    for (const t of this.state.tasks) {
      const m = String(t.id).match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `PM-${maxNum + 1}`;
  }

  nextHandoffId() {
    let maxNum = 0;
    for (const h of this.state.handoffs) {
      const m = String(h.id).match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `HO-${maxNum + 1}`;
  }

  addTask(data) {
    const id = this.nextTaskId();
    const task = {
      id,
      title: data.title.trim(),
      workstream: data.workstream || 'Platform',
      assigneeId: data.assigneeId || this.state.members[0]?.id || '',
      status: data.status || 'todo',
      priority: data.priority || 'medium',
      effortHours: Math.max(1, Number(data.effortHours) || 4),
      dueDate: data.dueDate || '',
      blockedBy: Array.isArray(data.blockedBy) ? [...new Set(data.blockedBy)] : [],
      externalBlocker: data.externalBlocker || null,
      notes: (data.notes || '').trim(),
    };
    this.state.tasks.push(task);
    this.emit();
    return task;
  }

  updateTask(taskId, patch) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    Object.assign(task, patch);
    this.emit();
    return task;
  }

  deleteTask(taskId) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return false;
    this.captureUndo(`Deleted ${task.id}`);
    this.state.tasks = this.state.tasks.filter((t) => t.id !== taskId);
    for (const t of this.state.tasks) {
      if (Array.isArray(t.blockedBy)) {
        t.blockedBy = t.blockedBy.filter((id) => id !== taskId);
      }
    }
    this.state.handoffs = this.state.handoffs.filter((h) => h.taskId !== taskId);
    this.emit();
    return true;
  }

  addDependency(taskId, blockerId) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    const blocker = this.state.tasks.find((t) => t.id === blockerId);
    if (!task || !blocker) return { ok: false, error: 'Task not found.' };
    if (taskId === blockerId) return { ok: false, error: 'A task cannot block itself.' };
    if ((task.blockedBy || []).includes(blockerId)) {
      return { ok: false, error: `${taskId} already waits on ${blockerId}.` };
    }
    if (wouldCreateCycle(this.state.tasks, taskId, blockerId)) {
      return {
        ok: false,
        error: `Circular dependency blocked: ${blockerId} already depends on ${taskId}.`,
      };
    }
    task.blockedBy = [...(task.blockedBy || []), blockerId];
    this.emit();
    return { ok: true };
  }

  removeDependency(taskId, blockerId) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return false;
    this.captureUndo(`Removed link ${blockerId} -> ${taskId}`);
    task.blockedBy = (task.blockedBy || []).filter((id) => id !== blockerId);
    this.emit();
    return true;
  }

  setExternalBlocker(taskId, blockerObj) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    if (!blockerObj) {
      this.captureUndo(`Cleared blocker on ${taskId}`);
      task.externalBlocker = null;
    } else {
      const today = new Date().toISOString().slice(0, 10);
      task.externalBlocker = {
        active: true,
        waitingOn: blockerObj.waitingOn.trim(),
        reason: blockerObj.reason.trim(),
        since: blockerObj.since || today,
      };
    }
    this.emit();
    return task;
  }

  addHandoff(data) {
    const id = this.nextHandoffId();
    const handoff = {
      id,
      taskId: data.taskId,
      fromMemberId: data.fromMemberId,
      toMemberId: data.toMemberId,
      status: data.status || 'pending',
      summary: data.summary.trim(),
      watchouts: (data.watchouts || '').trim(),
      link: (data.link || '').trim(),
      createdAt: new Date().toISOString().slice(0, 10),
      acceptedAt: null,
    };
    this.state.handoffs.unshift(handoff);
    if (data.reassignTask && data.toMemberId) {
      const task = this.state.tasks.find((t) => t.id === data.taskId);
      if (task) task.assigneeId = data.toMemberId;
    }
    this.emit();
    return handoff;
  }

  updateHandoffStatus(handoffId, status) {
    const h = this.state.handoffs.find((x) => x.id === handoffId);
    if (!h) return null;
    h.status = status;
    if (status === 'accepted') {
      h.acceptedAt = new Date().toISOString().slice(0, 10);
    }
    this.emit();
    return h;
  }

  deleteHandoff(handoffId) {
    this.captureUndo('Deleted handoff note');
    this.state.handoffs = this.state.handoffs.filter((h) => h.id !== handoffId);
    this.emit();
  }

  updateMemberCapacity(memberId, capacityHours) {
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) return null;
    m.capacityHours = Math.max(4, Math.min(80, Number(capacityHours) || 32));
    this.emit();
    return m;
  }

  addMember(data) {
    const name = data.name.trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `member-${Date.now()}`;
    let id = slug;
    let n = 2;
    while (this.state.members.some((m) => m.id === id)) {
      id = `${slug}-${n++}`;
    }
    const parts = name.split(/\s+/).filter(Boolean);
    const initials = (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2)).toUpperCase();
    const palette = ['#0F5C6E', '#156E4A', '#B45309', '#475569', '#9F1239', '#1D4ED8'];
    const member = {
      id,
      name,
      role: (data.role || 'Contributor').trim(),
      team: (data.team || 'Product').trim(),
      initials,
      color: palette[this.state.members.length % palette.length],
      capacityHours: Math.max(4, Math.min(80, Number(data.capacityHours) || 32)),
    };
    this.state.members.push(member);
    this.emit();
    return member;
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.members)) {
      throw new Error('JSON file must include "tasks" and "members" arrays.');
    }
    this.captureUndo('Imported workspace JSON');
    this.state = {
      version: 1,
      project: parsed.project || createSeedState().project,
      members: parsed.members,
      tasks: parsed.tasks,
      handoffs: Array.isArray(parsed.handoffs) ? parsed.handoffs : [],
    };
    this.emit();
  }

  resetDemo() {
    this.captureUndo('Reset to demo workspace');
    this.state = createSeedState();
    this.emit();
  }
}

export const store = new WorkspaceStore();

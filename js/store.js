/**
 * Client-side store for Turtil Ops & Release Hub backed by localStorage
 * with reactive updates, undo snapshots, JSON import/export, and CSV export.
 */

import { createTurtilSeedState } from './seed.js';
import { wouldCreateCycle } from './graph.js';
import { todayISO, getISTMinutesNow } from './turtil-rules.js';

const STORAGE_KEY = 'turtil-ops-hub:workspace:v3';

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function normalizeState(raw) {
  const seed = createTurtilSeedState();
  if (!raw || !Array.isArray(raw.tasks) || !Array.isArray(raw.members)) {
    return seed;
  }
  const istDate = getISTMinutesNow().dateKey;
  const routine =
    raw.routine && raw.routine.dateKey === istDate
      ? raw.routine
      : { dateKey: istDate, checked: {} };

  const migrateSingleUsp = (usp, fallback = 'Institution Desk') => {
    if (!usp) return fallback;
    return usp === 'Content / Branding Page' ? 'Branding Page' : usp;
  };
  const migrateUspList = (list) => {
    if (!Array.isArray(list)) return [];
    const out = new Set();
    for (const u of list) {
      if (u === 'Content / Branding Page') {
        out.add('Content');
        out.add('Branding Page');
      } else if (u) {
        out.add(u);
      }
    }
    return [...out];
  };

  const normalizeStatus = (val) => {
    if (val === 'Done' || val === 'done') return 'Done';
    if (val === 'In Progress' || val === 'in_progress' || val === 'In progress') return 'In Progress';
    return 'Not Done';
  };

  return {
    version: 3,
    project: raw.project || seed.project,
    members: raw.members,
    tasks: raw.tasks.map((t) => ({
      ...t,
      status: normalizeStatus(t.status),
      priority: t.priority === 'P0' || t.priority === 'P1' || t.priority === 'P2' ? t.priority : t.priority === 'critical' ? 'P0' : t.priority === 'high' ? 'P1' : 'P2',
      ownerId: t.ownerId || t.assigneeId || raw.members[0]?.id || 'vyas',
      category: t.category || 'QA & Bugs',
      product: t.product || 'Expertz Web',
      usp: migrateSingleUsp(t.usp),
      client: t.client || 'All Clients',
      blockedBy: Array.isArray(t.blockedBy) ? t.blockedBy : [],
      followUpDate: t.followUpDate || '',
      hasOnePageReq: t.hasOnePageReq !== undefined ? Boolean(t.hasOnePageReq) : true,
      salesBlocker: Boolean(t.salesBlocker),
    })),
    requirements: Array.isArray(raw.requirements)
      ? raw.requirements.map((r) => ({ ...r, usp: migrateSingleUsp(r.usp), status: normalizeStatus(r.status) }))
      : seed.requirements,
    salesItems: Array.isArray(raw.salesItems)
      ? raw.salesItems.map((s) => ({ ...s, usp: migrateSingleUsp(s.usp, 'Admissions'), status: normalizeStatus(s.status) }))
      : seed.salesItems,
    schools: Array.isArray(raw.schools)
      ? raw.schools.map((s) => ({
          ...s,
          city: s.city || '',
          salesperson: s.salesperson || '',
          contact: s.contact || '',
          onboarded: s.onboarded || 'YES',
          usingNow: s.usingNow ?? 'No',
          reasonNotUsing: s.reasonNotUsing || '',
          needs: s.needs || '',
          ktGiven: s.ktGiven || 'No',
          nextFollowUpDate: s.nextFollowUpDate || '',
          followUpBy: s.followUpBy || '',
          status: normalizeStatus(s.status),
          activeApps: Array.isArray(s.activeApps) ? s.activeApps : [],
          activeUsps: migrateUspList(s.activeUsps),
        }))
      : seed.schools,
    routine,
  };
}

function loadInitialState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeState(createTurtilSeedState());
    return normalizeState(JSON.parse(raw));
  } catch {
    return normalizeState(createTurtilSeedState());
  }
}

class WorkspaceStore {
  constructor() {
    this.state = loadInitialState();
    this.listeners = new Set();
    this.localChangeListeners = new Set();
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

  onLocalChange(fn) {
    this.localChangeListeners.add(fn);
    return () => this.localChangeListeners.delete(fn);
  }

  emit(fromRemote = false) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota or private browsing errors gracefully.
    }
    for (const fn of this.listeners) fn(this.state);
    if (!fromRemote) {
      for (const fn of this.localChangeListeners) fn(this.state);
    }
  }

  applyRemoteState(remoteState) {
    this.state = normalizeState(remoteState);
    this.emit(true);
  }

  captureUndo(label) {
    this.undoSnapshot = clone(this.state);
    this.undoLabel = label;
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

  nextId(prefix, list, start = 100) {
    let maxNum = start;
    for (const item of list) {
      const m = String(item.id || '').match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `${prefix}-${String(maxNum + 1).padStart(prefix === 'TRT' ? 3 : 2, '0')}`;
  }

  /* ---- Sheet 1: Tasks & P0 Log ---- */
  addTask(data) {
    const id = this.nextId('TRT', this.state.tasks, 100);
    const task = {
      id,
      title: data.title.trim(),
      category: data.category || 'QA & Bugs',
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Institution Desk',
      client: (data.client || 'All Clients').trim(),
      ownerId: data.ownerId || this.state.members[0]?.id || 'vyas',
      priority: data.priority || 'P1',
      status: data.status === 'Done' ? 'Done' : data.status === 'In Progress' ? 'In Progress' : 'Not Done',
      reportedAt: data.reportedAt || new Date().toISOString(),
      completedAt: data.status === 'Done' ? new Date().toISOString() : null,
      dueDate: data.dueDate || todayISO(),
      followUpDate: data.followUpDate || '',
      hasOnePageReq: data.hasOnePageReq !== undefined ? Boolean(data.hasOnePageReq) : data.category !== 'Requirements & Design',
      salesBlocker: Boolean(data.salesBlocker),
      blockedBy: Array.isArray(data.blockedBy) ? [...new Set(data.blockedBy)] : [],
      externalBlocker: data.externalBlocker || null,
      notes: (data.notes || '').trim(),
    };
    this.state.tasks.unshift(task);
    this.emit();
    return task;
  }

  bulkAddTasks(linesText, defaults = {}) {
    const lines = linesText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    const created = [];
    for (const line of lines) {
      created.push(
        this.addTask({
          title: line,
          category: defaults.category || 'QA & Bugs',
          product: defaults.product || 'Expertz Web',
          usp: defaults.usp || 'Institution Desk',
          priority: defaults.priority || 'P1',
          ownerId: defaults.ownerId || 'vyas',
          client: defaults.client || 'All Clients',
          status: 'Not Done',
        })
      );
    }
    return created;
  }

  updateTask(taskId, patch) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    if (patch.status === 'Done' && task.status !== 'Done') {
      patch.completedAt = new Date().toISOString();
    } else if (patch.status && patch.status !== 'Done' && task.status === 'Done') {
      patch.completedAt = null;
    }
    Object.assign(task, patch);
    this.emit();
    return task;
  }

  setTaskStatus(taskId, status) {
    const valid = status === 'Done' || status === 'In Progress' ? status : 'Not Done';
    return this.updateTask(taskId, { status: valid });
  }

  toggleTaskStatus(taskId) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    const next = task.status === 'Done' ? 'Not Done' : 'Done';
    return this.updateTask(taskId, { status: next });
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
      return { ok: false, error: `Circular dependency blocked: ${blockerId} already depends on ${taskId}.` };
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
      task.externalBlocker = {
        active: true,
        waitingOn: blockerObj.waitingOn.trim(),
        reason: blockerObj.reason.trim(),
        since: blockerObj.since || todayISO(),
      };
    }
    this.emit();
    return task;
  }

  /* ---- Sheet 2: Requirements & Design Gate ---- */
  addRequirement(data) {
    const id = this.nextId('REQ', this.state.requirements, 0);
    const req = {
      id,
      title: data.title.trim(),
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Institution Desk',
      client: (data.client || 'All Clients').trim(),
      ownerId: data.ownerId || 'vyas',
      docUrl: (data.docUrl || '').trim(),
      summary: (data.summary || '').trim(),
      onePageDocReady: Boolean(data.onePageDocReady),
      venuApproved: Boolean(data.venuApproved),
      taggedKumarAnanya: Boolean(data.taggedKumarAnanya),
      priorityStatus: (data.priorityStatus || 'Pending').trim(),
      designStarted: Boolean(data.designStarted),
      status: 'Not Done',
      updatedAt: todayISO(),
    };
    this.state.requirements.unshift(req);
    this.emit();
    return req;
  }

  updateRequirement(reqId, patch) {
    const req = this.state.requirements.find((r) => r.id === reqId);
    if (!req) return null;
    Object.assign(req, patch, { updatedAt: todayISO() });
    this.emit();
    return req;
  }

  deleteRequirement(reqId) {
    this.captureUndo(`Deleted ${reqId}`);
    this.state.requirements = this.state.requirements.filter((r) => r.id !== reqId);
    this.emit();
  }

  /* ---- Sheet 3: Sales Blockers & Onboarding Dates ---- */
  addSalesItem(data) {
    const id = this.nextId('SLS', this.state.salesItems, 0);
    const item = {
      id,
      client: data.client.trim(),
      onboardingDate: data.onboardingDate || todayISO(),
      feature: data.feature.trim(),
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Admissions',
      featureSupported: data.featureSupported || 'No',
      ownerId: data.ownerId || 'vyas',
      status: 'Not Done',
      notes: (data.notes || '').trim(),
    };
    this.state.salesItems.unshift(item);
    this.emit();
    return item;
  }

  updateSalesItem(id, patch) {
    const item = this.state.salesItems.find((s) => s.id === id);
    if (!item) return null;
    Object.assign(item, patch);
    this.emit();
    return item;
  }

  deleteSalesItem(id) {
    this.captureUndo(`Deleted ${id}`);
    this.state.salesItems = this.state.salesItems.filter((s) => s.id !== id);
    this.emit();
  }

  promoteSalesToP0(salesId) {
    const item = this.state.salesItems.find((s) => s.id === salesId);
    if (!item) return null;
    return this.addTask({
      title: `[Sales Blocker] ${item.client}: ${item.feature}`,
      category: 'Clients & Sales',
      product: item.product,
      usp: item.usp,
      client: item.client,
      ownerId: item.ownerId,
      priority: 'P0',
      status: 'Not Done',
      dueDate: item.onboardingDate,
      salesBlocker: true,
      hasOnePageReq: true,
      notes: `Promoted from ${item.id}. Feature supported: ${item.featureSupported}. Onboarding date: ${item.onboardingDate}. ${item.notes || ''}`.trim(),
    });
  }

  /* ---- Sheet 4: Client & School Usage (SharePoint-aligned) ---- */
  addSchool(data) {
    const id = this.nextId('SCH', this.state.schools, 0);
    const school = {
      id,
      client: (data.client || data.city || 'Other').trim(),
      schoolName: data.schoolName.trim(),
      city: (data.city || '').trim(),
      salesperson: (data.salesperson || '').trim(),
      contact: (data.contact || '').trim(),
      onboarded: data.onboarded || 'YES',
      usingNow: data.usingNow ?? 'No',
      reasonNotUsing: (data.reasonNotUsing || '').trim(),
      needs: (data.needs || '').trim(),
      ktGiven: data.ktGiven || 'No',
      nextFollowUpDate: data.nextFollowUpDate || '',
      followUpBy: (data.followUpBy || '').trim(),
      status: data.status === 'Done' ? 'Done' : 'Not Done',
      activeApps: Array.isArray(data.activeApps) ? data.activeApps : ['Expertz Web'],
      activeUsps: Array.isArray(data.activeUsps) ? data.activeUsps : ['Admissions'],
      health: data.health || 'Active',
      lastUpdated: data.lastUpdated || todayISO(),
      notes: (data.notes || '').trim(),
    };
    this.state.schools.unshift(school);
    this.emit();
    return school;
  }

  updateSchool(id, patch) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    Object.assign(sc, patch);
    this.emit();
    return sc;
  }

  markSchoolCheckedToday(id) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    sc.lastUpdated = todayISO();
    this.emit();
    return sc;
  }

  toggleSchoolApp(id, appName) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    const set = new Set(sc.activeApps || []);
    if (set.has(appName)) set.delete(appName);
    else set.add(appName);
    sc.activeApps = [...set];
    sc.lastUpdated = todayISO();
    this.emit();
    return sc;
  }

  toggleSchoolUsp(id, uspName) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    const set = new Set(sc.activeUsps || []);
    if (set.has(uspName)) set.delete(uspName);
    else set.add(uspName);
    sc.activeUsps = [...set];
    sc.lastUpdated = todayISO();
    this.emit();
    return sc;
  }

  deleteSchool(id) {
    this.captureUndo(`Removed ${id}`);
    this.state.schools = this.state.schools.filter((s) => s.id !== id);
    this.emit();
  }

  /* ---- Team & Roles ---- */
  addMember(data) {
    const name = data.name.trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `m-${Date.now()}`;
    let id = slug;
    let n = 2;
    while (this.state.members.some((m) => m.id === id)) id = `${slug}-${n++}`;
    const parts = name.split(/\s+/).filter(Boolean);
    const initials = (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2)).toUpperCase();
    const palette = ['#0F5C6E', '#156E4A', '#B45309', '#475569', '#9F1239', '#1D4ED8', '#6D28D9'];
    const member = {
      id,
      name,
      role: (data.role || 'Developer').trim(),
      team: (data.team || 'Engineering').trim(),
      area: (data.area || '').trim(),
      initials,
      color: palette[this.state.members.length % palette.length],
      capacityHours: 36,
    };
    this.state.members.push(member);
    this.emit();
    return member;
  }

  updateMember(memberId, patch) {
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) return null;
    Object.assign(m, patch);
    if (patch.name) {
      const parts = m.name.trim().split(/\s+/).filter(Boolean);
      m.initials = (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : m.name.slice(0, 2)).toUpperCase();
    }
    this.emit();
    return m;
  }

  /* ---- Daily Checkpoints (9:30 / 11:30 / 1:30 / 4:00 / 6:00 IST) ---- */
  toggleCheckpoint(cpId) {
    const istDate = getISTMinutesNow().dateKey;
    if (!this.state.routine || this.state.routine.dateKey !== istDate) {
      this.state.routine = { dateKey: istDate, checked: {} };
    }
    this.state.routine.checked[cpId] = !this.state.routine.checked[cpId];
    this.emit();
  }

  /* ---- Attendance (Check-In / Check-Out) ---- */
  upsertAttendance(dateStr, patch) {
    if (!Array.isArray(this.state.attendance)) this.state.attendance = [];
    let entry = this.state.attendance.find((a) => a.date === dateStr);
    if (!entry) {
      entry = {
        id: `ATT-${dateStr}`,
        date: dateStr,
        checkIn: '',
        checkOut: '',
        mode: 'Office',
        notes: '',
      };
      this.state.attendance.unshift(entry);
    }
    Object.assign(entry, patch);
    this.state.attendance.sort((a, b) => b.date.localeCompare(a.date));
    this.emit();
    return entry;
  }

  deleteAttendance(dateStr) {
    this.captureUndo(`Removed attendance ${dateStr}`);
    this.state.attendance = (this.state.attendance || []).filter((a) => a.date !== dateStr);
    this.emit();
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.members)) {
      throw new Error('JSON must include "tasks" and "members" arrays.');
    }
    this.captureUndo('Imported workspace JSON');
    this.state = normalizeState(parsed);
    this.emit();
  }

  resetDemo() {
    this.captureUndo('Reset to Turtil sample data');
    this.state = normalizeState(createTurtilSeedState());
    this.emit();
  }
}

export const store = new WorkspaceStore();

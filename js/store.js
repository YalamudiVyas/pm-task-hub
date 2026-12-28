/**
 * Client-side store for Turtil Ops & Release Hub backed by localStorage
 * with reactive updates, undo snapshots, silent inline edits, JSON import/export,
 * 90-day usage/routine/report logs, recurring task generation, and releases.
 */

import { createTurtilSeedState } from './seed.js';
import { wouldCreateCycle } from './graph.js';
import {
  todayISO,
  addDaysISO,
  getISTMinutesNow,
  generateDueRecurring,
  isDone,
} from './turtil-rules.js';

const STORAGE_KEY = 'turtil-ops-hub:workspace:v3';
const LEGACY_STORAGE_KEY = 'turtil-ops-hub:workspace:v2';
const LOG_RETENTION_DAYS = 90;

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function normalizeStatus(val) {
  if (val === 'Done' || val === 'done') return 'Done';
  if (val === 'In Progress' || val === 'in_progress' || val === 'In progress') return 'In Progress';
  return 'Not Done';
}

function migrateSingleUsp(usp, fallback = 'Institution Desk') {
  if (!usp) return fallback;
  return usp === 'Content / Branding Page' ? 'Branding Page' : usp;
}

function migrateUspList(list) {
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
}

function trimByDate(list, dateKey = 'date', days = LOG_RETENTION_DAYS, todayStr = todayISO()) {
  if (!Array.isArray(list)) return [];
  const cutoff = addDaysISO(todayStr, -days);
  return list.filter((entry) => {
    const d = String(entry?.[dateKey] || '').slice(0, 10);
    return !d || d >= cutoff;
  });
}

function normalizeLinks(links) {
  if (!Array.isArray(links)) return [];
  return links
    .filter((l) => l && typeof l.url === 'string' && l.url.trim())
    .map((l) => ({
      label: String(l.label || '').trim() || 'Link',
      url: String(l.url).trim(),
    }));
}

export function normalizeState(raw) {
  const seed = createTurtilSeedState();
  if (!raw || !Array.isArray(raw.tasks) || !Array.isArray(raw.members)) {
    return seed;
  }
  const istDate = getISTMinutesNow().dateKey;

  // Preserve previous day's routine inside routineLog before rolling over.
  const baseRoutineLog = Array.isArray(raw.routineLog) ? [...raw.routineLog] : [];
  let routine = { dateKey: istDate, checked: {} };
  if (raw.routine && raw.routine.dateKey === istDate) {
    routine = {
      dateKey: istDate,
      checked: raw.routine.checked && typeof raw.routine.checked === 'object' ? { ...raw.routine.checked } : {},
    };
  } else if (raw.routine && raw.routine.dateKey && raw.routine.checked && Object.keys(raw.routine.checked).length > 0) {
    if (!baseRoutineLog.some((r) => r.date === raw.routine.dateKey)) {
      baseRoutineLog.push({ date: raw.routine.dateKey, checked: { ...raw.routine.checked } });
    }
  }

  return {
    ...raw,
    version: 3,
    project: raw.project || seed.project,
    members: raw.members,
    tasks: raw.tasks.map((t) => ({
      ...t,
      status: normalizeStatus(t.status),
      priority:
        t.priority === 'P0' || t.priority === 'P1' || t.priority === 'P2'
          ? t.priority
          : t.priority === 'critical'
          ? 'P0'
          : t.priority === 'high'
          ? 'P1'
          : 'P2',
      ownerId: t.ownerId || t.assigneeId || raw.members[0]?.id || 'vyas',
      category: t.category || 'QA & Bugs',
      product: t.product || 'Expertz Web',
      usp: migrateSingleUsp(t.usp),
      client: t.client || 'All Clients',
      blockedBy: Array.isArray(t.blockedBy) ? t.blockedBy : [],
      followUpDate: t.followUpDate || '',
      hasOnePageReq: t.hasOnePageReq !== undefined ? Boolean(t.hasOnePageReq) : true,
      salesBlocker: Boolean(t.salesBlocker),
      reportedToSathwik: Boolean(t.reportedToSathwik),
      reportedToSathwikAt: t.reportedToSathwikAt || null,
      waitingOnId: t.waitingOnId || '',
      askedAt: t.askedAt || '',
      chaseAfterDays: Number(t.chaseAfterDays) > 0 ? Number(t.chaseAfterDays) : 2,
      links: normalizeLinks(t.links),
      recurringId: t.recurringId || '',
    })),
    requirements: Array.isArray(raw.requirements)
      ? raw.requirements.map((r) => ({
          ...r,
          usp: migrateSingleUsp(r.usp),
          status: normalizeStatus(r.status),
          waitingOnId: r.waitingOnId || '',
          askedAt: r.askedAt || '',
          chaseAfterDays: Number(r.chaseAfterDays) > 0 ? Number(r.chaseAfterDays) : 2,
          links: normalizeLinks(r.links),
        }))
      : seed.requirements,
    salesItems: Array.isArray(raw.salesItems)
      ? raw.salesItems.map((s) => ({
          ...s,
          usp: migrateSingleUsp(s.usp, 'Admissions'),
          status: normalizeStatus(s.status),
        }))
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
    attendance: Array.isArray(raw.attendance) ? raw.attendance : [],
    usageLog: trimByDate(Array.isArray(raw.usageLog) ? raw.usageLog : [], 'date', LOG_RETENTION_DAYS, istDate),
    routineLog: trimByDate(baseRoutineLog, 'date', LOG_RETENTION_DAYS, istDate),
    reportArchive: trimByDate(Array.isArray(raw.reportArchive) ? raw.reportArchive : [], 'date', LOG_RETENTION_DAYS, istDate),
    recurringTasks: Array.isArray(raw.recurringTasks) ? raw.recurringTasks : seed.recurringTasks,
    releases: Array.isArray(raw.releases) ? raw.releases : seed.releases,
    driRotation: {
      order:
        Array.isArray(raw.driRotation?.order) && raw.driRotation.order.filter((n) => String(n || '').trim()).length > 0
          ? raw.driRotation.order.map((n) => String(n).trim()).filter(Boolean)
          : [...seed.driRotation.order],
      anchorMonday:
        typeof raw.driRotation?.anchorMonday === 'string' && raw.driRotation.anchorMonday.length === 10
          ? raw.driRotation.anchorMonday
          : seed.driRotation.anchorMonday,
      overrideName: String(raw.driRotation?.overrideName || '').trim(),
      overrideWeek: String(raw.driRotation?.overrideWeek || '').trim(),
    },
    settings: {
      officeHoursSla: Boolean(raw.settings?.officeHoursSla),
      browserNotifications: Boolean(raw.settings?.browserNotifications),
    },
  };
}

function loadInitialState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return normalizeState(createTurtilSeedState());
    }
    let raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Migrate orphaned v2 workspace into v3 seamlessly.
      const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        const migrated = normalizeState(JSON.parse(legacy));
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
      return normalizeState(createTurtilSeedState());
    }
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

  persistLocal() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      }
    } catch {
      // Ignore storage quota or private browsing errors gracefully.
    }
  }

  emit(fromRemote = false, options = {}) {
    this.persistLocal();
    if (!options.silent) {
      for (const fn of this.listeners) fn(this.state);
    }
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
    for (const item of list || []) {
      const m = String(item.id || '').match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `${prefix}-${String(maxNum + 1).padStart(prefix === 'TRT' ? 3 : 2, '0')}`;
  }

  /* ---- Sheet 1: Tasks & P0 Log ---- */
  addTask(data, options = {}) {
    const id = this.nextId('TRT', this.state.tasks, 100);
    const status = normalizeStatus(data.status);
    const task = {
      id,
      title: String(data.title || '').trim(),
      category: data.category || 'QA & Bugs',
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Institution Desk',
      client: String(data.client || 'All Clients').trim(),
      ownerId: data.ownerId || this.state.members[0]?.id || 'vyas',
      priority: data.priority || 'P1',
      status,
      reportedAt: data.reportedAt || new Date().toISOString(),
      completedAt: status === 'Done' ? new Date().toISOString() : null,
      dueDate: data.dueDate || todayISO(),
      followUpDate: data.followUpDate || '',
      hasOnePageReq: data.hasOnePageReq !== undefined ? Boolean(data.hasOnePageReq) : data.category !== 'Requirements & Design',
      salesBlocker: Boolean(data.salesBlocker),
      reportedToSathwik: Boolean(data.reportedToSathwik),
      reportedToSathwikAt: data.reportedToSathwikAt || null,
      waitingOnId: data.waitingOnId || '',
      askedAt: data.askedAt || (data.waitingOnId ? todayISO() : ''),
      chaseAfterDays: Number(data.chaseAfterDays) > 0 ? Number(data.chaseAfterDays) : 2,
      links: normalizeLinks(data.links),
      recurringId: data.recurringId || '',
      blockedBy: Array.isArray(data.blockedBy) ? [...new Set(data.blockedBy)] : [],
      externalBlocker: data.externalBlocker || null,
      notes: String(data.notes || '').trim(),
    };
    this.state.tasks.unshift(task);
    if (!options.batch) this.emit();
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
        this.addTask(
          {
            title: line,
            category: defaults.category || 'QA & Bugs',
            product: defaults.product || 'Expertz Web',
            usp: defaults.usp || 'Institution Desk',
            priority: defaults.priority || 'P1',
            ownerId: defaults.ownerId || 'vyas',
            client: defaults.client || 'All Clients',
            status: 'Not Done',
          },
          { batch: true }
        )
      );
    }
    if (created.length > 0) this.emit();
    return created;
  }

  updateTask(taskId, patch, options = {}) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    const nextPatch = { ...patch };
    if (nextPatch.status === 'Done' && task.status !== 'Done') {
      nextPatch.completedAt = new Date().toISOString();
    } else if (nextPatch.status && nextPatch.status !== 'Done' && task.status === 'Done') {
      nextPatch.completedAt = null;
    }
    if (nextPatch.waitingOnId && !task.askedAt && nextPatch.askedAt === undefined) {
      nextPatch.askedAt = todayISO();
    } else if (nextPatch.waitingOnId === '' && nextPatch.askedAt === undefined) {
      nextPatch.askedAt = '';
    }
    Object.assign(task, nextPatch);
    this.emit(false, options);
    return task;
  }

  setTaskStatus(taskId, status) {
    return this.updateTask(taskId, { status: normalizeStatus(status) });
  }

  toggleTaskStatus(taskId) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    return this.updateTask(taskId, { status: isDone(task) ? 'Not Done' : 'Done' });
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

  addTaskLink(taskId, label, url) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task || !url?.trim()) return null;
    task.links = [...normalizeLinks(task.links), { label: (label || 'Link').trim(), url: url.trim() }];
    this.emit();
    return task;
  }

  removeTaskLink(taskId, index) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    task.links = normalizeLinks(task.links).filter((_, i) => i !== index);
    this.emit();
    return task;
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
      title: String(data.title || '').trim(),
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Institution Desk',
      client: String(data.client || 'All Clients').trim(),
      ownerId: data.ownerId || 'vyas',
      docUrl: String(data.docUrl || '').trim(),
      summary: String(data.summary || '').trim(),
      onePageDocReady: Boolean(data.onePageDocReady),
      venuApproved: Boolean(data.venuApproved),
      taggedKumarAnanya: Boolean(data.taggedKumarAnanya),
      priorityStatus: String(data.priorityStatus || 'Pending').trim(),
      designStarted: Boolean(data.designStarted),
      waitingOnId: data.waitingOnId || '',
      askedAt: data.askedAt || (data.waitingOnId ? todayISO() : ''),
      chaseAfterDays: Number(data.chaseAfterDays) > 0 ? Number(data.chaseAfterDays) : 2,
      links: normalizeLinks(data.links),
      status: 'Not Done',
      updatedAt: todayISO(),
    };
    this.state.requirements.unshift(req);
    this.emit();
    return req;
  }

  updateRequirement(reqId, patch, options = {}) {
    const req = this.state.requirements.find((r) => r.id === reqId);
    if (!req) return null;
    const nextPatch = { ...patch, updatedAt: todayISO() };
    if (nextPatch.waitingOnId && !req.askedAt && nextPatch.askedAt === undefined) {
      nextPatch.askedAt = todayISO();
    } else if (nextPatch.waitingOnId === '' && nextPatch.askedAt === undefined) {
      nextPatch.askedAt = '';
    }
    Object.assign(req, nextPatch);
    this.emit(false, options);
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
      client: String(data.client || '').trim(),
      onboardingDate: data.onboardingDate || todayISO(),
      feature: String(data.feature || '').trim(),
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Admissions',
      featureSupported: data.featureSupported || 'No',
      ownerId: data.ownerId || 'vyas',
      status: 'Not Done',
      notes: String(data.notes || '').trim(),
    };
    this.state.salesItems.unshift(item);
    this.emit();
    return item;
  }

  updateSalesItem(id, patch, options = {}) {
    const item = this.state.salesItems.find((s) => s.id === id);
    if (!item) return null;
    Object.assign(item, patch);
    this.emit(false, options);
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

  /* ---- Sheet 4: Client & School Usage + 90-Day Usage Log ---- */
  upsertUsageSnapshot(school, dateStr = todayISO()) {
    if (!Array.isArray(this.state.usageLog)) this.state.usageLog = [];
    const entry = {
      date: dateStr,
      schoolId: school.id,
      schoolName: school.schoolName,
      client: school.client || '',
      usingNow: school.usingNow || '',
      health: school.health || 'Active',
      apps: [...(school.activeApps || [])],
      usps: [...(school.activeUsps || [])],
      note: school.notes || '',
    };
    const idx = this.state.usageLog.findIndex(
      (e) => e.date === dateStr && e.schoolId === school.id
    );
    if (idx >= 0) this.state.usageLog[idx] = entry;
    else this.state.usageLog.push(entry);
    this.state.usageLog = trimByDate(this.state.usageLog, 'date', LOG_RETENTION_DAYS, dateStr);
  }

  snapshotAllSchoolsToday(dateStr = todayISO()) {
    for (const sc of this.state.schools || []) {
      this.upsertUsageSnapshot(sc, dateStr);
    }
    this.emit();
  }

  addSchool(data) {
    const id = this.nextId('SCH', this.state.schools, 0);
    const school = {
      id,
      client: String(data.client || data.city || 'Other').trim(),
      schoolName: String(data.schoolName || '').trim(),
      city: String(data.city || '').trim(),
      salesperson: String(data.salesperson || '').trim(),
      contact: String(data.contact || '').trim(),
      onboarded: data.onboarded || 'YES',
      usingNow: data.usingNow ?? 'No',
      reasonNotUsing: String(data.reasonNotUsing || '').trim(),
      needs: String(data.needs || '').trim(),
      ktGiven: data.ktGiven || 'No',
      nextFollowUpDate: data.nextFollowUpDate || '',
      followUpBy: String(data.followUpBy || '').trim(),
      status: normalizeStatus(data.status),
      activeApps: Array.isArray(data.activeApps) ? data.activeApps : ['Expertz Web'],
      activeUsps: Array.isArray(data.activeUsps) ? data.activeUsps : ['Admissions'],
      health: data.health || 'Active',
      lastUpdated: data.lastUpdated || todayISO(),
      notes: String(data.notes || '').trim(),
    };
    this.state.schools.unshift(school);
    this.upsertUsageSnapshot(school, school.lastUpdated);
    this.emit();
    return school;
  }

  updateSchool(id, patch, options = {}) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    const keys = Object.keys(patch || {});
    const isStatusOnly = keys.length === 1 && keys[0] === 'status';
    Object.assign(sc, patch);
    if (!isStatusOnly) {
      const today = todayISO();
      sc.lastUpdated = today;
      this.upsertUsageSnapshot(sc, today);
    }
    this.emit(false, options);
    return sc;
  }

  markSchoolCheckedToday(id) {
    const sc = this.state.schools.find((s) => s.id === id);
    if (!sc) return null;
    const today = todayISO();
    sc.lastUpdated = today;
    this.upsertUsageSnapshot(sc, today);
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
    const today = todayISO();
    sc.lastUpdated = today;
    this.upsertUsageSnapshot(sc, today);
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
    const today = todayISO();
    sc.lastUpdated = today;
    this.upsertUsageSnapshot(sc, today);
    this.emit();
    return sc;
  }

  deleteSchool(id) {
    this.captureUndo(`Removed ${id}`);
    this.state.schools = this.state.schools.filter((s) => s.id !== id);
    this.emit();
  }

  /* ---- Sheet 6: Releases ---- */
  addRelease(data) {
    if (!Array.isArray(this.state.releases)) this.state.releases = [];
    const id = this.nextId('REL', this.state.releases, 0);
    const rel = {
      id,
      product: data.product || 'Expertz Web',
      version: String(data.version || '').trim(),
      environment: data.environment || 'Staging',
      state: data.state || 'Merged',
      issuesClosed: String(data.issuesClosed || '').trim(),
      verifiedBy: data.verifiedBy || 'vyas',
      releasedAt: data.releasedAt || todayISO(),
      notes: String(data.notes || '').trim(),
    };
    this.state.releases.unshift(rel);
    this.emit();
    return rel;
  }

  updateRelease(id, patch, options = {}) {
    const rel = (this.state.releases || []).find((r) => r.id === id);
    if (!rel) return null;
    Object.assign(rel, patch);
    this.emit(false, options);
    return rel;
  }

  deleteRelease(id) {
    this.captureUndo(`Deleted ${id}`);
    this.state.releases = (this.state.releases || []).filter((r) => r.id !== id);
    this.emit();
  }

  /* ---- Recurring Tasks ---- */
  addRecurringTask(data) {
    if (!Array.isArray(this.state.recurringTasks)) this.state.recurringTasks = [];
    const id = this.nextId('REC', this.state.recurringTasks, 0);
    const tpl = {
      id,
      title: String(data.title || '').trim(),
      category: data.category || 'QA & Bugs',
      product: data.product || 'Expertz Web',
      usp: data.usp || 'Institution Desk',
      client: String(data.client || 'All Clients').trim(),
      ownerId: data.ownerId || 'vyas',
      priority: data.priority || 'P2',
      frequency: data.frequency || 'weekdays',
      dayOfWeek: data.dayOfWeek !== undefined ? Number(data.dayOfWeek) : 1,
      dayOfMonth: data.dayOfMonth !== undefined ? Number(data.dayOfMonth) : 1,
      dueTime: data.dueTime || '10:00',
      enabled: data.enabled !== false,
      lastGeneratedDate: '',
    };
    this.state.recurringTasks.push(tpl);
    this.emit();
    return tpl;
  }

  updateRecurringTask(id, patch) {
    const tpl = (this.state.recurringTasks || []).find((r) => r.id === id);
    if (!tpl) return null;
    Object.assign(tpl, patch);
    this.emit();
    return tpl;
  }

  deleteRecurringTask(id) {
    this.captureUndo(`Removed recurring ${id}`);
    this.state.recurringTasks = (this.state.recurringTasks || []).filter((r) => r.id !== id);
    this.emit();
  }

  runRecurringGenerator(todayStr = todayISO(), emitIfChanged = true) {
    const { tasksToAdd, nextRecurringTasks } = generateDueRecurring(this.state, todayStr);
    const changed =
      tasksToAdd.length > 0 ||
      JSON.stringify(nextRecurringTasks) !== JSON.stringify(this.state.recurringTasks || []);
    if (!changed) return 0;
    this.state.recurringTasks = nextRecurringTasks;
    for (const payload of tasksToAdd) {
      this.addTask(payload, { batch: true });
    }
    if (emitIfChanged) this.emit();
    else this.persistLocal();
    return tasksToAdd.length;
  }

  /* ---- Report Archive ---- */
  archiveReport(text, now = new Date()) {
    if (!Array.isArray(this.state.reportArchive)) this.state.reportArchive = [];
    const date = todayISO(now);
    const coveredP0Ids = (this.state.tasks || [])
      .filter((t) => t.priority === 'P0' && !isDone(t))
      .map((t) => t.id);
    const entry = {
      id: this.nextId('RPT', this.state.reportArchive, 0),
      date,
      createdAt: now.toISOString(),
      coveredP0Ids,
      text,
    };
    this.state.reportArchive.unshift(entry);
    this.state.reportArchive = trimByDate(this.state.reportArchive, 'date', LOG_RETENTION_DAYS, date);
    this.emit();
    return entry;
  }

  /* ---- Team & Roles ---- */
  addMember(data) {
    const name = String(data.name || '').trim();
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
      role: String(data.role || 'Developer').trim(),
      team: String(data.team || 'Engineering').trim(),
      area: String(data.area || '').trim(),
      initials,
      color: palette[this.state.members.length % palette.length],
      capacityHours: 36,
    };
    this.state.members.push(member);
    this.emit();
    return member;
  }

  updateMember(memberId, patch, options = {}) {
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) return null;
    Object.assign(m, patch);
    if (patch.name) {
      const parts = m.name.trim().split(/\s+/).filter(Boolean);
      m.initials = (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : m.name.slice(0, 2)).toUpperCase();
    }
    this.emit(false, options);
    return m;
  }

  /* ---- Daily Checkpoints (9:30 / 11:30 / 1:30 / 4:00 / 6:00 IST) + routineLog ---- */
  toggleCheckpoint(cpId) {
    const istDate = getISTMinutesNow().dateKey;
    if (!this.state.routine || this.state.routine.dateKey !== istDate) {
      this.state.routine = { dateKey: istDate, checked: {} };
    }
    this.state.routine.checked[cpId] = !this.state.routine.checked[cpId];
    if (!Array.isArray(this.state.routineLog)) this.state.routineLog = [];
    const idx = this.state.routineLog.findIndex((r) => r.date === istDate);
    const snapshot = { date: istDate, checked: { ...this.state.routine.checked } };
    if (idx >= 0) this.state.routineLog[idx] = snapshot;
    else this.state.routineLog.push(snapshot);
    this.state.routineLog = trimByDate(this.state.routineLog, 'date', LOG_RETENTION_DAYS, istDate);
    this.emit();
  }

  /* ---- Attendance (Check-In / Check-Out) ---- */
  upsertAttendance(dateStr, patch, options = {}) {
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
    this.emit(false, options);
    return entry;
  }

  deleteAttendance(dateStr) {
    this.captureUndo(`Removed attendance ${dateStr}`);
    this.state.attendance = (this.state.attendance || []).filter((a) => a.date !== dateStr);
    this.emit();
  }

  /* ---- DRI Rotation (Directly Responsible Person) ---- */
  updateDriRotation(patch) {
    const current = this.state.driRotation || {
      order: ['Aditya', 'Surekha', 'Varun', 'Anil', 'Irfan', 'Lokesh'],
      anchorMonday: '2026-12-28',
      overrideName: '',
      overrideWeek: '',
    };
    this.state.driRotation = { ...current, ...patch };
    this.emit();
    return this.state.driRotation;
  }

  /* ---- Settings & Size Guard ---- */
  updateSettings(patch) {
    this.state.settings = { ...(this.state.settings || {}), ...patch };
    this.emit();
  }

  getDocSizeBytes() {
    const json = JSON.stringify(this.state);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length;
  }

  archiveOldDoneTasks(days = 90) {
    const cutoff = addDaysISO(todayISO(), -days);
    const toArchive = [];
    const kept = [];
    for (const t of this.state.tasks || []) {
      const doneDate = String(t.completedAt || t.dueDate || '').slice(0, 10);
      if (isDone(t) && doneDate && doneDate < cutoff) {
        toArchive.push(t);
      } else {
        kept.push(t);
      }
    }
    if (toArchive.length > 0) {
      this.captureUndo(`Archived ${toArchive.length} old Done tasks`);
      this.state.tasks = kept;
      this.emit();
    }
    return toArchive;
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

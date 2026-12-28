import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeState, store } from '../js/store.js';
import { todayISO, addDaysISO } from '../js/turtil-rules.js';

function snapshotState() {
  return JSON.parse(JSON.stringify(store.getState()));
}

function restoreState(snapshot) {
  store.state = snapshot;
}

test('normalizeState preserves attendance records across normalization (P0-1 regression)', () => {
  const attendance = [
    { id: 'ATT-2026-12-25', date: '2026-12-25', checkIn: '09:58', checkOut: '19:32', mode: 'Office', notes: 'On time' },
    { id: 'ATT-2026-12-26', date: '2026-12-26', checkIn: '10:12', checkOut: '', mode: 'WFH', notes: 'Release check' },
  ];
  const normalized = normalizeState({
    members: [{ id: 'vyas', name: 'Vyas Y' }],
    tasks: [],
    attendance,
  });
  assert.deepEqual(normalized.attendance, attendance);
});

test('normalizeState preserves unknown future top-level keys', () => {
  const normalized = normalizeState({
    members: [{ id: 'vyas', name: 'Vyas Y' }],
    tasks: [],
    futureFeatureFlag: { enabled: true, tier: 'beta' },
    customNotes: 'keep me',
  });
  assert.deepEqual(normalized.futureFeatureFlag, { enabled: true, tier: 'beta' });
  assert.equal(normalized.customNotes, 'keep me');
});

test('normalizeState rolls yesterday routine into routineLog', () => {
  const today = todayISO();
  const yesterday = addDaysISO(today, -1);
  const normalized = normalizeState({
    members: [{ id: 'vyas', name: 'Vyas Y' }],
    tasks: [],
    routine: {
      dateKey: yesterday,
      checked: { 'cp-0930': true, 'cp-1800': true },
    },
    routineLog: [],
  });
  assert.equal(normalized.routine.dateKey, today);
  assert.deepEqual(normalized.routine.checked, {});
  const rolled = normalized.routineLog.find((r) => r.date === yesterday);
  assert.ok(rolled, 'expected yesterday routine entry to be rolled into routineLog');
  assert.deepEqual(rolled.checked, { 'cp-0930': true, 'cp-1800': true });
});

test('normalizeState defaults task/req coordination fields and top-level collections', () => {
  const normalized = normalizeState({
    members: [{ id: 'vyas', name: 'Vyas Y' }],
    tasks: [{ id: 'TRT-1', title: 'Minimal task', status: 'Not Done', priority: 'P1' }],
    requirements: [{ id: 'REQ-1', title: 'Minimal req', status: 'Not Done' }],
    schools: [],
    salesItems: [],
  });

  const task = normalized.tasks[0];
  assert.equal(task.reportedToSathwik, false);
  assert.equal(task.waitingOnId, '');
  assert.deepEqual(task.links, []);

  const req = normalized.requirements[0];
  assert.equal(req.waitingOnId, '');
  assert.deepEqual(req.links, []);

  assert.deepEqual(normalized.usageLog, []);
  assert.ok(Array.isArray(normalized.recurringTasks));
  assert.ok(Array.isArray(normalized.releases));
  assert.deepEqual(normalized.reportArchive, []);
  assert.deepEqual(normalized.driRotation, {
    order: ['Aditya', 'Surekha', 'Varun', 'Anil', 'Irfan', 'Lokesh'],
    anchorMonday: '2026-12-28',
    overrideName: '',
    overrideWeek: '',
  });
  assert.deepEqual(normalized.settings, {
    officeHoursSla: false,
    browserNotifications: false,
  });
});

test('updateSchool updates lastUpdated and upserts usageLog on content edits, but preserves lastUpdated on status-only edits', () => {
  const saved = snapshotState();
  try {
    const today = todayISO();
    const oldDate = addDaysISO(today, -3);
    store.state.schools = [
      {
        id: 'SCH-99',
        client: 'Test Group',
        schoolName: 'Test School',
        city: 'Hyd',
        salesperson: '',
        contact: '',
        onboarded: 'YES',
        usingNow: 'No',
        reasonNotUsing: '',
        needs: '',
        ktGiven: 'No',
        nextFollowUpDate: '',
        followUpBy: '',
        status: 'Not Done',
        activeApps: ['Expertz Web'],
        activeUsps: ['Admissions'],
        health: 'Active',
        lastUpdated: oldDate,
        notes: 'Initial note',
      },
    ];
    store.state.usageLog = [];

    // Status-only update must NOT overwrite lastUpdated or create a usageLog snapshot.
    store.updateSchool('SCH-99', { status: 'In Progress' });
    assert.equal(store.state.schools[0].status, 'In Progress');
    assert.equal(store.state.schools[0].lastUpdated, oldDate);
    assert.equal(store.state.usageLog.length, 0);

    // Content update MUST update lastUpdated to today AND upsert today's usageLog entry.
    store.updateSchool('SCH-99', { notes: 'Updated' });
    assert.equal(store.state.schools[0].notes, 'Updated');
    assert.equal(store.state.schools[0].lastUpdated, today);
    const logEntry = store.state.usageLog.find((e) => e.date === today && e.schoolId === 'SCH-99');
    assert.ok(logEntry, 'expected usageLog entry for today');
    assert.equal(logEntry.note, 'Updated');
  } finally {
    restoreState(saved);
  }
});

test('addSchool preserves provided In Progress status', () => {
  const saved = snapshotState();
  try {
    const school = store.addSchool({ schoolName: 'Test', status: 'In Progress' });
    assert.equal(school.status, 'In Progress');
    assert.equal(store.state.schools[0].status, 'In Progress');
  } finally {
    restoreState(saved);
  }
});

test('runRecurringGenerator called twice on the same date creates tasks only once', () => {
  const saved = snapshotState();
  try {
    store.state.tasks = [];
    store.state.recurringTasks = [
      {
        id: 'REC-TEST',
        title: 'Morning QA sweep',
        category: 'QA & Bugs',
        product: 'Expertz Web',
        usp: 'Institution Desk',
        client: 'All Clients',
        ownerId: 'vyas',
        priority: 'P1',
        frequency: 'daily',
        dueTime: '10:00',
        enabled: true,
        lastGeneratedDate: '',
      },
    ];

    const first = store.runRecurringGenerator('2026-12-26', false);
    const second = store.runRecurringGenerator('2026-12-26', false);

    assert.equal(first, 1);
    assert.equal(second, 0);
    assert.equal(store.state.tasks.length, 1);
    assert.equal(store.state.tasks[0].recurringId, 'REC-TEST');
    assert.equal(store.state.tasks[0].dueDate, '2026-12-26');
  } finally {
    restoreState(saved);
  }
});

test('archiveOldDoneTasks(90) archives Done tasks older than 90 days while keeping recent Done and all open tasks', () => {
  const saved = snapshotState();
  try {
    const today = todayISO();
    const oldDate = addDaysISO(today, -120);
    const recentDate = addDaysISO(today, -15);
    store.state.tasks = [
      { id: 'TRT-OLD', title: 'Old done', status: 'Done', completedAt: `${oldDate}T10:00:00Z`, dueDate: oldDate },
      { id: 'TRT-RECENT', title: 'Recent done', status: 'Done', completedAt: `${recentDate}T10:00:00Z`, dueDate: recentDate },
      { id: 'TRT-OPEN-OLD', title: 'Old open', status: 'Not Done', completedAt: null, dueDate: oldDate },
      { id: 'TRT-OPEN-IP', title: 'In progress', status: 'In Progress', completedAt: null, dueDate: recentDate },
    ];

    const archived = store.archiveOldDoneTasks(90);
    assert.deepEqual(archived.map((t) => t.id), ['TRT-OLD']);
    assert.deepEqual(
      store.state.tasks.map((t) => t.id),
      ['TRT-RECENT', 'TRT-OPEN-OLD', 'TRT-OPEN-IP']
    );
  } finally {
    restoreState(saved);
  }
});

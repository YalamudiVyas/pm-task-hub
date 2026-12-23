import test from 'node:test';
import assert from 'node:assert/strict';

import {
  P0_SLA_MS,
  USPS,
  USP_OPTIONS,
  DAILY_CHECKPOINTS,
  getP0TimerState,
  getTaskFollowUpState,
  getTaskFlags,
  getRequirementFlags,
  getSalesBlockerFlags,
  getSchoolUsageFlags,
  getCalendarDayItems,
  addDaysISO,
  getAttendanceStats,
  formatTime12h,
  buildP0EscalationText,
  buildSathwikDailyReport,
  buildTeamsTagMessage,
  buildSchoolFollowupMessage,
  toCSV,
} from '../js/turtil-rules.js';

test('In Progress items stay active in P0 timers, follow-ups, and Sathwik reports', () => {
  const base = Date.parse('2026-12-23T09:00:00Z');
  const task = {
    id: 'TRT-99',
    title: 'Driverz sync fix',
    product: 'Driverz',
    usp: 'Institution Desk',
    category: 'Driverz / Transport',
    priority: 'P0',
    status: 'In Progress',
    reportedAt: new Date(base).toISOString(),
    dueDate: '2026-12-22',
  };
  const timer = getP0TimerState(task, base + 3 * 3600000);
  assert.equal(timer.shouldEscalate, true);

  const fu = getTaskFollowUpState(task, new Date('2026-12-23T12:00:00'));
  assert.equal(fu.code, 'MISSED');

  const report = buildSathwikDailyReport(
    { members: [{ id: 'd', name: 'Dev' }], tasks: [task], salesItems: [], schools: [], requirements: [] },
    new Date('2026-12-23T12:00:00Z')
  );
  assert.match(report, /1 In Progress/);
  assert.match(report, /0 Not Done/);
});

test('getAttendanceStats calculates hours, late check-in, early out, overtime, and leave', () => {
  const onTime = getAttendanceStats({ date: '2026-12-23', checkIn: '09:55', checkOut: '19:35', mode: 'Office' });
  assert.equal(onTime.status, 'Complete');
  assert.equal(onTime.workedMinutes, 580);
  assert.equal(onTime.workedLabel, '9h 40m');
  assert.equal(onTime.lateByMinutes, 0);
  assert.ok(onTime.flags.some((f) => f.code === 'ON_TIME'));

  const lateEarly = getAttendanceStats({ date: '2026-12-23', checkIn: '10:25', checkOut: '18:30', mode: 'WFH' });
  assert.equal(lateEarly.lateByMinutes, 25);
  assert.equal(lateEarly.earlyByMinutes, 60);
  assert.ok(lateEarly.flags.some((f) => f.code === 'LATE'));
  assert.ok(lateEarly.flags.some((f) => f.code === 'EARLY_OUT'));

  const checkedIn = getAttendanceStats({ date: '2026-12-23', checkIn: '10:00', checkOut: '', mode: 'Office' });
  assert.equal(checkedIn.status, 'Checked In');
  assert.equal(checkedIn.workedLabel, 'In progress');

  const leave = getAttendanceStats({ date: '2026-12-23', mode: 'Leave' });
  assert.equal(leave.status, 'Leave');
  assert.equal(formatTime12h('19:30'), '7:30 PM');
  assert.equal(formatTime12h('09:05'), '9:05 AM');
});

test('getTaskFollowUpState carries missed tasks forward and preserves original date', () => {
  const ref = new Date('2026-12-22T12:00:00');
  const missed = getTaskFollowUpState({ status: 'Not Done', dueDate: '2026-12-20', followUpDate: '' }, ref);
  assert.equal(missed.code, 'MISSED');
  assert.equal(missed.daysLate, 2);
  assert.equal(missed.targetDate, '2026-12-20');
  assert.match(missed.label, /Missed · Follow Up/);

  const dueToday = getTaskFollowUpState({ status: 'Not Done', dueDate: '2026-12-20', followUpDate: '2026-12-22' }, ref);
  assert.equal(dueToday.code, 'DUE_TODAY');
  assert.match(dueToday.label, /Due Today · Follow Up/);

  const upcoming = getTaskFollowUpState({ status: 'Not Done', dueDate: '2026-12-25' }, ref);
  assert.equal(upcoming.code, 'UPCOMING');

  const done = getTaskFollowUpState({ status: 'Done', dueDate: '2026-12-20' }, ref);
  assert.equal(done, null);

  const flags = getTaskFlags({ status: 'Not Done', priority: 'P1', dueDate: '2026-12-21' }, ref);
  assert.ok(flags.some((f) => f.code === 'MISSED_FOLLOWUP' && f.label.includes('Missed · Follow Up')));
});

test('getCalendarDayItems groups tasks, carried-forward missed tasks, sales, and schools', () => {
  const state = {
    tasks: [
      { id: 'T1', status: 'Not Done', dueDate: '2026-12-21', followUpDate: '' },
      { id: 'T2', status: 'Not Done', dueDate: '2026-12-22', followUpDate: '' },
      { id: 'T3', status: 'Done', dueDate: '2026-12-20', followUpDate: '' },
      { id: 'T4', status: 'Not Done', dueDate: '2026-12-25', followUpDate: '2026-12-22' },
    ],
    salesItems: [{ id: 'S1', onboardingDate: '2026-12-22' }],
    schools: [{ id: 'SC1', nextFollowUpDate: '2026-12-22' }],
  };

  const todayItems = getCalendarDayItems(state, '2026-12-22', '2026-12-22');
  assert.deepEqual(todayItems.tasks.map((t) => t.id), ['T2', 'T4']);
  assert.deepEqual(todayItems.carriedForwardTasks.map((t) => t.id), ['T1']);
  assert.equal(todayItems.sales.length, 1);
  assert.equal(todayItems.schools.length, 1);

  const otherDay = getCalendarDayItems(state, '2026-12-21', '2026-12-22');
  assert.deepEqual(otherDay.tasks.map((t) => t.id), ['T1']);
  assert.equal(otherDay.carriedForwardTasks.length, 0);

  assert.equal(addDaysISO('2026-12-22', 1), '2026-12-23');
});

test('USP_OPTIONS separates Content and Branding Page and includes Others', () => {
  assert.equal(USPS.length, 6);
  assert.equal(USPS.includes('Content'), true);
  assert.equal(USPS.includes('Branding Page'), true);
  assert.equal(USPS.includes('Content / Branding Page'), false);
  assert.equal(USP_OPTIONS.length, 7);
  assert.equal(USP_OPTIONS.includes('Others'), true);
});

test('SharePoint school flags catch remarks conflict, KT difficulty, missing follow-up, and overdue dates', () => {
  const conflictFlags = getSchoolUsageFlags(
    {
      schoolName: 'ECIL Campus',
      onboarded: 'YES',
      usingNow: 'No',
      ktGiven: 'Yes',
      nextFollowUpDate: '2026-12-21',
      followUpBy: 'Shreya',
      lastUpdated: '2026-12-19',
      notes: 'Teachers and management are using the software from today.',
      status: 'Not Done',
    },
    '2026-12-22'
  );
  assert.ok(conflictFlags.some((f) => f.code === 'CHECK_CONFLICT'));
  assert.ok(conflictFlags.some((f) => f.code === 'OVERDUE_FOLLOWUP'));

  const ktFlags = getSchoolUsageFlags(
    {
      schoolName: 'Suchitra',
      onboarded: 'YES',
      usingNow: 'No',
      ktGiven: 'Yes',
      reasonNotUsing: 'Staff find it difficult',
      needs: 'Fee upload',
      status: 'Not Done',
    },
    '2026-12-22'
  );
  assert.ok(ktFlags.some((f) => f.code === 'KT_REFRESHER'));
  assert.ok(ktFlags.some((f) => f.code === 'SCHOOL_NEEDS'));
  assert.ok(ktFlags.some((f) => f.code === 'MISSING_FOLLOWUP'));

  const msg = buildSchoolFollowupMessage(
    [{ schoolName: 'Guntur School', city: 'Guntur', salesperson: 'Shreya/Koushik', onboarded: 'NO', usingNow: '', status: 'Not Done' }],
    '2026-12-22'
  );
  assert.match(msg, /@Shreya @Koushik @Venu/);
  assert.match(msg, /Guntur School/);
});

test('DAILY_CHECKPOINTS contains all 5 fixed times including 4:00 PM', () => {
  assert.deepEqual(
    DAILY_CHECKPOINTS.map((c) => c.time),
    ['09:30', '11:30', '13:30', '16:00', '18:00']
  );
});

test('getP0TimerState handles ok, warn (<30m), breached (>2h), and resolved states', () => {
  const base = Date.parse('2026-12-22T10:00:00Z');
  const task = { id: 'TRT-1', priority: 'P0', status: 'Not Done', reportedAt: new Date(base).toISOString() };

  const ok = getP0TimerState(task, base + 45 * 60000);
  assert.equal(ok.level, 'ok');
  assert.equal(ok.shouldEscalate, false);

  const warn = getP0TimerState(task, base + 100 * 60000);
  assert.equal(warn.level, 'warn');
  assert.equal(warn.shouldEscalate, false);

  const breached = getP0TimerState(task, base + P0_SLA_MS + 10 * 60000);
  assert.equal(breached.level, 'breached');
  assert.equal(breached.shouldEscalate, true);
  assert.match(breached.label, /BREACHED/);

  const doneTask = { ...task, status: 'Done', completedAt: new Date(base + 30 * 60000).toISOString() };
  assert.equal(getP0TimerState(doneTask, base + P0_SLA_MS * 2).level, 'resolved');
});

test('automatic flags catch breached P0s, missing 1-page reqs, sales blockers, and stale schools', () => {
  const now = new Date('2026-12-22T13:00:00Z');
  const p0Flags = getTaskFlags(
    { id: 'T1', priority: 'P0', status: 'Not Done', category: 'Onboarding Agent P0', reportedAt: '2026-12-22T10:00:00Z', salesBlocker: true },
    now
  );
  assert.ok(p0Flags.some((f) => f.code === 'ESCALATE_SATHWIK'));
  assert.ok(p0Flags.some((f) => f.code === 'SALES_BLOCKER'));

  const reqFlags = getRequirementFlags({ status: 'Not Done', onePageDocReady: false, designStarted: true });
  assert.ok(reqFlags.some((f) => f.code === 'REQ_MISSING'));
  assert.ok(reqFlags.some((f) => f.code === 'RULE_VIOLATION'));

  const tagFlags = getRequirementFlags({ status: 'Not Done', onePageDocReady: true, venuApproved: true, taggedKumarAnanya: false });
  assert.ok(tagFlags.some((f) => f.code === 'TAG_INTERNAL'));

  const salesFlags = getSalesBlockerFlags(
    { status: 'Not Done', onboardingDate: '2026-12-25', featureSupported: 'No' },
    now
  );
  assert.ok(salesFlags.some((f) => f.code === 'SALES_P0_BLOCKER'));

  const schoolFlags = getSchoolUsageFlags(
    { lastUpdated: '2026-12-21', activeUsps: ['Admissions'], health: 'Blocked' },
    '2026-12-22'
  );
  assert.ok(schoolFlags.some((f) => f.code === 'MISSING_TODAY'));
  assert.ok(schoolFlags.some((f) => f.code === 'LOW_USP'));
  assert.ok(schoolFlags.some((f) => f.code === 'SCHOOL_BLOCKED'));
});

test('Report to Sathwik and Teams @Kumar @Ananya tag format correctly', () => {
  const state = {
    members: [{ id: 'dev', name: 'Arun' }],
    tasks: [{ id: 'TRT-1', title: 'CSV crash', product: 'Onboarding Agent', usp: 'Onboarding Agent', category: 'Onboarding Agent P0', client: 'DPS', ownerId: 'dev', priority: 'P0', status: 'Not Done', reportedAt: '2026-12-22T09:00:00Z' }],
    salesItems: [{ id: 'SLS-1', client: 'DPS', feature: 'Bulk CSV', product: 'Onboarding Agent', usp: 'Onboarding Agent', featureSupported: 'No', onboardingDate: '2026-12-24', ownerId: 'dev', status: 'Not Done' }],
    schools: [{ id: 'SCH-1', client: 'DPS', schoolName: 'Main', activeApps: ['Expertz Web'], activeUsps: ['Admissions'], health: 'Active', lastUpdated: '2026-12-22', notes: 'OK' }],
    requirements: [{ id: 'REQ-1', title: 'Retry CSV', product: 'Onboarding Agent', usp: 'Onboarding Agent', client: 'DPS', onePageDocReady: true, venuApproved: true, taggedKumarAnanya: false, status: 'Not Done' }],
  };

  const report = buildSathwikDailyReport(state, new Date('2026-12-22T12:00:00Z'));
  assert.match(report, /Turtil Daily Ops & Usage Report/);
  assert.match(report, /ESCALATE/);
  assert.match(report, /Client: DPS \(1 school\)/);
  assert.match(report, /Ready to tag Kumar & Ananya/);

  const single = buildP0EscalationText(state.tasks[0], state.members, Date.parse('2026-12-22T12:00:00Z'));
  assert.match(single, /P0 Update for Sathwik/);
  assert.match(single, /Exceeded 2-hour SLA/);

  const tag = buildTeamsTagMessage(state.requirements[0]);
  assert.match(tag, /@Kumar @Ananya/);
  assert.match(tag, /Venu has approved/);
});

test('toCSV escapes commas and quotes properly', () => {
  const csv = toCSV(['A', 'B'], [['hello, "world"', 'plain']]);
  assert.equal(csv, 'A,B\n"hello, ""world""",plain');
});

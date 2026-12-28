import test from 'node:test';
import assert from 'node:assert/strict';

import {
  P0_SLA_MS,
  USPS,
  USP_OPTIONS,
  DAILY_CHECKPOINTS,
  todayISO,
  daysUntilDate,
  addDaysISO,
  isSalesBlocker,
  getP0TimerState,
  getChaseState,
  getTaskFollowUpState,
  getTaskFlags,
  getRequirementFlags,
  getSalesBlockerFlags,
  getSchoolUsageFlags,
  computeClientRollups,
  generateDueRecurring,
  getWeeklyCheckpointStreak,
  buildWaitingOnGroups,
  getCalendarDayItems,
  getAttendanceStats,
  formatTime12h,
  buildP0EscalationText,
  buildSathwikDailyReport,
  buildMorningBriefing,
  buildTeamsTagMessage,
  buildSchoolFollowupMessage,
  buildISTRemindersICS,
  DEFAULT_DRI_ROTATION,
  getWeekMondayISO,
  getCurrentDRI,
  buildDRIReportText,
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

  const fu = getTaskFollowUpState(task, new Date('2026-12-23T12:00:00Z'));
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

test('todayISO, daysUntilDate, and addDaysISO use exact IST dates near UTC midnight', () => {
  // 2026-12-26T20:00:00Z is 2026-12-27 01:30 AM IST (and 2026-12-26 15:00 EST).
  const nearMidnight = new Date('2026-12-26T20:00:00Z');
  assert.equal(todayISO(nearMidnight), '2026-12-27');
  assert.equal(daysUntilDate('2026-12-27', nearMidnight), 0);
  assert.equal(daysUntilDate('2026-12-26', nearMidnight), -1);
  assert.equal(daysUntilDate('2026-12-28', nearMidnight), 1);

  assert.equal(addDaysISO('2026-12-26', 1), '2026-12-27');
  assert.equal(addDaysISO('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysISO('2026-12-27', -2), '2026-12-25');
});

test('getTaskFollowUpState carries missed tasks forward and preserves original date', () => {
  const ref = new Date('2026-12-22T12:00:00Z');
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

test('SharePoint school flags catch remarks conflict, lowercase onboarded no, KT difficulty, missing follow-up, and overdue dates', () => {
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

  const lowercaseAndReasonConflict = getSchoolUsageFlags(
    {
      schoolName: 'Banjara Hills',
      onboarded: 'no',
      usingNow: 'No',
      reasonNotUsing: 'will use from 21-12-2026',
      notes: '',
      status: 'Not Done',
    },
    '2026-12-22'
  );
  assert.ok(lowercaseAndReasonConflict.some((f) => f.code === 'NOT_ONBOARDED'));
  assert.ok(lowercaseAndReasonConflict.some((f) => f.code === 'CHECK_CONFLICT'));

  const notesWillUseConflict = getSchoolUsageFlags(
    {
      schoolName: 'Madhapur',
      onboarded: 'YES',
      usingNow: 'No',
      reasonNotUsing: '',
      notes: 'Principal confirmed they will use from 21-12-2026.',
      status: 'Not Done',
    },
    '2026-12-22'
  );
  assert.ok(notesWillUseConflict.some((f) => f.code === 'CHECK_CONFLICT'));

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

test('getP0TimerState handles ok, warn (<30m), breached (>2h), resolved, and missing completedAt', () => {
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

  const doneMissingCompletedAt = { ...task, status: 'Done', completedAt: null };
  const closedState = getP0TimerState(doneMissingCompletedAt, base + P0_SLA_MS * 2);
  assert.equal(closedState.level, 'resolved');
  assert.equal(closedState.label, 'Closed');
  assert.equal(closedState.shortTimer, 'Closed');
});

test('getP0TimerState with officeHoursOnly pauses outside Mon-Sat 10:00-19:30 IST and skips Sunday', () => {
  // Saturday 2026-12-26 18:30 IST = 2026-12-26T13:00:00Z (1h until 19:30 IST close)
  const task = {
    id: 'TRT-OH',
    priority: 'P0',
    status: 'Not Done',
    reportedAt: '2026-12-26T13:00:00Z',
  };

  // Sunday 2026-12-27 12:00 IST = 2026-12-27T06:30:00Z
  const sundayMidday = getP0TimerState(task, Date.parse('2026-12-27T06:30:00Z'), { officeHoursOnly: true });
  assert.equal(sundayMidday.paused, true);
  assert.equal(sundayMidday.elapsedMs, 60 * 60000);
  assert.equal(sundayMidday.level, 'ok');
  assert.equal(sundayMidday.shouldEscalate, false);
  assert.match(sundayMidday.label, /Clock Paused/);

  // Monday 2026-12-28 09:00 IST = 2026-12-28T03:30:00Z (still before 10:00 IST)
  const mondayBeforeOpen = getP0TimerState(task, Date.parse('2026-12-28T03:30:00Z'), { officeHoursOnly: true });
  assert.equal(mondayBeforeOpen.paused, true);
  assert.equal(mondayBeforeOpen.elapsedMs, 60 * 60000);

  // Monday 2026-12-28 10:30 IST = 2026-12-28T05:00:00Z (1h Sat + 30m Mon = 90m -> warn)
  const mondayMorning = getP0TimerState(task, Date.parse('2026-12-28T05:00:00Z'), { officeHoursOnly: true });
  assert.equal(mondayMorning.paused, false);
  assert.equal(mondayMorning.elapsedMs, 90 * 60000);
  assert.equal(mondayMorning.level, 'warn');

  // Monday 2026-12-28 11:30 IST = 2026-12-28T06:00:00Z (1h Sat + 1h30m Mon = 2h30m -> breached)
  const mondayBreached = getP0TimerState(task, Date.parse('2026-12-28T06:00:00Z'), { officeHoursOnly: true });
  assert.equal(mondayBreached.paused, false);
  assert.equal(mondayBreached.elapsedMs, 150 * 60000);
  assert.equal(mondayBreached.level, 'breached');
  assert.equal(mondayBreached.shouldEscalate, true);

  // Monday 2026-12-28 20:00 IST = 2026-12-28T14:30:00Z (paused after breach)
  const mondayAfterClose = getP0TimerState(task, Date.parse('2026-12-28T14:30:00Z'), { officeHoursOnly: true });
  assert.equal(mondayAfterClose.paused, true);
  assert.equal(mondayAfterClose.level, 'breached');
  assert.match(mondayAfterClose.label, /\(Paused\)/);
});

test('isSalesBlocker matches consistently across status, featureSupported, and onboardingDate', () => {
  assert.equal(isSalesBlocker({ status: 'Not Done', featureSupported: 'No', onboardingDate: '2026-12-28' }), true);
  assert.equal(isSalesBlocker({ status: 'In Progress', featureSupported: 'Partial', onboardingDate: '2026-12-28' }), true);
  assert.equal(isSalesBlocker({ status: 'Not Done', featureSupported: 'Yes', onboardingDate: '2026-12-28' }), false);
  assert.equal(isSalesBlocker({ status: 'Not Done', featureSupported: 'No', onboardingDate: '' }), false);
  assert.equal(isSalesBlocker({ status: 'Done', featureSupported: 'No', onboardingDate: '2026-12-28' }), false);
  assert.equal(isSalesBlocker(null), false);
});

test('getChaseState flags overdue chases and buildWaitingOnGroups groups and sorts by oldest wait', () => {
  const members = [
    { id: 'venu', name: 'Venu G' },
    { id: 'kumar', name: 'Kumar R' },
  ];
  const now = new Date('2026-12-26T12:00:00Z');

  const overdueTask = { id: 'TRT-1', status: 'Not Done', waitingOnId: 'venu', askedAt: '2026-12-23', chaseAfterDays: 2 };
  const chase = getChaseState(overdueTask, members, now);
  assert.equal(chase.daysWaiting, 3);
  assert.equal(chase.overdue, true);
  assert.equal(chase.waitingOnName, 'Venu G');

  const freshTask = { id: 'TRT-2', status: 'Not Done', waitingOnId: 'kumar', askedAt: '2026-12-25', chaseAfterDays: 2 };
  const freshChase = getChaseState(freshTask, members, now);
  assert.equal(freshChase.daysWaiting, 1);
  assert.equal(freshChase.overdue, false);

  const doneTask = { id: 'TRT-3', status: 'Done', waitingOnId: 'venu', askedAt: '2026-12-10', chaseAfterDays: 2 };
  assert.equal(getChaseState(doneTask, members, now), null);

  const groups = buildWaitingOnGroups(
    {
      members,
      tasks: [overdueTask, freshTask, doneTask],
      requirements: [
        { id: 'REQ-1', status: 'Not Done', waitingOnId: 'kumar', askedAt: '2026-12-21', chaseAfterDays: 2 },
        { id: 'REQ-2', status: 'Not Done', waitingOnId: 'venu', askedAt: '2026-12-25', chaseAfterDays: 2 },
      ],
    },
    now
  );
  assert.equal(groups.length, 2);
  // Kumar has oldest entry (5d) vs Venu (3d)
  assert.equal(groups[0].waitingOnId, 'kumar');
  assert.equal(groups[0].oldestDays, 5);
  assert.deepEqual(groups[0].entries.map((e) => e.item.id), ['REQ-1', 'TRT-2']);
  assert.equal(groups[1].waitingOnId, 'venu');
  assert.equal(groups[1].oldestDays, 3);
  assert.deepEqual(groups[1].entries.map((e) => e.item.id), ['TRT-1', 'REQ-2']);
});

test('generateDueRecurring is idempotent on Mon-Sat, skips Sunday, and prior recurring tasks return MISSED_RECURRING', () => {
  const state = {
    recurringTasks: [
      { id: 'REC-1', title: 'Daily Smoke Check', frequency: 'weekdays', priority: 'P1', lastGeneratedDate: '' },
      { id: 'REC-2', title: 'Disabled Check', frequency: 'daily', enabled: false, lastGeneratedDate: '' },
    ],
    tasks: [],
  };

  // Saturday 2026-12-26 is due
  const satRun1 = generateDueRecurring(state, '2026-12-26');
  assert.equal(satRun1.tasksToAdd.length, 1);
  assert.equal(satRun1.tasksToAdd[0].recurringId, 'REC-1');
  assert.equal(satRun1.tasksToAdd[0].dueDate, '2026-12-26');
  assert.equal(satRun1.nextRecurringTasks[0].lastGeneratedDate, '2026-12-26');

  // Re-running with updated template state does not duplicate
  const stateAfterSat = {
    recurringTasks: satRun1.nextRecurringTasks,
    tasks: [...satRun1.tasksToAdd],
  };
  const satRun2 = generateDueRecurring(stateAfterSat, '2026-12-26');
  assert.equal(satRun2.tasksToAdd.length, 0);

  // Re-running with stale lastGeneratedDate still does not duplicate when task exists for today
  const stateWithExistingTask = {
    recurringTasks: state.recurringTasks,
    tasks: [...satRun1.tasksToAdd],
  };
  const satRun3 = generateDueRecurring(stateWithExistingTask, '2026-12-26');
  assert.equal(satRun3.tasksToAdd.length, 0);

  // Sunday 2026-12-27 skips 'weekdays' (Mon-Sat)
  const sunRun = generateDueRecurring(stateAfterSat, '2026-12-27');
  assert.equal(sunRun.tasksToAdd.length, 0);

  // Monday 2026-12-28 generates again
  const monRun = generateDueRecurring(stateAfterSat, '2026-12-28');
  assert.equal(monRun.tasksToAdd.length, 1);
  assert.equal(monRun.tasksToAdd[0].dueDate, '2026-12-28');

  // Prior-day recurring task returns MISSED_RECURRING (not MISSED)
  const fu = getTaskFollowUpState(
    { status: 'Not Done', dueDate: '2026-12-26', recurringId: 'REC-1' },
    new Date('2026-12-28T12:00:00Z')
  );
  assert.equal(fu.code, 'MISSED_RECURRING');
  assert.equal(fu.daysLate, 2);

  const regularFu = getTaskFollowUpState(
    { status: 'Not Done', dueDate: '2026-12-26' },
    new Date('2026-12-28T12:00:00Z')
  );
  assert.equal(regularFu.code, 'MISSED');
});

test('computeClientRollups computes counts, dark USPs across group, and oldest overdue follow-up', () => {
  const schools = [
    {
      client: 'DPS',
      schoolName: 'DPS North',
      usingNow: 'Yes',
      health: 'Active',
      lastUpdated: '2026-12-26',
      activeUsps: ['Admissions', 'Institution Desk'],
      nextFollowUpDate: '2026-12-24',
      status: 'Not Done',
    },
    {
      client: 'DPS',
      schoolName: 'DPS South',
      usingNow: 'No',
      health: 'Blocked',
      lastUpdated: '2026-12-25',
      activeUsps: ['Content'],
      nextFollowUpDate: '2026-12-21',
      status: 'Not Done',
    },
    {
      client: 'Oakridge',
      schoolName: 'Oakridge Main',
      usingNow: 'Yes',
      health: 'Active',
      lastUpdated: '2026-12-26',
      activeUsps: [...USPS],
      nextFollowUpDate: '2026-12-25',
      status: 'Done',
    },
  ];
  const rollups = computeClientRollups(schools, '2026-12-26');
  assert.equal(rollups.length, 2);
  // DPS sorted first because oldestFollowUpDays = 5 vs Oakridge = null
  const dps = rollups[0];
  assert.equal(dps.client, 'DPS');
  assert.equal(dps.schoolCount, 2);
  assert.equal(dps.usingCount, 1);
  assert.equal(dps.checkedToday, 1);
  assert.equal(dps.blockedCount, 1);
  assert.deepEqual(dps.darkUsps, ['Analytics', 'Branding Page', 'Onboarding Agent']);
  assert.equal(dps.oldestFollowUpDays, 5);

  const oak = rollups[1];
  assert.equal(oak.client, 'Oakridge');
  assert.deepEqual(oak.darkUsps, []);
  assert.equal(oak.oldestFollowUpDays, null);
});

test('getWeeklyCheckpointStreak sums Mon-Sat checkpoint hits properly', () => {
  const routineLog = [
    // Monday 2026-12-21: 3 hits
    { date: '2026-12-21', checked: { 'cp-0930': true, 'cp-1130': true, 'cp-1330': true, 'cp-1600': false } },
    // Wednesday 2026-12-23: 5 hits
    { date: '2026-12-23', checked: { 'cp-0930': true, 'cp-1130': true, 'cp-1330': true, 'cp-1600': true, 'cp-1800': true } },
    // Saturday 2026-12-26: 2 hits
    { date: '2026-12-26', checked: { 'cp-0930': true, 'cp-1800': true } },
    // Sunday 2026-12-20 (prior week — excluded)
    { date: '2026-12-20', checked: { 'cp-0930': true } },
  ];
  const satStreak = getWeeklyCheckpointStreak(routineLog, '2026-12-26');
  assert.equal(satStreak.hit, 10);
  assert.equal(satStreak.total, 6 * DAILY_CHECKPOINTS.length); // 30
  assert.equal(satStreak.daysLogged, 3);

  // On Sunday 2026-12-27, still counts Mon–Sat (6 days, maxDay = 5)
  const sunStreak = getWeeklyCheckpointStreak(routineLog, '2026-12-27');
  assert.equal(sunStreak.hit, 10);
  assert.equal(sunStreak.total, 6 * DAILY_CHECKPOINTS.length);
  assert.equal(sunStreak.daysLogged, 3);
});

test('automatic flags catch breached P0s, reportedToSathwik replacement, missing 1-page reqs, sales blockers, and stale schools', () => {
  const now = new Date('2026-12-22T13:00:00Z');
  const p0Flags = getTaskFlags(
    { id: 'T1', priority: 'P0', status: 'Not Done', category: 'Onboarding Agent P0', reportedAt: '2026-12-22T10:00:00Z', salesBlocker: true },
    now
  );
  assert.ok(p0Flags.some((f) => f.code === 'ESCALATE_SATHWIK' && f.label === 'ESCALATE > 2h'));
  assert.ok(p0Flags.some((f) => f.code === 'SALES_BLOCKER'));

  const reportedFlags = getTaskFlags(
    {
      id: 'T1-R',
      priority: 'P0',
      status: 'Not Done',
      category: 'Onboarding Agent P0',
      reportedAt: '2026-12-22T10:00:00Z',
      reportedToSathwik: true,
      reportedToSathwikAt: '2026-12-22T12:15:00Z',
    },
    now
  );
  assert.ok(!reportedFlags.some((f) => f.code === 'ESCALATE_SATHWIK'));
  assert.ok(reportedFlags.some((f) => f.code === 'REPORTED_SATHWIK' && f.label.includes('Reported ✓')));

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

test('Report to Sathwik splits escalated vs team-held P0s, prints missing USPs, waiting on others, and releases', () => {
  const state = {
    members: [
      { id: 'dev', name: 'Arun' },
      { id: 'venu', name: 'Venu G' },
    ],
    tasks: [
      {
        id: 'TRT-1',
        title: 'CSV crash',
        product: 'Onboarding Agent',
        usp: 'Onboarding Agent',
        category: 'Onboarding Agent P0',
        client: 'DPS',
        ownerId: 'dev',
        priority: 'P0',
        status: 'Not Done',
        reportedAt: '2026-12-22T09:00:00Z',
        reportedToSathwik: false,
      },
      {
        id: 'TRT-2',
        title: 'Auth timeout',
        product: 'Expertz Web',
        usp: 'Institution Desk',
        category: 'QA & Bugs',
        client: 'Oakridge',
        ownerId: 'dev',
        priority: 'P0',
        status: 'Not Done',
        reportedAt: '2026-12-22T08:30:00Z',
        reportedToSathwik: true,
        reportedToSathwikAt: '2026-12-22T11:00:00Z',
        waitingOnId: 'venu',
        askedAt: '2026-12-20',
      },
    ],
    salesItems: [{ id: 'SLS-1', client: 'DPS', feature: 'Bulk CSV', product: 'Onboarding Agent', usp: 'Onboarding Agent', featureSupported: 'No', onboardingDate: '2026-12-24', ownerId: 'dev', status: 'Not Done' }],
    schools: [{ id: 'SCH-1', client: 'DPS', schoolName: 'Main', activeApps: ['Expertz Web'], activeUsps: ['Admissions'], health: 'Active', lastUpdated: '2026-12-22', notes: 'OK' }],
    requirements: [{ id: 'REQ-1', title: 'Retry CSV', product: 'Onboarding Agent', usp: 'Onboarding Agent', client: 'DPS', onePageDocReady: true, venuApproved: true, taggedKumarAnanya: false, status: 'Not Done' }],
    releases: [{ id: 'REL-1', product: 'Expertz Web', version: 'v2.4.0', environment: 'Prod', state: 'Verified', issuesClosed: 'TRT-90' }],
  };

  const report = buildSathwikDailyReport(state, new Date('2026-12-22T12:00:00Z'));
  assert.match(report, /Turtil Daily Ops & Usage Report/);
  assert.match(report, /\*1\. P0s escalated to you \(1\)\*/);
  assert.match(report, /\*1b\. P0s held in the team \(FYI — 1\)\*/);

  const sec1Idx = report.indexOf('*1. P0s escalated to you (1)*');
  const sec1bIdx = report.indexOf('*1b. P0s held in the team (FYI — 1)*');
  const sec2Idx = report.indexOf('*2. Sales Onboarding Blockers*');
  const sec1Body = report.slice(sec1Idx, sec1bIdx);
  const sec1bBody = report.slice(sec1bIdx, sec2Idx);

  assert.match(sec1Body, /TRT-2: Auth timeout/);
  assert.match(sec1Body, /ESCALATED/);
  assert.doesNotMatch(sec1Body, /TRT-1: CSV crash/);
  assert.match(sec1bBody, /TRT-1: CSV crash/);
  assert.match(sec1bBody, /\[ESCALATE\]/);

  assert.match(report, /Client: DPS \(1 school\)/);
  assert.match(report, /Missing: Institution Desk, Analytics, Content, Branding Page, Onboarding Agent/);
  assert.match(report, /Ready to tag Kumar & Ananya/);
  assert.match(report, /\*6\. Waiting on Others\*/);
  assert.match(report, /Venu G \(1 item, oldest 2d\)/);
  assert.match(report, /\*7\. Releases\*/);
  assert.match(report, /Expertz Web v2\.4\.0 \[Prod — Verified\] · Closed: TRT-90/);

  const single = buildP0EscalationText(state.tasks[0], state.members, Date.parse('2026-12-22T12:00:00Z'));
  assert.match(single, /P0 Update for Sathwik/);
  assert.match(single, /Exceeded 2-hour SLA/);

  const tag = buildTeamsTagMessage(state.requirements[0]);
  assert.match(tag, /@Kumar @Ananya/);
  assert.match(tag, /Venu has approved/);
});

test('buildISTRemindersICS emits valid UTC VEVENTs with DTSTAMP, no bare TZID, and advances Sunday IST to Monday', () => {
  // Saturday 2026-12-26T10:00:00Z = Saturday 15:30 IST
  const satIcs = buildISTRemindersICS(new Date('2026-12-26T10:00:00Z'));
  assert.match(satIcs, /DTSTAMP:20261226T100000Z/);
  assert.match(satIcs, /DTSTART:20261226T040000Z/); // 09:30 IST
  assert.match(satIcs, /DTEND:20261226T041500Z/);
  assert.doesNotMatch(satIcs, /TZID=Asia\/Kolkata/);

  // Sunday 2026-12-27T04:00:00Z = Sunday 09:30 IST -> must advance to Monday 2026-12-28
  const sunIcs = buildISTRemindersICS(new Date('2026-12-27T04:00:00Z'));
  assert.match(sunIcs, /DTSTAMP:20261227T040000Z/);
  assert.match(sunIcs, /DTSTART:20261228T040000Z/);
  assert.match(sunIcs, /DTEND:20261228T041500Z/);
  assert.doesNotMatch(sunIcs, /TZID=Asia\/Kolkata/);

  // Late UTC Saturday 2026-12-26T20:00:00Z is already Sunday 2026-12-27 01:30 IST -> must advance to Monday
  const sunEarlyIstIcs = buildISTRemindersICS(new Date('2026-12-26T20:00:00Z'));
  assert.match(sunEarlyIstIcs, /DTSTART:20261228T040000Z/);
});

test('toCSV escapes commas/quotes, neutralizes formula-leading cells, and uses CRLF', () => {
  const csv = toCSV(['A', 'B'], [['hello, "world"', 'plain']]);
  assert.equal(csv, 'A,B\r\n"hello, ""world""",plain');

  const injected = toCSV(
    ['Formula', 'Plus', 'Minus', 'At'],
    [['=SUM(A1:A2)', '+1', '-2', '@foo']]
  );
  assert.equal(injected, "Formula,Plus,Minus,At\r\n'=SUM(A1:A2),'+1,'-2,'@foo");
});

test('getCurrentDRI rotates weekly from Aditya (2026-12-28), wraps around, respects week-scoped override, and populates reports', () => {
  assert.equal(getWeekMondayISO('2026-12-28'), '2026-12-28');
  assert.equal(getWeekMondayISO('2027-01-03'), '2026-12-28');
  assert.equal(getWeekMondayISO('2027-01-04'), '2027-01-04');

  const w0 = getCurrentDRI(DEFAULT_DRI_ROTATION, new Date('2026-12-28T06:00:00Z'));
  assert.equal(w0.current, 'Aditya');
  assert.equal(w0.next, 'Surekha');
  assert.equal(w0.schedule.length, 6);

  const w1 = getCurrentDRI(DEFAULT_DRI_ROTATION, new Date('2027-01-04T06:00:00Z'));
  assert.equal(w1.current, 'Surekha');
  assert.equal(w1.next, 'Varun');

  const w5 = getCurrentDRI(DEFAULT_DRI_ROTATION, new Date('2027-02-01T06:00:00Z'));
  assert.equal(w5.current, 'Lokesh');
  assert.equal(w5.next, 'Aditya');

  // Week 6 wraps back to Aditya
  const w6 = getCurrentDRI(DEFAULT_DRI_ROTATION, new Date('2027-02-08T06:00:00Z'));
  assert.equal(w6.current, 'Aditya');

  // Override applies only to its matching week
  const overridden = { ...DEFAULT_DRI_ROTATION, overrideName: 'Irfan', overrideWeek: '2026-12-28' };
  assert.equal(getCurrentDRI(overridden, new Date('2026-12-29T06:00:00Z')).current, 'Irfan');
  assert.equal(getCurrentDRI(overridden, new Date('2026-12-29T06:00:00Z')).isOverridden, true);
  assert.equal(getCurrentDRI(overridden, new Date('2027-01-04T06:00:00Z')).current, 'Surekha');

  const driText = buildDRIReportText(DEFAULT_DRI_ROTATION, new Date('2026-12-28T06:00:00Z'));
  assert.match(driText, /\*DRI Update for Sathwik\*/);
  assert.match(driText, /\*Aditya\*/);
  assert.match(driText, /Next week's DRI.*Surekha/);
  assert.match(driText, /Aditya → Surekha → Varun → Anil → Irfan → Lokesh/);

  const brief = buildMorningBriefing({ members: [], tasks: [], requirements: [], salesItems: [], driRotation: DEFAULT_DRI_ROTATION }, new Date('2026-12-28T06:00:00Z'));
  assert.match(brief, /DRI this week: Aditya \(Next: Surekha\)/);

  const report = buildSathwikDailyReport(
    { members: [], tasks: [], requirements: [], salesItems: [], schools: [], driRotation: DEFAULT_DRI_ROTATION },
    new Date('2026-12-28T06:00:00Z')
  );
  assert.match(report, /DRI This Week: \*Aditya\* \(Next: Surekha\)/);

  const p0Text = buildP0EscalationText(
    { id: 'TRT-1', title: 'Crash', product: 'Driverz', category: 'Driverz / Transport', priority: 'P0', status: 'Not Done', reportedAt: '2026-12-28T05:00:00Z' },
    [],
    Date.parse('2026-12-28T06:00:00Z'),
    { driRotation: DEFAULT_DRI_ROTATION }
  );
  assert.match(p0Text, /DRI This Week: Aditya/);
});


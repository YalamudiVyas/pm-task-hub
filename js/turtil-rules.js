/**
 * Pure coordination rules, automatic flags, 2-hour P0 SLA timers,
 * IST daily checkpoints, and Sathwik/Teams message builders for
 * Vyas Y's Turtil Release, QA & Coordination Hub.
 * Works identically in the browser and Node's built-in test runner.
 */

export const PRODUCTS = [
  'Expertz Web',
  'Expertz App',
  'Parentz',
  'Driverz',
  'Onboarding Agent',
  'Nexus',
  'Turtil Intelligence',
];

export const USPS = [
  'Admissions',
  'Institution Desk',
  'Analytics',
  'Content',
  'Branding Page',
  'Onboarding Agent',
];

export const USP_OPTIONS = [...USPS, 'Others'];

export const TASK_CATEGORIES = [
  'Onboarding Agent P0',
  'Clients & Sales',
  'Driverz / Transport',
  'Requirements & Design',
  'QA & Bugs',
];

export const OFFICE_HOURS = {
  start: '10:00',
  end: '19:30',
  label: '10:00 AM – 7:30 PM IST',
};

export const DAILY_CHECKPOINTS = [
  { id: 'cp-0930', time: '09:30', label: '9:30 AM', phase: 'Pre-Office Prep', title: 'Review overnight P0s before 10:00 AM start & check Sales onboarding blockers' },
  { id: 'cp-1130', time: '11:30', label: '11:30 AM', phase: 'Mid-Morning', title: 'Follow up on Venu approvals & tag @Kumar / @Ananya in Product Internal chat' },
  { id: 'cp-1330', time: '13:30', label: '1:30 PM', phase: 'Mid-Day', title: 'Audit active P0 timers (<2h SLA), Driverz/QA tickets & dev progress' },
  { id: 'cp-1600', time: '16:00', label: '4:00 PM', phase: 'Afternoon Sync', title: 'Verify onboarding-agent status, design readiness & client demos' },
  { id: 'cp-1800', time: '18:00', label: '6:00 PM', phase: 'Pre-Close (7:30 PM)', title: 'Update per-client school usage across all apps & send Report to Sathwik before 7:30 PM' },
];

export const P0_SLA_MS = 2 * 60 * 60 * 1000; // 2 hours
export const P0_WARN_MS = 90 * 60 * 1000; // 1h 30m (30 min left)

/**
 * Formats milliseconds into HH:MM:SS or Xh Ym compact text.
 */
export function formatDuration(ms, compact = false) {
  const abs = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  if (compact) {
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Returns today's date string in YYYY-MM-DD (local time or IST helper).
 */
export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysUntilDate(dateStr, now = new Date()) {
  if (!dateStr) return null;
  const target = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const ref = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((tDay.getTime() - ref.getTime()) / 86400000);
}

/**
 * Computes current IST time (UTC+5:30) hours and minutes.
 */
export function getISTMinutesNow(now = new Date()) {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600000);
  const hh = String(ist.getHours()).padStart(2, '0');
  const mm = String(ist.getMinutes()).padStart(2, '0');
  return {
    totalMinutes: ist.getHours() * 60 + ist.getMinutes(),
    hhmm: `${hh}:${mm}`,
    label: ist.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
    dateKey: `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, '0')}-${String(ist.getDate()).padStart(2, '0')}`,
  };
}

export function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function formatMinutesHM(totalMinutes) {
  if (totalMinutes === null || totalMinutes === undefined || totalMinutes < 0) return '—';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatTime12h(hhmm) {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '—';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Computes daily attendance metrics against office hours (default 10:00 AM – 7:30 PM IST).
 */
export function getAttendanceStats(entry, officeStart = OFFICE_HOURS.start, officeEnd = OFFICE_HOURS.end) {
  if (!entry || entry.mode === 'Leave') {
    const isLeave = entry?.mode === 'Leave';
    return {
      status: isLeave ? 'Leave' : 'Not Checked In',
      workedMinutes: null,
      workedLabel: '—',
      lateByMinutes: 0,
      earlyByMinutes: 0,
      overtimeMinutes: 0,
      flags: isLeave ? [{ kind: 'teal', code: 'LEAVE', label: 'Leave / Off' }] : [],
    };
  }

  const inMins = parseTimeToMinutes(entry.checkIn);
  const outMins = parseTimeToMinutes(entry.checkOut);
  const startMins = parseTimeToMinutes(officeStart) ?? 600;
  const endMins = parseTimeToMinutes(officeEnd) ?? 1170;

  if (inMins === null) {
    return {
      status: 'Not Checked In',
      workedMinutes: null,
      workedLabel: '—',
      lateByMinutes: 0,
      earlyByMinutes: 0,
      overtimeMinutes: 0,
      flags: [],
    };
  }

  const lateByMinutes = Math.max(0, inMins - startMins);
  const flags = [];
  if (lateByMinutes > 0) {
    flags.push({ kind: 'warn', code: 'LATE', label: `Late ${formatMinutesHM(lateByMinutes)}` });
  } else {
    flags.push({ kind: 'clear', code: 'ON_TIME', label: 'On Time' });
  }

  let workedMinutes = null;
  let earlyByMinutes = 0;
  let overtimeMinutes = 0;
  let status = 'Checked In';

  if (outMins !== null && outMins >= inMins) {
    workedMinutes = outMins - inMins;
    earlyByMinutes = Math.max(0, endMins - outMins);
    overtimeMinutes = Math.max(0, outMins - endMins);
    status = 'Complete';
    if (earlyByMinutes > 0) {
      flags.push({ kind: 'warn', code: 'EARLY_OUT', label: `Early out ${formatMinutesHM(earlyByMinutes)}` });
    } else if (overtimeMinutes >= 15) {
      flags.push({ kind: 'teal', code: 'OVERTIME', label: `+${formatMinutesHM(overtimeMinutes)} extra` });
    }
  } else if (outMins !== null && outMins < inMins) {
    flags.push({ kind: 'risk', code: 'INVALID_RANGE', label: 'Check-out before Check-in' });
  }

  return {
    status,
    workedMinutes,
    workedLabel: workedMinutes !== null ? formatMinutesHM(workedMinutes) : 'In progress',
    lateByMinutes,
    earlyByMinutes,
    overtimeMinutes,
    flags,
  };
}

/**
 * Returns which daily checkpoint is active/next based on IST time.
 */
export function getNextCheckpointId(now = new Date()) {
  const { totalMinutes } = getISTMinutesNow(now);
  for (const cp of DAILY_CHECKPOINTS) {
    const [hh, mm] = cp.time.split(':').map(Number);
    if (totalMinutes <= hh * 60 + mm + 20) return cp.id;
  }
  return DAILY_CHECKPOINTS[DAILY_CHECKPOINTS.length - 1].id;
}

/**
 * Computes the 2-hour P0 SLA timer state for a task.
 */
export function getP0TimerState(task, now = Date.now()) {
  if (!task || task.priority !== 'P0') return null;
  const startMs = new Date(task.reportedAt || task.createdAt || now).getTime();
  if (Number.isNaN(startMs)) return null;

  if (task.status === 'Done') {
    const endMs = task.completedAt ? new Date(task.completedAt).getTime() : startMs;
    const elapsedMs = Math.max(0, endMs - startMs);
    return {
      elapsedMs,
      remainingMs: 0,
      overByMs: Math.max(0, elapsedMs - P0_SLA_MS),
      level: 'resolved',
      shouldEscalate: false,
      label: `Closed in ${formatDuration(elapsedMs, true)}`,
      shortTimer: formatDuration(elapsedMs, false),
    };
  }

  const elapsedMs = Math.max(0, now - startMs);
  const remainingMs = P0_SLA_MS - elapsedMs;
  const overByMs = Math.max(0, elapsedMs - P0_SLA_MS);

  let level = 'ok';
  let label = `${formatDuration(remainingMs, true)} left`;
  if (elapsedMs >= P0_SLA_MS) {
    level = 'breached';
    label = `BREACHED +${formatDuration(overByMs, true)}`;
  } else if (elapsedMs >= P0_WARN_MS) {
    level = 'warn';
    label = `${formatDuration(remainingMs, true)} left`;
  }

  return {
    elapsedMs,
    remainingMs,
    overByMs,
    level,
    shouldEscalate: elapsedMs >= P0_SLA_MS,
    label,
    shortTimer: formatDuration(elapsedMs, false),
  };
}

/**
 * Automatic carry-forward follow-up state for a task (keeps binary Done/Not Done status intact).
 * Uses followUpDate if set, otherwise falls back to dueDate.
 * Any Not Done task with target date earlier than today automatically rolls into today's list
 * as MISSED ("Missed · Follow Up") while preserving the original date.
 */
export function getTaskFollowUpState(task, now = new Date()) {
  if (!task || task.status === 'Done') return null;
  const targetDate = task.followUpDate || task.dueDate || '';
  if (!targetDate) return null;

  const refDate = now instanceof Date ? now : new Date(now);
  const delta = daysUntilDate(targetDate, refDate);
  if (delta === null) return null;

  if (delta < 0) {
    const daysLate = Math.abs(delta);
    return {
      code: 'MISSED',
      kind: 'risk',
      daysLate,
      targetDate,
      label: `Missed · Follow Up (${daysLate}d late)`,
      shortLabel: 'Missed · Follow Up',
    };
  }
  if (delta === 0) {
    return {
      code: 'DUE_TODAY',
      kind: 'warn',
      daysLate: 0,
      targetDate,
      label: 'Due Today · Follow Up',
      shortLabel: 'Due · Follow Up',
    };
  }
  return {
    code: 'UPCOMING',
    kind: 'teal',
    daysLate: 0,
    targetDate,
    label: `Follow-up in ${delta}d`,
    shortLabel: `In ${delta}d`,
  };
}

/**
 * Automatic flags for Tasks & P0 Log rows.
 */
export function getTaskFlags(task, now = new Date()) {
  const flags = [];
  if (task.status === 'Done') return flags;

  const nowMs = now instanceof Date ? now.getTime() : Number(now);

  if (task.priority === 'P0') {
    const timer = getP0TimerState(task, nowMs);
    if (timer?.level === 'breached') {
      flags.push({ kind: 'risk', code: 'ESCALATE_SATHWIK', label: 'ESCALATE > 2h' });
    } else if (timer?.level === 'warn') {
      flags.push({ kind: 'warn', code: 'SLA_WARN', label: 'SLA < 30m' });
    }
  }

  if (task.category === 'Requirements & Design' && !task.hasOnePageReq) {
    flags.push({ kind: 'warn', code: 'REQ_MISSING', label: '1-Page Req Missing' });
  }

  if (task.salesBlocker) {
    flags.push({ kind: 'risk', code: 'SALES_BLOCKER', label: 'Sales Blocker' });
  }

  if (task.externalBlocker?.active) {
    flags.push({ kind: 'risk', code: 'BLOCKED', label: `Blocked: ${task.externalBlocker.waitingOn}` });
  }

  const followUp = getTaskFollowUpState(task, now instanceof Date ? now : new Date(nowMs));
  if (followUp?.code === 'MISSED') {
    flags.push({ kind: 'risk', code: 'MISSED_FOLLOWUP', label: followUp.label });
  } else if (followUp?.code === 'DUE_TODAY') {
    flags.push({ kind: 'warn', code: 'DUE_TODAY', label: followUp.label });
  }

  return flags;
}

/**
 * Automatic flags for Sheet 2: Requirements & Design Gate.
 */
export function getRequirementFlags(req) {
  const flags = [];
  if (req.status === 'Done') return flags;

  if (!req.onePageDocReady) {
    flags.push({ kind: 'risk', code: 'REQ_MISSING', label: 'No 1-Page Req Yet' });
  } else if (!req.venuApproved) {
    flags.push({ kind: 'warn', code: 'AWAITING_VENU', label: 'Awaiting Venu Approval' });
  } else if (!req.taggedKumarAnanya) {
    flags.push({ kind: 'teal', code: 'TAG_INTERNAL', label: 'Tag Kumar & Ananya' });
  } else if (!req.priorityStatus || req.priorityStatus === 'Pending') {
    flags.push({ kind: 'warn', code: 'FOLLOW_UP', label: 'Follow Up Priority' });
  }

  if (req.designStarted && !req.onePageDocReady) {
    flags.push({ kind: 'risk', code: 'RULE_VIOLATION', label: 'Design Before Req!' });
  }

  return flags;
}

/**
 * Automatic flags for Sheet 3: Sales Blockers & Onboarding Dates.
 */
export function getSalesBlockerFlags(item, now = new Date()) {
  const flags = [];
  if (item.status === 'Done') return flags;

  const isUnsupported = item.featureSupported === 'No' || item.featureSupported === 'Partial';
  const days = daysUntilDate(item.onboardingDate, now);

  if (item.onboardingDate && isUnsupported) {
    flags.push({ kind: 'risk', code: 'SALES_P0_BLOCKER', label: 'Sales Onboarding Blocker' });
  }

  if (days !== null && days < 0) {
    flags.push({ kind: 'risk', code: 'OVERDUE_ONBOARD', label: `${Math.abs(days)}d past target` });
  } else if (days !== null && days <= 7 && isUnsupported) {
    flags.push({ kind: 'risk', code: 'URGENT_7D', label: `Onboarding in ${days}d` });
  } else if (days !== null && days <= 7) {
    flags.push({ kind: 'warn', code: 'SOON_7D', label: `In ${days}d` });
  }

  return flags;
}

/**
 * Automatic flags for Sheet 4: School Usage & SharePoint Onboarding Tracker.
 */
export function getSchoolUsageFlags(school, todayStr = todayISO()) {
  const flags = [];
  if (school.status === 'Done') return flags;

  const refDate = new Date(`${todayStr}T00:00:00`);

  if (school.onboarded === 'NO') {
    flags.push({ kind: 'warn', code: 'NOT_ONBOARDED', label: 'Not Onboarded' });
  }

  // Catch contradiction like ECIL/Neredmet: Using="No" but remarks say they started using it.
  if (
    String(school.usingNow || '').toLowerCase() === 'no' &&
    /\busing\b.*\btoday\b|\bstarted using\b|\bare using\b/i.test(String(school.notes || ''))
  ) {
    flags.push({ kind: 'risk', code: 'CHECK_CONFLICT', label: 'Conflict: Remarks Say Using' });
  }

  if (school.needs && String(school.needs).trim()) {
    flags.push({ kind: 'risk', code: 'SCHOOL_NEEDS', label: 'Action / Upload Needed' });
  }

  if (
    String(school.ktGiven || '').toLowerCase() === 'yes' &&
    /difficult|confus|hard|struggl/i.test(String(school.reasonNotUsing || ''))
  ) {
    flags.push({ kind: 'warn', code: 'KT_REFRESHER', label: 'Needs Refresher KT' });
  }

  if (!school.nextFollowUpDate || !String(school.followUpBy || '').trim()) {
    flags.push({ kind: 'warn', code: 'MISSING_FOLLOWUP', label: 'Missing Date / Owner' });
  } else {
    const fDelta = daysUntilDate(school.nextFollowUpDate, refDate);
    if (fDelta !== null && fDelta < 0) {
      flags.push({ kind: 'risk', code: 'OVERDUE_FOLLOWUP', label: `Follow-up ${Math.abs(fDelta)}d late` });
    } else if (fDelta === 0) {
      flags.push({ kind: 'warn', code: 'FOLLOWUP_TODAY', label: 'Follow-up Today' });
    }
  }

  if (school.lastUpdated !== todayStr) {
    flags.push({ kind: 'warn', code: 'MISSING_TODAY', label: 'Not Checked Today' });
  }

  const activeUspCount = Array.isArray(school.activeUsps) ? school.activeUsps.length : 0;
  if (activeUspCount < 3) {
    flags.push({ kind: 'warn', code: 'LOW_USP', label: `${activeUspCount}/${USPS.length} USPs` });
  }

  if (school.health === 'Blocked') {
    flags.push({ kind: 'risk', code: 'SCHOOL_BLOCKED', label: 'Blocked' });
  } else if (school.health === 'Low Usage') {
    flags.push({ kind: 'warn', code: 'LOW_USAGE', label: 'Low Usage' });
  }
  return flags;
}

/**
 * Generates a ready-to-paste Teams follow-up tagging Sales/Manager for school tracker gaps.
 */
export function buildSchoolFollowupMessage(schools, todayStr = todayISO()) {
  const open = schools.filter((s) => s.status !== 'Done');
  if (open.length === 0) return 'All schools are marked Done in the usage tracker.';
  const lines = [
    `Hi @Shreya @Koushik @Venu — quick update needed on the School Usage tracker (${todayStr}):`,
  ];
  open.forEach((sc, idx) => {
    const flags = getSchoolUsageFlags(sc, todayStr).map((f) => f.label);
    const label = `${sc.schoolName}${sc.city ? ` (${sc.city})` : ''}`;
    const owner = sc.followUpBy || sc.salesperson || 'Unassigned';
    const extra = sc.needs
      ? `Needs: ${sc.needs}`
      : sc.reasonNotUsing
      ? `Reason: ${sc.reasonNotUsing}`
      : '';
    lines.push(
      `${idx + 1}. **${label}** [${owner}] — Using: ${sc.usingNow || 'Blank'} | Onboarded: ${sc.onboarded || 'Blank'}${extra ? ` | ${extra}` : ''}${flags.length ? ` | Flags: ${flags.join(', ')}` : ''}`
    );
  });
  return lines.join('\n');
}

/**
 * Generates the one-click "Report to Sathwik" escalation text for a single P0 or blocker task.
 */
export function buildP0EscalationText(task, members = [], now = Date.now()) {
  const owner = members.find((m) => m.id === task.ownerId)?.name || 'Unassigned';
  const timer = getP0TimerState(task, now);
  const lines = [
    `*P0 Update for Sathwik — ${task.id}*`,
    `Issue: ${task.title}`,
    `Product: ${task.product} (${task.usp || 'General'}) | Category: ${task.category}`,
    task.client ? `Client / School: ${task.client}` : null,
    `Owner: ${owner} | Status: ${task.status}`,
    timer ? `Timer (2h SLA): ${formatDuration(timer.elapsedMs, true)} elapsed — ${timer.label}` : null,
    task.externalBlocker?.active
      ? `Blocker: Waiting on ${task.externalBlocker.waitingOn} (${task.externalBlocker.reason})`
      : null,
    task.notes ? `Next Action / Notes: ${task.notes}` : null,
    timer?.shouldEscalate
      ? `Escalation: Exceeded 2-hour SLA. Need immediate direction/unblocking.`
      : `Action: Tracking closely within 2-hour SLA.`,
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * Generates the full Daily "Report to Sathwik" message covering:
 * - Active P0s & SLA timers (>2h escalations)
 * - Sales onboarding blockers
 * - Per-client usage across ALL schools, apps & 5 USPs
 * - Binary Done / Not Done summary
 * - Requirements awaiting Venu / Kumar & Ananya
 */
export function buildSathwikDailyReport(state, now = new Date()) {
  const nowMs = now.getTime();
  const dateStr = todayISO(now);
  const byMember = new Map(state.members.map((m) => [m.id, m]));

  const openTasks = state.tasks.filter((t) => t.status !== 'Done');
  const inProgressTasks = openTasks.filter((t) => t.status === 'In Progress');
  const notDoneTasks = openTasks.filter((t) => t.status !== 'In Progress');
  const doneTasks = state.tasks.filter((t) => t.status === 'Done');
  const openP0s = openTasks.filter((t) => t.priority === 'P0');
  const breachedP0s = openP0s.filter((t) => getP0TimerState(t, nowMs)?.shouldEscalate);
  const activeSalesBlockers = state.salesItems.filter(
    (s) => s.status !== 'Done' && (s.featureSupported === 'No' || s.featureSupported === 'Partial') && s.onboardingDate
  );
  const pendingReqs = state.requirements.filter((r) => r.status !== 'Done');

  const lines = [
    `*Turtil Daily Ops & Usage Report — ${dateStr}*`,
    `Reported by: Vyas Y (Release, QA & Sales Coordinator)`,
    `Overall Tasks: ${doneTasks.length} Done | ${inProgressTasks.length} In Progress | ${notDoneTasks.length} Not Done`,
    `Open P0s: ${openP0s.length} (${breachedP0s.length} escalated >2h) | Sales Blockers: ${activeSalesBlockers.length} | Open Reqs: ${pendingReqs.length}`,
    '',
    `*1. P0s & SLA Status (2h rule)*`,
  ];

  if (openP0s.length === 0) {
    lines.push('- No open P0 issues.');
  } else {
    for (const t of openP0s) {
      const timer = getP0TimerState(t, nowMs);
      const owner = byMember.get(t.ownerId)?.name || 'Unassigned';
      lines.push(
        `- [${timer.shouldEscalate ? 'ESCALATE' : t.status === 'In Progress' ? 'IN PROGRESS' : 'ACTIVE'}] ${t.id}: ${t.title} (${t.product}, ${t.client || 'All'}) — ${formatDuration(timer.elapsedMs, true)} elapsed | Owner: ${owner}`
      );
    }
  }

  lines.push('', `*2. Sales Onboarding Blockers*`);
  if (activeSalesBlockers.length === 0) {
    lines.push('- No unsupported feature blockers against onboarding dates.');
  } else {
    for (const s of activeSalesBlockers) {
      const owner = byMember.get(s.ownerId)?.name || 'Unassigned';
      lines.push(
        `- ${s.client}: "${s.feature}" (${s.product} / ${s.usp}) — Supported: ${s.featureSupported} | Onboarding: ${s.onboardingDate} | Owner: ${owner}`
      );
    }
  }

  lines.push('', `*3. Client & School Usage (All Apps + ${USPS.length} USPs)*`);
  const byClient = new Map();
  for (const school of state.schools) {
    const key = school.client || 'Other';
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(school);
  }
  for (const [client, schools] of byClient.entries()) {
    lines.push(`Client: ${client} (${schools.length} school${schools.length === 1 ? '' : 's'})`);
    for (const sc of schools) {
      const apps = (sc.activeApps || []).join(', ') || 'None active';
      const uspCount = (sc.activeUsps || []).length;
      const missingTag = sc.lastUpdated === dateStr ? '' : ' [Not updated today]';
      lines.push(
        `  - ${sc.schoolName} [${sc.health}]${missingTag}: Apps(${apps}) | USPs ${uspCount}/${USPS.length}${sc.notes ? ` — ${sc.notes}` : ''}`
      );
    }
  }

  lines.push('', `*4. Requirements & Design Follow-ups*`);
  if (pendingReqs.length === 0) {
    lines.push('- All requirements closed.');
  } else {
    for (const r of pendingReqs) {
      const stage = !r.onePageDocReady
        ? 'Needs 1-page req'
        : !r.venuApproved
        ? 'Awaiting Venu approval'
        : !r.taggedKumarAnanya
        ? 'Ready to tag Kumar & Ananya'
        : `Priority: ${r.priorityStatus || 'Pending'}`;
      lines.push(`- ${r.id}: ${r.title} (${r.product}) — ${stage}`);
    }
  }

  const missedOrDueTasks = openTasks
    .map((t) => ({ task: t, fu: getTaskFollowUpState(t, now) }))
    .filter((x) => x.fu && (x.fu.code === 'MISSED' || x.fu.code === 'DUE_TODAY'))
    .sort((a, b) => b.fu.daysLate - a.fu.daysLate);

  lines.push('', `*5. Missed & Due Task Follow-Ups*`);
  if (missedOrDueTasks.length === 0) {
    lines.push('- No missed or due task follow-ups.');
  } else {
    for (const { task, fu } of missedOrDueTasks) {
      const owner = byMember.get(task.ownerId)?.name || 'Unassigned';
      lines.push(
        `- [${fu.code === 'MISSED' ? `MISSED ${fu.daysLate}d` : 'DUE TODAY'}] ${task.id}: ${task.title} (${owner}, ${task.status}) — orig ${fu.targetDate}`
      );
    }
  }

  return lines.join('\n');
}

/**
 * Generates the exact Teams Product Internal chat message tagging Kumar & Ananya
 * once Venu has approved a one-page requirement.
 */
export function buildTeamsTagMessage(req) {
  const linkLine = req.docUrl ? `One-page doc: ${req.docUrl}` : 'One-page doc: [attach link]';
  return [
    `Hi @Kumar @Ananya — Venu has approved the one-page requirement in Teams for:`,
    `**${req.id}: ${req.title}**`,
    `Product: ${req.product} | USP: ${req.usp} | Target Client: ${req.client || 'All'}`,
    linkLine,
    req.summary ? `Scope: ${req.summary}` : null,
    `Could you please confirm the **priority status**, owner, and expected delivery timeline?`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Generates a concise 9:30 AM morning kick-off reminder briefing.
 */
export function buildMorningBriefing(state, now = new Date()) {
  const openTasks = state.tasks.filter((t) => t.status !== 'Done');
  const inProgressCount = openTasks.filter((t) => t.status === 'In Progress').length;
  const openP0s = openTasks.filter((t) => t.priority === 'P0');
  const needVenu = state.requirements.filter((r) => r.status !== 'Done' && r.onePageDocReady && !r.venuApproved);
  const needTag = state.requirements.filter((r) => r.status !== 'Done' && r.venuApproved && !r.taggedKumarAnanya);
  const salesBlockers = state.salesItems.filter((s) => s.status !== 'Done' && s.featureSupported !== 'Yes');

  return [
    `*Good morning Vyas — 9:30 AM Turtil Check-in (${todayISO(now)})*`,
    `Office hours: ${OFFICE_HOURS.label}`,
    `- Open P0s to watch (2h SLA): ${openP0s.length}`,
    `- Open tasks: ${openTasks.length} (${inProgressCount} In Progress, ${openTasks.length - inProgressCount} Not Done)`,
    `- Sales onboarding risks: ${salesBlockers.length}`,
    `- Reqs awaiting Venu approval: ${needVenu.length} | Ready to tag Kumar & Ananya: ${needTag.length}`,
    `- Checkpoints today: 9:30 AM · 11:30 AM · 1:30 PM · 4:00 PM · 6:00 PM (wrap Report to Sathwik before 7:30 PM)`,
  ].join('\n');
}

/**
 * Returns YYYY-MM-DD shifted by deltaDays from dateStr (or today).
 */
export function addDaysISO(dateStr, deltaDays = 1) {
  const d = dateStr && dateStr.length === 10
    ? new Date(`${dateStr}T00:00:00`)
    : new Date();
  d.setDate(d.getDate() + deltaDays);
  return todayISO(d);
}

/**
 * Collects all workspace items scheduled for a specific YYYY-MM-DD calendar date.
 * When dateStr === todayStr, also returns carriedForwardTasks (missed open tasks from earlier dates).
 */
export function getCalendarDayItems(state, dateStr, todayStr = todayISO()) {
  const tasks = (state.tasks || []).filter((t) => {
    const primaryDate = t.followUpDate || t.dueDate || '';
    return primaryDate === dateStr || t.dueDate === dateStr || t.followUpDate === dateStr;
  });

  const carriedForwardTasks =
    dateStr === todayStr
      ? (state.tasks || []).filter((t) => {
          if (t.status === 'Done') return false;
          const target = t.followUpDate || t.dueDate || '';
          return Boolean(target) && target < todayStr;
        })
      : [];

  const sales = (state.salesItems || []).filter((s) => s.onboardingDate === dateStr);
  const schools = (state.schools || []).filter((sc) => sc.nextFollowUpDate === dateStr);

  return { tasks, carriedForwardTasks, sales, schools };
}

/**
 * Escapes and serializes rows to CSV for instant Google Sheets import.
 */
export function toCSV(headers, rows) {
  const escCell = (val) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [
    headers.map(escCell).join(','),
    ...rows.map((r) => r.map(escCell).join(',')),
  ].join('\n');
}

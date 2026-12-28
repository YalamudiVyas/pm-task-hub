/**
 * Pure coordination rules, automatic flags, 2-hour P0 SLA timers,
 * IST daily checkpoints, chase states, recurring task generation,
 * CSV/ICS builders, and Sathwik/Teams message builders for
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

export const RELEASE_ENVS = ['Dev', 'Staging', 'Prod'];
export const RELEASE_STATES = ['Merged', 'Deployed', 'Verified', 'Blocked'];

export const OFFICE_HOURS = {
  start: '10:00',
  end: '19:30',
  startMin: 10 * 60, // 600
  endMin: 19 * 60 + 30, // 1170
  label: '10:00 AM – 7:30 PM IST',
};

export const DAILY_CHECKPOINTS = [
  { id: 'cp-0930', time: '09:30', label: '9:30 AM', phase: 'Pre-Office Prep', title: 'Review overnight P0s before 10:00 AM start & check Sales onboarding blockers' },
  { id: 'cp-1130', time: '11:30', label: '11:30 AM', phase: 'Mid-Morning', title: 'Follow up on Venu approvals & tag @Kumar / @Ananya in Product Internal chat' },
  { id: 'cp-1330', time: '13:30', label: '1:30 PM', phase: 'Mid-Day', title: 'Audit active P0 timers (<2h SLA), Driverz/QA tickets & dev progress' },
  { id: 'cp-1600', time: '16:00', label: '4:00 PM', phase: 'Afternoon Sync', title: 'Verify onboarding-agent status, design readiness & client demos' },
  { id: 'cp-1800', time: '18:00', label: '6:00 PM', phase: 'Pre-Close (7:30 PM)', title: 'Update per-client school usage across all apps & send Report to Sathwik before 7:30 PM' },
];

export const DEFAULT_DRI_ROTATION = {
  order: ['Aditya', 'Surekha', 'Varun', 'Anil', 'Irfan', 'Lokesh'],
  anchorMonday: '2026-12-28',
  overrideName: '',
  overrideWeek: '',
};

export const P0_SLA_MS = 2 * 60 * 60 * 1000; // 2 hours
export const P0_WARN_MS = 90 * 60 * 1000; // 1h 30m (30 min left)
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30

/**
 * Shared canonical status predicates (treats legacy 'done' safely).
 */
export function isDone(item) {
  const s = item?.status;
  return s === 'Done' || s === 'done';
}

export function isOpen(item) {
  return !isDone(item);
}

/**
 * Single canonical definition of a Sales Onboarding Blocker.
 * Open item + committed onboarding date + feature supported is No or Partial.
 */
export function isSalesBlocker(item) {
  if (!item || isDone(item)) return false;
  const unsupported = item.featureSupported === 'No' || item.featureSupported === 'Partial';
  return Boolean(item.onboardingDate) && unsupported;
}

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
 * Computes current IST (UTC+5:30) wall-clock fields safely regardless of device TZ.
 */
export function getISTMinutesNow(now = new Date()) {
  const ref = now instanceof Date ? now : new Date(now);
  const ist = new Date(ref.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const mo = ist.getUTCMonth() + 1;
  const d = ist.getUTCDate();
  const h = ist.getUTCHours();
  const min = ist.getUTCMinutes();
  const dayOfWeek = ist.getUTCDay(); // 0 = Sun ... 6 = Sat
  const hh = String(h).padStart(2, '0');
  const mm = String(min).padStart(2, '0');
  const h12 = h % 12 || 12;
  const period = h >= 12 ? 'PM' : 'AM';
  return {
    totalMinutes: h * 60 + min,
    hour: h,
    minute: min,
    dayOfWeek,
    hhmm: `${hh}:${mm}`,
    label: `${h12}:${mm} ${period}`,
    dateKey: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  };
}

/**
 * Formats an ISO timestamp as 24h IST HH:MM (e.g., "14:05").
 */
export function formatISTTime(isoOrMs) {
  if (!isoOrMs) return '';
  const d = isoOrMs instanceof Date ? isoOrMs : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '';
  return getISTMinutesNow(d).hhmm;
}

/**
 * Returns today's date string in YYYY-MM-DD in IST (immune to device timezone).
 */
export function todayISO(now = new Date()) {
  return getISTMinutesNow(now).dateKey;
}

/**
 * Parses YYYY-MM-DD (or ISO timestamp in IST) to UTC midnight epoch ms.
 */
function parseDateKeyUTC(dateStr) {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m && s.length === 10) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  const key = getISTMinutesNow(parsed).dateKey;
  const [y, mo, d] = key.split('-').map(Number);
  return Date.UTC(y, mo - 1, d);
}

/**
 * Integer calendar days from IST today (or ref `now`) until `dateStr`.
 * Negative = overdue / in the past.
 */
export function daysUntilDate(dateStr, now = new Date()) {
  const targetMs = parseDateKeyUTC(dateStr);
  if (targetMs === null) return null;
  const refMs = parseDateKeyUTC(todayISO(now));
  if (refMs === null) return null;
  return Math.round((targetMs - refMs) / 86400000);
}

/**
 * Returns YYYY-MM-DD shifted by deltaDays using UTC date math (TZ-safe).
 */
export function addDaysISO(dateStr, deltaDays = 1) {
  const baseMs = dateStr && String(dateStr).length >= 10
    ? parseDateKeyUTC(String(dateStr).slice(0, 10))
    : parseDateKeyUTC(todayISO());
  if (baseMs === null) return todayISO();
  const shifted = new Date(baseMs + deltaDays * 86400000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * True when instant falls inside Turtil office hours (Mon–Sat, 10:00–19:30 IST).
 */
export function isWithinOfficeHoursIST(msOrDate = Date.now()) {
  const d = msOrDate instanceof Date ? msOrDate : new Date(msOrDate);
  const ist = getISTMinutesNow(d);
  if (ist.dayOfWeek === 0) return false; // Sunday off
  return ist.totalMinutes >= OFFICE_HOURS.startMin && ist.totalMinutes < OFFICE_HOURS.endMin;
}

/**
 * Computes elapsed milliseconds falling within Mon–Sat 10:00–19:30 IST between startMs and endMs.
 */
export function computeOfficeHoursElapsedMs(startMs, endMs) {
  if (endMs <= startMs) return 0;
  let total = 0;
  const startKey = getISTMinutesNow(new Date(startMs)).dateKey;
  const endKey = getISTMinutesNow(new Date(endMs)).dateKey;
  let cursorKey = startKey;
  let guard = 0;
  while (guard < 400) {
    guard += 1;
    const [y, mo, d] = cursorKey.split('-').map(Number);
    const utcMidnight = Date.UTC(y, mo - 1, d);
    const istMidnightUtcMs = utcMidnight - IST_OFFSET_MS;
    const dow = new Date(utcMidnight).getUTCDay();
    if (dow !== 0) {
      const winStart = istMidnightUtcMs + OFFICE_HOURS.startMin * 60000;
      const winEnd = istMidnightUtcMs + OFFICE_HOURS.endMin * 60000;
      const lo = Math.max(startMs, winStart);
      const hi = Math.min(endMs, winEnd);
      if (hi > lo) total += hi - lo;
    }
    if (cursorKey >= endKey) break;
    cursorKey = addDaysISO(cursorKey, 1);
  }
  return total;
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
 * Supports overnight shifts cleanly when explicitly flagged or notes mention overnight.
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
    // Handle late-night release deployments crossing midnight gracefully
    if (entry.overnight || (inMins >= 18 * 60 && outMins <= 6 * 60)) {
      workedMinutes = (24 * 60 - inMins) + outMins;
      status = 'Complete';
      flags.push({ kind: 'teal', code: 'OVERNIGHT', label: 'Overnight shift' });
    } else {
      flags.push({ kind: 'risk', code: 'INVALID_RANGE', label: 'Check-out before Check-in' });
    }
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
 * Supports optional officeHoursOnly mode (pauses outside Mon–Sat 10:00–19:30 IST).
 */
export function getP0TimerState(task, now = Date.now(), options = {}) {
  if (!task || task.priority !== 'P0') return null;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const startMs = new Date(task.reportedAt || task.createdAt || nowMs).getTime();
  if (Number.isNaN(startMs)) return null;
  const officeHoursOnly = Boolean(options.officeHoursOnly);

  if (isDone(task)) {
    if (!task.completedAt) {
      return {
        elapsedMs: 0,
        remainingMs: 0,
        overByMs: 0,
        level: 'resolved',
        shouldEscalate: false,
        paused: false,
        reportedToSathwik: Boolean(task.reportedToSathwik),
        reportedToSathwikAt: task.reportedToSathwikAt || null,
        label: 'Closed',
        shortTimer: 'Closed',
      };
    }
    const endMs = new Date(task.completedAt).getTime();
    const elapsedMs = Number.isNaN(endMs)
      ? 0
      : officeHoursOnly
      ? computeOfficeHoursElapsedMs(startMs, endMs)
      : Math.max(0, endMs - startMs);
    return {
      elapsedMs,
      remainingMs: 0,
      overByMs: Math.max(0, elapsedMs - P0_SLA_MS),
      level: 'resolved',
      shouldEscalate: false,
      paused: false,
      reportedToSathwik: Boolean(task.reportedToSathwik),
      reportedToSathwikAt: task.reportedToSathwikAt || null,
      label: `Closed in ${formatDuration(elapsedMs, true)}`,
      shortTimer: formatDuration(elapsedMs, false),
    };
  }

  const elapsedMs = officeHoursOnly
    ? computeOfficeHoursElapsedMs(startMs, nowMs)
    : Math.max(0, nowMs - startMs);
  const paused = officeHoursOnly && !isWithinOfficeHoursIST(nowMs);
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
  if (paused && level !== 'breached') {
    label = `Clock Paused · ${formatDuration(remainingMs, true)} left`;
  } else if (paused && level === 'breached') {
    label = `BREACHED +${formatDuration(overByMs, true)} (Paused)`;
  }

  return {
    elapsedMs,
    remainingMs,
    overByMs,
    level,
    paused,
    shouldEscalate: elapsedMs >= P0_SLA_MS,
    reportedToSathwik: Boolean(task.reportedToSathwik),
    reportedToSathwikAt: task.reportedToSathwikAt || null,
    label,
    shortTimer: formatDuration(elapsedMs, false),
  };
}

/**
 * Computes chasing / "waiting on person" state for tasks and requirements.
 */
export function getChaseState(item, members = [], now = new Date()) {
  if (!item || isDone(item)) return null;
  if (!item.waitingOnId || !item.askedAt) return null;
  const delta = daysUntilDate(item.askedAt, now);
  if (delta === null) return null;
  const daysWaiting = Math.max(0, -delta);
  const chaseAfterDays = Math.max(1, Number(item.chaseAfterDays) || 2);
  const member = members.find((m) => m.id === item.waitingOnId);
  const name = member?.name || item.waitingOnId;
  const overdue = daysWaiting >= chaseAfterDays;
  return {
    waitingOnId: item.waitingOnId,
    waitingOnName: name,
    askedAt: item.askedAt,
    daysWaiting,
    chaseAfterDays,
    overdue,
    label: `Waiting on ${name} (${daysWaiting}d)`,
    shortLabel: `${name.split(' ')[0]} · ${daysWaiting}d`,
  };
}

/**
 * Automatic carry-forward follow-up state for a task (preserves Not Done / In Progress / Done).
 * Uses followUpDate if set, otherwise falls back to dueDate.
 * Recurring instances from prior days close as MISSED_RECURRING instead of piling up carry-forward clones.
 */
export function getTaskFollowUpState(task, now = new Date()) {
  if (!task || isDone(task)) return null;
  const targetDate = task.followUpDate || task.dueDate || '';
  if (!targetDate) return null;

  const refDate = now instanceof Date ? now : new Date(now);
  const delta = daysUntilDate(targetDate, refDate);
  if (delta === null) return null;

  if (delta < 0) {
    const daysLate = Math.abs(delta);
    if (task.recurringId) {
      return {
        code: 'MISSED_RECURRING',
        kind: 'neutral',
        daysLate,
        targetDate,
        label: `Missed routine (${targetDate})`,
        shortLabel: 'Missed routine',
      };
    }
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
export function getTaskFlags(task, now = new Date(), options = {}) {
  const flags = [];
  if (isDone(task)) return flags;

  const refDate = now instanceof Date ? now : new Date(now);
  const nowMs = refDate.getTime();

  if (task.priority === 'P0') {
    const timer = getP0TimerState(task, nowMs, options);
    if (timer?.level === 'breached') {
      if (task.reportedToSathwik) {
        const hhmm = formatISTTime(task.reportedToSathwikAt);
        flags.push({
          kind: 'teal',
          code: 'REPORTED_SATHWIK',
          label: `Reported ✓${hhmm ? ` ${hhmm}` : ''}`,
        });
      } else {
        flags.push({ kind: 'risk', code: 'ESCALATE_SATHWIK', label: 'ESCALATE > 2h' });
      }
    } else if (timer?.level === 'warn') {
      flags.push({ kind: 'warn', code: 'SLA_WARN', label: 'SLA < 30m' });
    }
    if (timer?.paused) {
      flags.push({ kind: 'teal', code: 'CLOCK_PAUSED', label: 'Clock Paused' });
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

  const chase = getChaseState(task, options.members || [], refDate);
  if (chase?.overdue) {
    flags.push({ kind: 'warn', code: 'CHASE_OVERDUE', label: `Chase ${chase.shortLabel}` });
  }

  const followUp = getTaskFollowUpState(task, refDate);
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
export function getRequirementFlags(req, options = {}) {
  const flags = [];
  if (isDone(req)) return flags;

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

  const chase = getChaseState(req, options.members || [], options.now || new Date());
  if (chase?.overdue) {
    flags.push({ kind: 'warn', code: 'CHASE_OVERDUE', label: `Chase ${chase.shortLabel}` });
  }

  return flags;
}

/**
 * Automatic flags for Sheet 3: Sales Blockers & Onboarding Dates.
 */
export function getSalesBlockerFlags(item, now = new Date()) {
  const flags = [];
  if (isDone(item)) return flags;

  const isUnsupported = item.featureSupported === 'No' || item.featureSupported === 'Partial';
  const days = daysUntilDate(item.onboardingDate, now);

  if (isSalesBlocker(item)) {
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

const USAGE_CONFLICT_RE = /\b(started|starting|began|begun|will start|will use|now using|have started|are using|using it|in use)\b|\busing\b.*\btoday\b/i;

/**
 * Automatic flags for Sheet 4: School Usage & SharePoint Onboarding Tracker.
 */
export function getSchoolUsageFlags(school, todayStr = todayISO()) {
  const flags = [];
  if (isDone(school)) return flags;

  const refDate = new Date(parseDateKeyUTC(todayStr) ?? Date.now());

  if (String(school.onboarded || '').toUpperCase() === 'NO') {
    flags.push({ kind: 'warn', code: 'NOT_ONBOARDED', label: 'Not Onboarded' });
  }

  // Catch contradiction like "Using = No" while reason or remarks say "will use" / "are using" / "started".
  const combinedText = `${school.reasonNotUsing || ''} ${school.notes || ''}`;
  if (String(school.usingNow || '').toLowerCase() === 'no' && USAGE_CONFLICT_RE.test(combinedText)) {
    flags.push({ kind: 'risk', code: 'CHECK_CONFLICT', label: 'Conflict: Text Says Using' });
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
 * Computes per-client group rollups across all schools (count, using now, dark USPs, oldest follow-up).
 */
export function computeClientRollups(schools = [], todayStr = todayISO()) {
  const refDate = new Date(parseDateKeyUTC(todayStr) ?? Date.now());
  const byClient = new Map();
  for (const sc of schools) {
    const key = (sc.client || sc.city || 'Other').trim() || 'Other';
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(sc);
  }
  const rollups = [];
  for (const [client, list] of byClient.entries()) {
    const usingCount = list.filter((s) => String(s.usingNow || '').toLowerCase() === 'yes').length;
    const checkedToday = list.filter((s) => s.lastUpdated === todayStr).length;
    const blockedCount = list.filter((s) => s.health === 'Blocked').length;
    const usedUsps = new Set();
    for (const s of list) {
      for (const u of s.activeUsps || []) usedUsps.add(u);
    }
    const darkUsps = USPS.filter((u) => !usedUsps.has(u));
    let oldestFollowUpDays = null;
    for (const s of list) {
      if (isDone(s) || !s.nextFollowUpDate) continue;
      const d = daysUntilDate(s.nextFollowUpDate, refDate);
      if (d !== null && d < 0) {
        const late = Math.abs(d);
        if (oldestFollowUpDays === null || late > oldestFollowUpDays) oldestFollowUpDays = late;
      }
    }
    rollups.push({
      client,
      schoolCount: list.length,
      usingCount,
      checkedToday,
      blockedCount,
      darkUsps,
      oldestFollowUpDays,
    });
  }
  return rollups.sort((a, b) => (b.oldestFollowUpDays || 0) - (a.oldestFollowUpDays || 0) || b.blockedCount - a.blockedCount);
}

/**
 * Generates idempotent recurring task instances due on todayStr (IST).
 * Never creates duplicates for the same recurringId + date.
 */
export function generateDueRecurring(state, todayStr = todayISO()) {
  const templates = Array.isArray(state?.recurringTasks) ? state.recurringTasks : [];
  const existingTasks = Array.isArray(state?.tasks) ? state.tasks : [];
  const dateMs = parseDateKeyUTC(todayStr);
  if (dateMs === null) return { tasksToAdd: [], nextRecurringTasks: templates };
  const dateObj = new Date(dateMs);
  const dow = dateObj.getUTCDay(); // 0=Sun..6=Sat
  const dom = dateObj.getUTCDate();

  const tasksToAdd = [];
  const nextRecurringTasks = templates.map((tpl) => {
    if (!tpl || tpl.enabled === false) return tpl;
    if (tpl.lastGeneratedDate === todayStr) return tpl;

    const freq = tpl.frequency || 'weekdays';
    let isDue = false;
    if (freq === 'daily') isDue = true;
    else if (freq === 'weekdays') isDue = dow >= 1 && dow <= 6; // Mon–Sat for Turtil
    else if (freq === 'weekly') isDue = dow === (Number(tpl.dayOfWeek) || 1);
    else if (freq === 'monthly') isDue = dom === (Number(tpl.dayOfMonth) || 1);

    if (!isDue) return tpl;

    const alreadyExists = existingTasks.some(
      (t) => t.recurringId === tpl.id && (t.dueDate === todayStr || t.followUpDate === todayStr)
    );
    if (!alreadyExists) {
      tasksToAdd.push({
        title: tpl.title,
        category: tpl.category || 'QA & Bugs',
        product: tpl.product || 'Expertz Web',
        usp: tpl.usp || 'Institution Desk',
        client: tpl.client || 'All Clients',
        ownerId: tpl.ownerId || 'vyas',
        priority: tpl.priority || 'P2',
        status: 'Not Done',
        dueDate: todayStr,
        followUpDate: todayStr,
        dueTime: tpl.dueTime || '',
        recurringId: tpl.id,
        hasOnePageReq: true,
        salesBlocker: false,
        notes: tpl.notes || `Auto-generated recurring task (${freq}${tpl.dueTime ? ` · ${tpl.dueTime} IST` : ''}).`,
      });
    }
    return { ...tpl, lastGeneratedDate: todayStr };
  });

  return { tasksToAdd, nextRecurringTasks };
}

/**
 * Computes weekly checkpoint streak from routineLog (Mon–Sat of current IST week).
 */
export function getWeeklyCheckpointStreak(routineLog = [], todayStr = todayISO()) {
  const todayMs = parseDateKeyUTC(todayStr);
  if (todayMs === null) return { hit: 0, total: 0, daysLogged: 0 };
  const dow = new Date(todayMs).getUTCDay();
  const offsetFromMon = (dow + 6) % 7; // Mon=0..Sun=6
  const monday = addDaysISO(todayStr, -offsetFromMon);
  const byDate = new Map((routineLog || []).map((r) => [r.date, r.checked || {}]));

  let hit = 0;
  let total = 0;
  let daysLogged = 0;
  const maxDay = Math.min(offsetFromMon, 5); // Mon..Sat
  for (let i = 0; i <= maxDay; i++) {
    const dStr = addDaysISO(monday, i);
    const checked = byDate.get(dStr);
    total += DAILY_CHECKPOINTS.length;
    if (checked) {
      const cnt = DAILY_CHECKPOINTS.filter((cp) => Boolean(checked[cp.id])).length;
      hit += cnt;
      if (cnt > 0) daysLogged += 1;
    }
  }
  return { hit, total, daysLogged };
}

/**
 * Generates a ready-to-paste Teams follow-up tagging Sales/Manager for school tracker gaps.
 */
export function buildSchoolFollowupMessage(schools, todayStr = todayISO()) {
  const open = schools.filter((s) => isOpen(s));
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
 * Returns the Monday (YYYY-MM-DD) in IST for the given Date or YYYY-MM-DD string.
 */
export function getWeekMondayISO(dateOrStr = new Date()) {
  const key =
    typeof dateOrStr === 'string' && dateOrStr.length === 10
      ? dateOrStr
      : todayISO(dateOrStr instanceof Date ? dateOrStr : new Date(dateOrStr));
  const ms = parseDateKeyUTC(key);
  if (ms === null) return todayISO();
  const dow = new Date(ms).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMon = (dow + 6) % 7; // Mon=0..Sun=6
  return addDaysISO(key, -offsetFromMon);
}

/**
 * Computes this week's DRI (Directly Responsible Person), next week's DRI,
 * and a 6-week upcoming rotation schedule based on anchorMonday and order.
 */
export function getCurrentDRI(driConfig = null, now = new Date()) {
  const cfg = driConfig || DEFAULT_DRI_ROTATION;
  const order =
    Array.isArray(cfg.order) && cfg.order.filter((n) => String(n || '').trim()).length > 0
      ? cfg.order.map((n) => String(n).trim()).filter(Boolean)
      : [...DEFAULT_DRI_ROTATION.order];
  const anchorMonday =
    typeof cfg.anchorMonday === 'string' && cfg.anchorMonday.length === 10
      ? getWeekMondayISO(cfg.anchorMonday)
      : DEFAULT_DRI_ROTATION.anchorMonday;

  const weekMonday = getWeekMondayISO(now);
  const anchorMs = parseDateKeyUTC(anchorMonday) ?? parseDateKeyUTC(weekMonday);
  const currentMs = parseDateKeyUTC(weekMonday) ?? anchorMs;
  const weeksDelta = Math.round((currentMs - anchorMs) / (7 * 86400000));
  const len = order.length;
  const index = ((weeksDelta % len) + len) % len;
  const nextIndex = (index + 1) % len;
  const rotatedName = order[index];
  const next = order[nextIndex];
  const overrideName = String(cfg.overrideName || '').trim();
  const isOverridden = Boolean(overrideName && cfg.overrideWeek === weekMonday);
  const current = isOverridden ? overrideName : rotatedName;
  const nextMonday = addDaysISO(weekMonday, 7);

  const schedule = [];
  for (let i = 0; i < len; i++) {
    const idx = (index + i) % len;
    const wk = addDaysISO(weekMonday, i * 7);
    schedule.push({
      weekMonday: wk,
      name: i === 0 && isOverridden ? overrideName : order[idx],
      rotatedName: order[idx],
      isCurrent: i === 0,
      isOverridden: i === 0 && isOverridden,
    });
  }

  return {
    current,
    next,
    rotatedName,
    isOverridden,
    index,
    weekMonday,
    nextMonday,
    anchorMonday,
    order,
    schedule,
  };
}

/**
 * Generates a ready-to-send DRI update message for Sathwik.
 */
export function buildDRIReportText(driConfig = null, now = new Date()) {
  const dri = getCurrentDRI(driConfig, now);
  const orderText = `${dri.order.join(' → ')} → (${dri.order[0]})`;
  const lines = [
    `*DRI Update for Sathwik*`,
    `This week's DRI (week of ${dri.weekMonday}): *${dri.current}*${dri.isOverridden ? ` (overridden; normal rotation: ${dri.rotatedName})` : ''}`,
    `Next week's DRI (week of ${dri.nextMonday}): ${dri.next}`,
    `Developer rotation order: ${orderText}`,
  ];
  return lines.join('\n');
}

/**
 * Generates the one-click "Report to Sathwik" escalation text for a single P0 or blocker task.
 */
export function buildP0EscalationText(task, members = [], now = Date.now(), options = {}) {
  const owner = members.find((m) => m.id === task.ownerId)?.name || 'Unassigned';
  const timer = getP0TimerState(task, now, options);
  const dri = options.driRotation ? getCurrentDRI(options.driRotation, new Date(now)) : null;
  const lines = [
    `*P0 Update for Sathwik — ${task.id}*`,
    `Issue: ${task.title}`,
    `Product: ${task.product} (${task.usp || 'General'}) | Category: ${task.category}`,
    task.client ? `Client / School: ${task.client}` : null,
    `Owner: ${owner} | Status: ${task.status}`,
    dri ? `DRI This Week: ${dri.current}` : null,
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
 * Collects all open tasks & requirements waiting on someone, grouped by person and sorted by oldest wait.
 */
export function buildWaitingOnGroups(state, now = new Date()) {
  const members = state.members || [];
  const items = [];
  for (const t of state.tasks || []) {
    const chase = getChaseState(t, members, now);
    if (chase) items.push({ kind: 'task', item: t, chase });
  }
  for (const r of state.requirements || []) {
    const chase = getChaseState(r, members, now);
    if (chase) items.push({ kind: 'req', item: r, chase });
  }
  const byPerson = new Map();
  for (const entry of items) {
    const key = entry.chase.waitingOnId;
    if (!byPerson.has(key)) {
      byPerson.set(key, {
        waitingOnId: key,
        waitingOnName: entry.chase.waitingOnName,
        oldestDays: 0,
        entries: [],
      });
    }
    const g = byPerson.get(key);
    g.entries.push(entry);
    if (entry.chase.daysWaiting > g.oldestDays) g.oldestDays = entry.chase.daysWaiting;
  }
  for (const g of byPerson.values()) {
    g.entries.sort((a, b) => b.chase.daysWaiting - a.chase.daysWaiting);
  }
  return [...byPerson.values()].sort((a, b) => b.oldestDays - a.oldestDays || b.entries.length - a.entries.length);
}

/**
 * Generates the full Daily "Report to Sathwik" message covering:
 * - Current week's DRI & rotation
 * - Active P0s split into Escalated to Sathwik vs Held in team (FYI)
 * - Sales onboarding blockers (single isSalesBlocker predicate)
 * - Per-client usage across ALL schools, apps & missing USPs
 * - Requirements awaiting Venu / Kumar & Ananya
 * - Missed & Due Task Follow-Ups
 * - Waiting on Others summary
 * - Releases summary
 */
export function buildSathwikDailyReport(state, now = new Date(), options = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const refDate = now instanceof Date ? now : new Date(nowMs);
  const dateStr = todayISO(refDate);
  const byMember = new Map((state.members || []).map((m) => [m.id, m]));
  const timerOpts = { officeHoursOnly: Boolean(options.officeHoursOnly ?? state.settings?.officeHoursSla) };
  const dri = getCurrentDRI(state.driRotation, refDate);

  const openTasks = (state.tasks || []).filter((t) => isOpen(t));
  const inProgressTasks = openTasks.filter((t) => t.status === 'In Progress');
  const notDoneTasks = openTasks.filter((t) => t.status !== 'In Progress');
  const doneTasks = (state.tasks || []).filter((t) => isDone(t));
  const openP0s = openTasks.filter((t) => t.priority === 'P0');
  const escalatedP0s = openP0s.filter((t) => t.reportedToSathwik);
  const teamHeldP0s = openP0s.filter((t) => !t.reportedToSathwik);
  const breachedP0s = openP0s.filter((t) => getP0TimerState(t, nowMs, timerOpts)?.shouldEscalate);
  const activeSalesBlockers = (state.salesItems || []).filter((s) => isSalesBlocker(s));
  const pendingReqs = (state.requirements || []).filter((r) => isOpen(r));

  const formatP0Line = (t) => {
    const timer = getP0TimerState(t, nowMs, timerOpts);
    const owner = byMember.get(t.ownerId)?.name || 'Unassigned';
    const tag = timer.shouldEscalate
      ? t.reportedToSathwik
        ? `ESCALATED ${formatISTTime(t.reportedToSathwikAt) || ''}`.trim()
        : 'ESCALATE'
      : t.status === 'In Progress'
      ? 'IN PROGRESS'
      : 'ACTIVE';
    return `- [${tag}] ${t.id}: ${t.title} (${t.product}, ${t.client || 'All'}) — ${formatDuration(timer.elapsedMs, true)} elapsed | Owner: ${owner}`;
  };

  const lines = [
    `*Turtil Daily Ops & Usage Report — ${dateStr}*`,
    `Reported by: Vyas Y (Release, QA & Sales Coordinator)`,
    `DRI This Week: *${dri.current}* (Next: ${dri.next})`,
    `Overall Tasks: ${doneTasks.length} Done | ${inProgressTasks.length} In Progress | ${notDoneTasks.length} Not Done`,
    `Open P0s: ${openP0s.length} (${escalatedP0s.length} escalated to you, ${breachedP0s.length} >2h) | Sales Blockers: ${activeSalesBlockers.length} | Open Reqs: ${pendingReqs.length}`,
    '',
    `*1. P0s escalated to you (${escalatedP0s.length})*`,
  ];

  if (escalatedP0s.length === 0) {
    lines.push('- None escalated to you yet.');
  } else {
    for (const t of escalatedP0s) lines.push(formatP0Line(t));
  }

  lines.push('', `*1b. P0s held in the team (FYI — ${teamHeldP0s.length})*`);
  if (teamHeldP0s.length === 0) {
    lines.push('- No other open P0s.');
  } else {
    for (const t of teamHeldP0s) lines.push(formatP0Line(t));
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
  for (const school of state.schools || []) {
    const key = school.client || 'Other';
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(school);
  }
  for (const [client, schools] of byClient.entries()) {
    lines.push(`Client: ${client} (${schools.length} school${schools.length === 1 ? '' : 's'})`);
    for (const sc of schools) {
      const apps = (sc.activeApps || []).join(', ') || 'None active';
      const activeSet = new Set(sc.activeUsps || []);
      const missingUsps = USPS.filter((u) => !activeSet.has(u));
      const missingTag = sc.lastUpdated === dateStr ? '' : ' [Not updated today]';
      const missingUspLine = missingUsps.length > 0 ? ` | Missing: ${missingUsps.join(', ')}` : ' | All USPs active';
      lines.push(
        `  - ${sc.schoolName} [${sc.health}]${missingTag}: Apps(${apps}) | USPs ${activeSet.size}/${USPS.length}${missingUspLine}${sc.notes ? ` — ${sc.notes}` : ''}`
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
    .map((t) => ({ task: t, fu: getTaskFollowUpState(t, refDate) }))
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

  const waitingGroups = buildWaitingOnGroups(state, refDate);
  lines.push('', `*6. Waiting on Others*`);
  if (waitingGroups.length === 0) {
    lines.push('- No open items waiting on others.');
  } else {
    const summaryParts = waitingGroups.map(
      (g) => `${g.waitingOnName} (${g.entries.length} item${g.entries.length === 1 ? '' : 's'}, oldest ${g.oldestDays}d)`
    );
    lines.push(`- Waiting on: ${summaryParts.join(' · ')}`);
  }

  const releases = Array.isArray(state.releases) ? state.releases : [];
  if (releases.length > 0) {
    lines.push('', `*7. Releases*`);
    for (const rel of releases.slice(0, 6)) {
      lines.push(
        `- ${rel.product} ${rel.version || ''} [${rel.environment || 'Prod'} — ${rel.state || 'Deployed'}]${rel.issuesClosed ? ` · Closed: ${rel.issuesClosed}` : ''}`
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
  const openTasks = (state.tasks || []).filter((t) => isOpen(t));
  const inProgressCount = openTasks.filter((t) => t.status === 'In Progress').length;
  const openP0s = openTasks.filter((t) => t.priority === 'P0');
  const needVenu = (state.requirements || []).filter((r) => isOpen(r) && r.onePageDocReady && !r.venuApproved);
  const needTag = (state.requirements || []).filter((r) => isOpen(r) && r.venuApproved && !r.taggedKumarAnanya);
  const salesBlockers = (state.salesItems || []).filter((s) => isSalesBlocker(s));
  const dri = getCurrentDRI(state.driRotation, now);

  return [
    `*Good morning Vyas — 9:30 AM Turtil Check-in (${todayISO(now)})*`,
    `Office hours: ${OFFICE_HOURS.label}`,
    `- DRI this week: ${dri.current} (Next: ${dri.next})`,
    `- Open P0s to watch (2h SLA): ${openP0s.length}`,
    `- Open tasks: ${openTasks.length} (${inProgressCount} In Progress, ${openTasks.length - inProgressCount} Not Done)`,
    `- Sales onboarding blockers: ${salesBlockers.length}`,
    `- Reqs awaiting Venu approval: ${needVenu.length} | Ready to tag Kumar & Ananya: ${needTag.length}`,
    `- Checkpoints today: 9:30 AM · 11:30 AM · 1:30 PM · 4:00 PM · 6:00 PM (wrap Report to Sathwik before 7:30 PM)`,
  ].join('\n');
}

/**
 * Collects all workspace items scheduled for a specific YYYY-MM-DD calendar date.
 * When dateStr === todayStr, also returns carriedForwardTasks (non-recurring missed open tasks).
 */
export function getCalendarDayItems(state, dateStr, todayStr = todayISO()) {
  const tasks = (state.tasks || []).filter((t) => {
    const primaryDate = t.followUpDate || t.dueDate || '';
    return primaryDate === dateStr || t.dueDate === dateStr || t.followUpDate === dateStr;
  });

  const carriedForwardTasks =
    dateStr === todayStr
      ? (state.tasks || []).filter((t) => {
          if (isDone(t) || t.recurringId) return false;
          const target = t.followUpDate || t.dueDate || '';
          return Boolean(target) && target < todayStr;
        })
      : [];

  const sales = (state.salesItems || []).filter((s) => s.onboardingDate === dateStr);
  const schools = (state.schools || []).filter((sc) => sc.nextFollowUpDate === dateStr);

  return { tasks, carriedForwardTasks, sales, schools };
}

/**
 * Formats RFC 5545 UTC timestamp YYYYMMDDTHHMMSSZ.
 */
function formatICSUTC(date) {
  const y = date.getUTCFullYear();
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const h = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const s = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${mo}${d}T${h}${mi}${s}Z`;
}

/**
 * Builds a valid RFC 5545 .ics calendar file for the 5 IST checkpoints (Mon–Sat)
 * using UTC DTSTART/DTEND + mandatory DTSTAMP (no bare TZID without VTIMEZONE).
 */
export function buildISTRemindersICS(now = new Date()) {
  const ref = now instanceof Date ? now : new Date(now);
  const dtstamp = formatICSUTC(ref);
  const ist = getISTMinutesNow(ref);
  // If today is Sunday in IST, advance initial occurrence to Monday so DTSTART matches BYDAY.
  const startDateKey = ist.dayOfWeek === 0 ? addDaysISO(ist.dateKey, 1) : ist.dateKey;
  const [y, mo, d] = startDateKey.split('-').map(Number);

  const events = DAILY_CHECKPOINTS.map((cp) => {
    const [hh, mm] = cp.time.split(':').map(Number);
    // Convert IST checkpoint time directly to UTC instant.
    const startUtcMs = Date.UTC(y, mo - 1, d, hh, mm, 0) - IST_OFFSET_MS;
    const startUtc = new Date(startUtcMs);
    const endUtc = new Date(startUtcMs + 15 * 60000);
    return [
      'BEGIN:VEVENT',
      `UID:${cp.id}-turtil@pm-task-hub`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${formatICSUTC(startUtc)}`,
      `DTEND:${formatICSUTC(endUtc)}`,
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA',
      `SUMMARY:Turtil ${cp.label} IST — ${cp.phase}`,
      `DESCRIPTION:${cp.title.replace(/,/g, '\\,')} — https://yalamudivyas.github.io/pm-task-hub/`,
      'BEGIN:VALARM',
      'TRIGGER:-PT5M',
      'ACTION:DISPLAY',
      `DESCRIPTION:Turtil ${cp.label} IST Check-in`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Turtil Ops Hub//Vyas Y//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
}

/**
 * Escapes and serializes rows to CSV with formula-injection neutralization and CRLF.
 */
export function toCSV(headers, rows) {
  const escCell = (val) => {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [
    headers.map(escCell).join(','),
    ...rows.map((r) => r.map(escCell).join(',')),
  ].join('\r\n');
}

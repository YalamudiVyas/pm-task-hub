/**
 * Small shared UI helpers for safe HTML rendering, badges, and dates.
 */

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export const STATUS_LABELS = {
  todo: 'To Do',
  in_progress: 'In Progress',
  review: 'In Review',
  done: 'Done',
};

export const PRIORITY_LABELS = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const GATE_LABELS = {
  ready: 'Ready',
  waiting: 'Waiting',
  at_risk: 'At Risk',
  blocked: 'Blocked',
  done: 'Done',
};

export const HANDOFF_STATUS_LABELS = {
  pending: 'Pending Acceptance',
  needs_info: 'Needs Info',
  accepted: 'Accepted',
};

export const LOAD_LABELS = {
  light: 'Available',
  balanced: 'Balanced',
  heavy: 'Heavy',
  overloaded: 'Overloaded',
};

export function formatShortDate(dateStr) {
  if (!dateStr) return 'No date';
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return esc(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDueTag(dueDate, dueDelta, isDone) {
  if (!dueDate) return `<span class="due-tag muted">No date</span>`;
  const short = formatShortDate(dueDate);
  if (isDone) return `<span class="due-tag muted">${esc(short)}</span>`;
  if (dueDelta !== null && dueDelta < 0) {
    return `<span class="due-tag overdue" title="${esc(dueDate)}">${esc(short)} · ${Math.abs(dueDelta)}d late</span>`;
  }
  if (dueDelta === 0) {
    return `<span class="due-tag soon" title="${esc(dueDate)}">Today</span>`;
  }
  if (dueDelta !== null && dueDelta <= 2) {
    return `<span class="due-tag soon" title="${esc(dueDate)}">${esc(short)} · ${dueDelta}d</span>`;
  }
  return `<span class="due-tag" title="${esc(dueDate)}">${esc(short)}</span>`;
}

export function renderAvatar(member, size = 'sm') {
  if (!member) {
    return `<span class="avatar avatar-${size} avatar-empty" title="Unassigned">?</span>`;
  }
  return `<span class="avatar avatar-${size}" style="background:${esc(member.color)}" title="${esc(member.name)} — ${esc(member.role)}">${esc(member.initials)}</span>`;
}

export function renderGatePill(gateState) {
  return `<span class="pill pill-gate-${esc(gateState)}">${esc(GATE_LABELS[gateState] || gateState)}</span>`;
}

export function renderPriorityDot(priority) {
  return `<span class="prio prio-${esc(priority)}"><span class="prio-dot"></span>${esc(PRIORITY_LABELS[priority] || priority)}</span>`;
}

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

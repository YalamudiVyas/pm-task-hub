/**
 * Shared UI helpers for safe HTML rendering, flags, avatars, and downloads.
 */

export const WORK_STATUSES = ['Not Done', 'In Progress', 'Done'];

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

export function formatShortDate(dateStr) {
  if (!dateStr) return 'No date';
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return esc(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function renderAvatar(member, size = 'sm') {
  if (!member) {
    return `<span class="avatar avatar-${size} avatar-empty" title="Unassigned">?</span>`;
  }
  return `<span class="avatar avatar-${size}" style="background:${esc(member.color || '#0F5C6E')}" title="${esc(member.name)} — ${esc(member.role)}">${esc(member.initials || '?')}</span>`;
}

export function renderPriorityPill(priority) {
  const cls = priority === 'P0' ? 'pill-p0' : priority === 'P1' ? 'pill-p1' : 'pill-p2';
  return `<span class="pill ${cls}">${esc(priority)}</span>`;
}

export function statusClass(status) {
  if (status === 'Done') return 'is-done';
  if (status === 'In Progress') return 'is-progress';
  return 'is-open';
}

export function renderStatusSelect(id, status, dataAttr = 'data-set-status') {
  const current = status === 'Done' ? 'Done' : status === 'In Progress' ? 'In Progress' : 'Not Done';
  return `
    <select class="status-pill-select ${statusClass(current)}" ${dataAttr}="${esc(id)}" aria-label="Status for ${esc(id)}">
      ${WORK_STATUSES.map(
        (s) => `<option value="${s}" ${current === s ? 'selected' : ''}>${s}</option>`
      ).join('')}
    </select>
  `;
}

// Backwards-compatible alias for any callers importing renderStatusToggle.
export const renderStatusToggle = renderStatusSelect;

export function renderFlags(flags) {
  if (!flags || flags.length === 0) return `<span class="flag-clear">Clear</span>`;
  return `<div class="flag-list">${flags
    .map((f) => `<span class="flag-chip flag-${esc(f.kind)}">${esc(f.label)}</span>`)
    .join('')}</div>`;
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

export function downloadFile(filename, content, mime = 'text/csv;charset=utf-8') {
  const isCsv = String(mime).includes('text/csv') || String(filename).toLowerCase().endsWith('.csv');
  const payload = isCsv && !String(content).startsWith('\uFEFF') ? `\uFEFF${content}` : content;
  const blob = new Blob([payload], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

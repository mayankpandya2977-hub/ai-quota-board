/**
 * The "Now" screen. The one limit to use next owns the top; every other limit is a row
 * whose ten lids show what is left, like a weekly pill box.
 */
import { h } from './dom.js';
import { buildBoard, byNextAt } from './engine.js';
import { formatCountdown, formatWhen } from './format.js';
import { PLAN_RENEWAL_QUOTA_ID } from './registry.js';

const LIDS = 10;
const DATE_ONLY_TYPES = new Set(['billing_cycle', 'expiry', 'balance']);
const isRenewal = (s) => s.type === 'billing_cycle' && s.quotaId === PLAN_RENEWAL_QUOTA_ID;
const isOver = (s) => s.state === 'ended' || s.state === 'expired';
const canLog = (s) => !isRenewal(s) && !isOver(s);
const hasLids = (s) => s.type !== 'balance' && !isRenewal(s) && !isOver(s);
const whoOf = (identity) => identity.label || identity.email;
const keyOf = (row) => `${row.subscription.id}/${row.status.quotaId}`;
/** A plan renewing on schedule needs no action, so it folds away below the limits. */
const isQuietRenewal = (row) => isRenewal(row.status) && row.status.state === 'ok';
const shortDate = (date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function verbFor(s) {
  if (isOver(s)) return 'ended';
  if (s.state === 'ending') return 'access ends';
  if (isRenewal(s)) return 'renews';
  if (s.type === 'expiry' || s.type === 'balance') return 'expires';
  return 'resets';
}

function usageText(s) {
  if (s.type === 'balance') return s.balance === null ? 'balance not logged' : `${s.balance} ${s.unit} left`;
  if (isRenewal(s)) return 'plan renewal';
  if (s.state === 'idle') return 'full, clock not running';
  if (s.leftPct === null) return 'no reading yet';
  if (s.assumed) return 'full since it reset';
  return `${s.leftPct}% left`;
}

function countdownText(s, now) {
  if (s.state === 'idle') return 'ready';
  if (!s.nextAt) return '—';
  if (isOver(s)) return 'ended';
  return formatCountdown(s.nextAt.getTime() - now.getTime());
}

function whenText(s, now) {
  if (s.state === 'idle') return 'starts on first use';
  if (!s.nextAt) return 'reset time unknown';
  const dateOnly = DATE_ONLY_TYPES.has(s.type) || s.state === 'ending' || s.state === 'ended';
  return `${verbFor(s)} ${formatWhen(s.nextAt, now, { dateOnly })}`;
}

/** Ten lids; filled ones are what is left. Unknown usage draws every lid dashed. */
function lidStrip(s, tone, { lead = false, settle = false } = {}) {
  const known = s.leftPct !== null;
  const full = known ? Math.round((s.leftPct / 100) * LIDS) : 0;
  const lids = Array.from({ length: LIDS }, (_, i) => h('i', {
    class: 'lid',
    'data-fill': known ? (i < full ? tone : null) : 'unknown',
  }));
  if (settle) lids.forEach((lid, i) => lid.style.setProperty('--i', String(i)));
  return h('span', {
    class: ['lids', lead && 'lids-lead', settle && 'settle'].filter(Boolean).join(' '),
    'aria-hidden': 'true',
    'data-assumed': s.assumed ? 'true' : null,
  }, lids);
}

function row(r, tone, now, { onLog, settleKey }) {
  const { status: s, subscription: sub, identity } = r;
  const parts = [
    h('span', { class: 'row-name' }, sub.label),
    h('span', { class: 'row-when', 'data-tone': tone === 'soon' ? 'soon' : null }, countdownText(s, now)),
    h('span', { class: 'row-who' }, `${s.label} · ${whoOf(identity)}`),
    hasLids(s)
      ? lidStrip(s, tone, { settle: keyOf(r) === settleKey })
      : h('span', { class: 'row-note' }, (isRenewal(s) || isOver(s)) && s.nextAt ? `${verbFor(s)} ${shortDate(s.nextAt)}` : usageText(s)),
  ];
  const label = `${sub.label}, ${s.label}, ${whoOf(identity)}: ${usageText(s)}, ${whenText(s, now)}.`;
  if (onLog && canLog(s)) {
    return h('li', null, h('button', { type: 'button', class: 'row', 'aria-label': `${label} Log a reading.`, onclick: () => onLog(r) }, parts));
  }
  return h('li', null, h('div', { class: 'row', role: 'group', 'aria-label': label }, parts));
}

function lead(r, now, { onLog, settleKey }) {
  const { status: s, subscription: sub, identity } = r;
  const timing = s.nextAt && !isOver(s) ? `${verbFor(s)} in ${countdownText(s, now)}` : whenText(s, now);
  return h('section', { class: 'lead', 'aria-labelledby': 'lead-title' },
    h('h1', { id: 'lead-title' }, `Use ${sub.label} next`),
    h('p', { class: 'muted' }, `${s.label} · ${whoOf(identity)}`),
    hasLids(s) && lidStrip(s, 'soon', { lead: true, settle: keyOf(r) === settleKey }),
    h('div', { class: 'lead-foot' },
      h('p', null, h('strong', null, usageText(s)), ` · ${timing}`),
      onLog && canLog(s) && h('button', {
        type: 'button', class: 'btn', 'aria-label': `Log a reading for ${sub.label}, ${s.label}`, onclick: () => onLog(r),
      }, 'Log')));
}

function quietLead(board, now) {
  const next = board.later.find((r) => r.status.nextAt && !isQuietRenewal(r)) ?? board.later.find((r) => r.status.nextAt);
  const note = next
    ? `Next change: ${next.subscription.label} ${next.status.label.toLowerCase()} ${whenText(next.status, now)}.`
    : 'Log a reading below so the board can count down.';
  return h('section', { class: 'lead', 'aria-labelledby': 'lead-title' },
    h('h1', { id: 'lead-title' }, 'Nothing needs using right now'),
    h('p', { class: 'muted' }, note));
}

function emptyState(onStart) {
  return h('section', { class: 'lead empty', 'aria-labelledby': 'lead-title' },
    h('h1', { id: 'lead-title' }, 'Nothing tracked yet'),
    h('div', { class: 'demo' },
      lidStrip({ leftPct: 60, assumed: false }, 'fine'),
      h('p', { class: 'muted' }, 'Each limit shows ten lids. The full ones are what you still have.')),
    h('ol', { class: 'steps' },
      h('li', null, 'Add the email ID that holds a subscription.'),
      h('li', null, 'Add the plan on it: Claude, ChatGPT, Gemini or another.'),
      h('li', null, 'Log one reading from its usage page.')),
    h('button', { type: 'button', class: 'btn', onclick: onStart }, 'Add an account'));
}

/**
 * @param {{ data: object, now: Date, onLog: (row: object) => void, onStart: () => void, settleKey?: string|null }} input
 *   settleKey: 'subscriptionId/quotaId' of a reading just saved; its lids settle into place once.
 * @returns {HTMLElement}
 */
export function renderBoard({ data, now, onLog, onStart, settleKey = null }) {
  const board = buildBoard(data, now);
  const total = Object.values(board).reduce((n, rows) => n + rows.length, 0);
  if (total === 0) return emptyState(onStart);
  const opts = { onLog, settleKey };
  const [first, ...restSoon] = board.useSoon;
  const renewals = board.later.filter(isQuietRenewal);
  // One list in reset order (the story's promise); lid colour, not position, marks what to use soon.
  const list = [
    ...restSoon.map((r) => ({ ...r, tone: 'soon' })),
    ...board.later.filter((r) => !isQuietRenewal(r)).map((r) => ({ ...r, tone: 'fine' })),
  ].sort(byNextAt).map((r) => row(r, r.tone, now, opts));
  return h('div', { class: 'board' },
    first ? lead(first, now, opts) : quietLead(board, now),
    list.length > 0 && h('ul', { class: 'rows', 'aria-label': 'Every limit, soonest first' }, list),
    board.needsReading.length > 0 && h('section', { class: 'group', 'aria-labelledby': 'g-wait' },
      h('h2', { id: 'g-wait' }, 'Waiting for a reading'),
      h('ul', { class: 'rows' }, board.needsReading.map((r) => row(r, 'fine', now, opts)))),
    renewals.length > 0 && h('details', { class: 'group' },
      h('summary', null, `Plan renewals (${renewals.length})`),
      h('ul', { class: 'rows' }, renewals.map((r) => row(r, 'fine', now, opts)))),
    board.ended.length > 0 && h('details', { class: 'group' },
      h('summary', null, `Ended (${board.ended.length})`),
      h('ul', { class: 'rows' }, board.ended.map((r) => row(r, 'fine', now, { onLog: null, settleKey: null })))));
}

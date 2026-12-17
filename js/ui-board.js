/**
 * The board: one sentence naming the account to use next, then one glass pane per plan.
 * Read-only. Every number comes from the browser extension's readings.
 */
import { h } from './dom.js';
import { buildAccounts } from './accounts.js';
import { formatCountdown, formatWhen, formatAgo } from './format.js';

const DATE_ONLY_TYPES = new Set(['billing_cycle', 'expiry', 'balance']);
const isOver = (s) => s.state === 'ended' || s.state === 'expired';
const shortDate = (date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const pct = (value) => `${Math.round(value)}%`;

function verbFor(s) {
  if (s.state === 'ending') return 'ends';
  if (s.type === 'expiry' || s.type === 'balance') return 'expires';
  return 'resets';
}

const countdown = (s, now) => formatCountdown(s.nextAt.getTime() - now.getTime());

function valueText(s) {
  if (s.type === 'balance') return s.balance === null ? '—' : `${s.balance} ${s.unit}`;
  if (isOver(s)) return 'ended';
  return s.leftPct === null ? '—' : pct(s.leftPct);
}

function metaText(s, now) {
  if (isOver(s)) return 'ended';
  if (s.state === 'idle') return 'full · starts when used';
  const when = s.nextAt ? `${verbFor(s)} in ${countdown(s, now)}` : null;
  if (s.leftPct === null && s.type !== 'balance') return ['no reading yet', when].filter(Boolean).join(' · ');
  return when ?? 'reset time not read yet';
}

/** A glass tube. The fill is a spectrum fixed to the tube, clipped to what is left. */
function tube(s, tone) {
  const fill = h('span', { class: 'tube-fill' });
  // Set through the CSSOM: the page's CSP refuses inline style attributes.
  fill.style.setProperty('--pct', String(Math.max(0, Math.min(100, s.leftPct ?? 0))));
  return h('span', { class: 'tube', 'data-tone': tone, 'aria-hidden': 'true' }, fill);
}

function limitRow(row, now) {
  const s = row.status;
  const tone = s.leftPct === null || isOver(s) ? 'empty' : row.group === 'useSoon' ? 'vivid' : 'pearl';
  const exact = s.nextAt
    ? `${verbFor(s)} ${formatWhen(s.nextAt, now, { dateOnly: DATE_ONLY_TYPES.has(s.type) })}`
    : null;
  return h('li', { class: 'limit' },
    h('p', { class: 'limit-line' },
      h('span', { class: 'limit-name' }, s.label),
      h('span', { class: 'limit-meta', title: exact }, metaText(s, now)),
      h('span', { class: 'limit-value' }, valueText(s))),
    s.type !== 'balance' && tube(s, tone));
}

function renewalNote(renewal) {
  if (!renewal?.status.nextAt) return null;
  const s = renewal.status;
  if (isOver(s)) return h('span', null, `Ended ${shortDate(s.nextAt)}`);
  if (s.state === 'ending') return h('span', { class: 'attention' }, `Ends ${shortDate(s.nextAt)}`);
  return h('span', null, `Renews ${shortDate(s.nextAt)}`);
}

function pane(account, now, { lead = false } = {}) {
  const headingId = `acct-${account.id}`;
  const read = account.lastReadingAt
    ? h('span', { title: formatWhen(account.lastReadingAt, now) }, `Read ${formatAgo(account.lastReadingAt, now)}`)
    : h('span', null, 'Waiting for its first reading');
  return h('li', null, h('article', { class: 'pane', 'data-lead': lead ? 'true' : null, 'aria-labelledby': headingId },
    h('header', { class: 'pane-head' },
      h('h2', { id: headingId, class: 'pane-name' }, account.name),
      h('p', { class: 'pane-plan' }, account.plan)),
    h('p', { class: 'pane-email' }, account.email),
    account.limits.length > 0 && h('ul', { class: 'limits' }, account.limits.map((row) => limitRow(row, now))),
    h('footer', { class: 'pane-foot' }, read, renewalNote(account.renewal))));
}

function hero(title, line) {
  return h('section', { class: 'hero', 'aria-labelledby': 'hero-title' },
    h('h1', { id: 'hero-title' }, title),
    line && h('p', { class: 'hero-line' }, line));
}

function leadHero({ account, limit }, now) {
  const s = limit.status;
  const left = s.leftPct === null ? null : `${pct(s.leftPct)} of its ${s.label.toLowerCase()} left`;
  const when = s.nextAt ? `${verbFor(s)} in ${countdown(s, now)}` : null;
  return hero(['Use ', h('span', { class: 'hero-name' }, account.name), ' next'], [left, when].filter(Boolean).join(' · '));
}

function quietHero(next, now) {
  const line = next
    ? `Next: ${next.account.name}’s ${next.limit.status.label.toLowerCase()} ${verbFor(next.limit.status)} in ${countdown(next.limit.status, now)}.`
    : 'Readings arrive from the Chrome extension on their own.';
  return hero('Nothing needs using right now', line);
}

/** @param {string} title @param {string} line @returns {HTMLElement} a sentence with no panes under it */
export function renderNotice(title, line) {
  return hero(title, line);
}

/**
 * @param {{ data: object, now: Date }} input
 * @returns {HTMLElement}
 */
export function renderBoard({ data, now }) {
  const { accounts, ended, lead, next } = buildAccounts(data, now);
  if (accounts.length === 0 && ended.length === 0) {
    return hero('No accounts yet',
      'Open claude.ai in Chrome with the Quotas extension installed. Each signed-in account appears here by itself.');
  }
  return h('div', { class: 'board' },
    lead ? leadHero(lead, now) : quietHero(next, now),
    accounts.length > 0 && h('ul', { class: 'panes', 'aria-label': 'Accounts, the one to use next first' },
      accounts.map((account, i) => pane(account, now, { lead: Boolean(lead) && i === 0 }))),
    ended.length > 0 && h('details', { class: 'ended' },
      h('summary', null, `Ended (${ended.length})`),
      h('ul', { class: 'panes' }, ended.map((account) => pane(account, now)))));
}

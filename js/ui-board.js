/**
 * The board: one sentence naming the account to use next, the next resets in time order,
 * then one glass pane per plan with its activity rings. Tapping a pane opens its details.
 * Read-only. Every number comes from the browser extension's readings.
 */
import { h, icon } from './dom.js';
import { buildAccounts } from './accounts.js';
import { formatAgo, formatWhen } from './format.js';
import { rings, ringDot } from './ui-rings.js';
import { upNext } from './up-next.js';
import { verbFor, countdown, valueText, metaText, exactText, dayAndTime, isOver, pct } from './limit-text.js';

const shortDate = (date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function limitRow(row, index, now) {
  const s = row.status;
  return h('li', { class: 'limit' },
    h('p', { class: 'limit-line' },
      ringDot(index),
      h('span', { class: 'limit-name' }, s.label),
      h('span', { class: 'limit-value' }, valueText(s))),
    h('p', { class: 'limit-meta', title: exactText(s, now) }, metaText(s, now)));
}

function renewalNote(renewal) {
  if (!renewal?.status.nextAt) return null;
  const s = renewal.status;
  if (isOver(s)) return h('span', null, `Ended ${shortDate(s.nextAt)}`);
  if (s.state === 'ending') return h('span', { class: 'attention' }, `Ends ${shortDate(s.nextAt)}`);
  return h('span', null, `Renews ${shortDate(s.nextAt)}`);
}

function pane(account, now, { lead = false, onOpen, draw = false }) {
  const headingId = `acct-${account.id}`;
  const read = account.lastReadingAt
    ? h('span', { title: formatWhen(account.lastReadingAt, now) }, `Read ${formatAgo(account.lastReadingAt, now)}`)
    : h('span', null, 'Waiting for its first reading');
  return h('li', null, h('article', { class: 'pane pane-account', 'data-lead': lead ? 'true' : null, 'aria-labelledby': headingId },
    h('header', { class: 'pane-head' },
      h('h3', { id: headingId, class: 'pane-name' },
        h('button', { type: 'button', class: 'pane-open', 'aria-haspopup': 'dialog', onclick: () => onOpen(account) }, account.name)),
      h('p', { class: 'pane-plan' }, account.plan, icon('chevron'))),
    h('p', { class: 'pane-email' }, account.email),
    account.limits.length > 0 && h('div', { class: 'pane-body' },
      rings(account.limits, { draw }),
      h('ul', { class: 'limits' }, account.limits.map((row, i) => limitRow(row, i, now)))),
    h('footer', { class: 'pane-foot' }, read, renewalNote(account.renewal))));
}

function timelineRow(item, now, onOpen) {
  const { day, time } = dayAndTime(item.at, now);
  const s = item.limit.status;
  return h('li', null, h('button', { type: 'button', class: 'timeline-row', 'aria-haspopup': 'dialog', onclick: () => onOpen(item.account) },
    h('span', { class: 'timeline-when' }, h('span', { class: 'timeline-day' }, day), h('span', { class: 'timeline-time' }, time)),
    ringDot(item.index),
    h('span', { class: 'timeline-what' },
      h('span', { class: 'timeline-name' }, item.account.name),
      // Up next is a list of resets: only an ending or an expiry needs saying.
      h('span', { class: 'timeline-label' }, verbFor(s) === 'resets' ? s.label : `${s.label} ${verbFor(s)}`)),
    h('span', { class: 'timeline-in' }, `in ${countdown(s, now)}`)));
}

function upNextSection(accounts, now, onOpen) {
  const items = upNext(accounts, now);
  if (items.length === 0) return null;
  return h('section', { class: 'pane upnext', 'aria-labelledby': 'upnext-title' },
    h('h2', { id: 'upnext-title', class: 'upnext-title' }, 'Up next'),
    h('ol', { class: 'timeline' }, items.map((item) => timelineRow(item, now, onOpen))));
}

function hero(title, line) {
  return h('section', { class: 'hero', 'aria-labelledby': 'hero-title' },
    h('h2', { id: 'hero-title', class: 'hero-text' }, title),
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

/** @param {string} title @param {string|null} line @returns {HTMLElement} a sentence with no panes under it */
export function renderNotice(title, line) {
  return hero(title, line);
}

/**
 * @param {{ data: object, now: Date, onOpen?: (account: object) => void, draw?: boolean }} input
 *   onOpen: a pane or an Up next row was tapped; draw: sweep the rings in (first showing only)
 * @returns {HTMLElement}
 */
export function renderBoard({ data, now, onOpen = () => {}, draw = false }) {
  const { accounts, ended, lead, next } = buildAccounts(data, now);
  if (accounts.length === 0 && ended.length === 0) {
    return hero('No accounts yet',
      'Open claude.ai in Chrome with the Quotas extension installed. Each signed-in account appears here by itself.');
  }
  return h('div', { class: 'board' },
    lead ? leadHero(lead, now) : quietHero(next, now),
    upNextSection(accounts, now, onOpen),
    accounts.length > 0 && h('h2', { class: 'section-title', id: 'accounts-title' },
      'Accounts', h('span', { class: 'section-count' }, String(accounts.length))),
    accounts.length > 0 && h('ul', { class: 'panes', 'aria-labelledby': 'accounts-title' },
      accounts.map((account, i) => pane(account, now, { lead: Boolean(lead) && i === 0, onOpen, draw }))),
    ended.length > 0 && h('details', { class: 'ended' },
      h('summary', null, `Ended (${ended.length})`),
      h('ul', { class: 'panes' }, ended.map((account) => pane(account, now, { onOpen })))));
}

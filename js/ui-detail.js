/**
 * An account's detail sheet: large rings, each limit with its exact reset time, and what was
 * left over the last 7 days. Read-only, like the board.
 */
import { h } from './dom.js';
import { rings, ringDot } from './ui-rings.js';
import { usageChart } from './ui-chart.js';
import { usageSeries, HISTORY_DAYS } from './history.js';
import { formatAgo, formatWhen } from './format.js';
import { valueText, metaText, exactText, sentence, isOver, countdown } from './limit-text.js';
import { sheetHead } from './ui-sheet.js';

/** 'Resets Today 16:10 · in 6h 10m', or the board's line when there is no reset time. */
function rowSub(s, now) {
  if (isOver(s) || !s.nextAt) return sentence(metaText(s, now));
  const parts = [sentence(exactText(s, now)), `in ${countdown(s, now)}`];
  if (s.leftPct === null && s.type !== 'balance') parts.push('no reading yet');
  return parts.join(' · ');
}

function limitRow(row, index, now) {
  const s = row.status;
  const sub = rowSub(s, now);
  return h('li', { class: 'group-row detail-limit' },
    ringDot(index),
    h('div', { class: 'row-main' },
      h('p', { class: 'row-title' }, s.label),
      h('p', { class: 'row-sub' }, sub)),
    h('p', { class: 'row-value' }, valueText(s), s.leftPct !== null && !isOver(s) && h('span', { class: 'row-unit' }, ' left')));
}

function history(account, events, now) {
  const charted = account.limits.filter((row) => row.status.type !== 'balance');
  if (charted.length === 0) return null;
  return h('section', { class: 'detail-history', 'aria-labelledby': 'history-title' },
    h('h3', { id: 'history-title', class: 'group-title' }, `Last ${HISTORY_DAYS} days`),
    h('div', { class: 'group detail-charts' }, charted.map((row) => {
      const index = account.limits.indexOf(row);
      return h('div', { class: 'detail-chart' },
        h('p', { class: 'detail-chart-name' }, ringDot(index), row.status.label),
        usageChart(usageSeries(events, account.subscription.id, row.status.quotaId, now), { index, label: row.status.label }));
    })));
}

function footer(account, now) {
  const read = account.lastReadingAt
    ? `Read ${formatAgo(account.lastReadingAt, now)} by the Chrome extension`
    : 'Waiting for its first reading from the Chrome extension';
  const renewal = account.renewal?.status.nextAt
    ? `${sentence(account.renewal.status.state === 'ending' ? 'ends' : 'renews')} ${formatWhen(account.renewal.status.nextAt, now, { dateOnly: true })}`
    : null;
  return h('p', { class: 'detail-foot' }, [read, renewal].filter(Boolean).join(' · '));
}

/**
 * @param {{ account: object, events: object[], now: Date }} input account: from js/accounts.js buildAccounts
 * @returns {HTMLElement}
 */
export function renderDetail({ account, events, now }) {
  return h('div', { class: 'detail' },
    sheetHead({ title: account.name, subtitle: `${account.plan} · ${account.email}` }),
    account.limits.length > 0 && h('div', { class: 'detail-rings' },
      rings(account.limits, { size: 168, stroke: 16, gap: 4, draw: true })),
    account.limits.length > 0 && h('ul', { class: 'group' }, account.limits.map((row, i) => limitRow(row, i, now))),
    history(account, events, now),
    footer(account, now));
}

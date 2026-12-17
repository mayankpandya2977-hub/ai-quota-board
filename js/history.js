/**
 * One limit's readings over the last few days, as what was left (%), for the detail sheet's
 * chart. Pure. A reset breaks the line: usage only climbs inside one window, so a drop,
 * or a reset time passed between two readings, means a new window began.
 */
import { DAY_MS } from './dates.js';

export const HISTORY_DAYS = 7;

const leftOf = (usedPct) => Math.max(0, Math.min(100, 100 - usedPct));

function readingsIn(events, subscriptionId, quotaId, from, to) {
  return events
    .filter((e) => e.subscription_id === subscriptionId && e.quota_id === quotaId && typeof e.used_pct === 'number')
    .map((e) => ({ at: new Date(e.at), usedPct: e.used_pct, resetsAt: e.resets_at ? new Date(e.resets_at) : null }))
    .filter((r) => !Number.isNaN(r.at.getTime()) && r.at >= from && r.at <= to)
    .sort((a, b) => a.at - b.at);
}

/** Where a new window starts between two readings, or null when they share one. */
function resetBetween(prev, cur) {
  if (prev.resetsAt && prev.resetsAt <= cur.at) return { at: prev.resetsAt };
  if (cur.usedPct < prev.usedPct) return { at: null };
  return null;
}

/**
 * @param {object[]} events @param {string} subscriptionId @param {string} quotaId @param {Date} now
 * @param {number} [days]
 * @returns {{ from: Date, to: Date, segments: Array<Array<{ at: Date, leftPct: number }>> }}
 */
export function usageSeries(events, subscriptionId, quotaId, now, days = HISTORY_DAYS) {
  const from = new Date(now.getTime() - days * DAY_MS);
  const readings = readingsIn(events, subscriptionId, quotaId, from, now);
  const segments = readings.reduce((acc, cur, i) => {
    const point = { at: cur.at, leftPct: leftOf(cur.usedPct) };
    const reset = i > 0 ? resetBetween(readings[i - 1], cur) : null;
    if (i === 0) return [[point]];
    if (!reset) return [...acc.slice(0, -1), [...acc.at(-1), point]];
    const start = reset.at && reset.at > readings[i - 1].at ? [{ at: reset.at, leftPct: 100 }] : [];
    return [...acc, [...start, point]];
  }, []);
  return { from, to: now, segments };
}

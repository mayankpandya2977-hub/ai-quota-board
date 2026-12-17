/**
 * Reset math. Pure functions: same inputs, same answer, no storage, no DOM.
 *
 * Five kinds of limit window:
 *   rolling        starts on first use, lasts N hours (Claude's 5-hour session)
 *   fixed          resets every N hours at a set time (weekly or daily caps)
 *   billing_cycle  renews every N months from the plan's start date
 *   expiry         ends on a date (trials, promo credits)
 *   balance        an amount that goes down (API credits), may expire
 */
import { HOUR_MS, DAY_MS, addMonthsClamped, parseDateOnly } from './dates.js';
import { PLAN_RENEWAL_QUOTA_ID } from './registry.js';

/** Unused quota resetting within this many hours goes to "Use soon". */
export const USE_SOON_HOURS = 48;
/** Below this % left, there's too little to bother using before the reset. */
export const MIN_LEFT_PCT = 10;
/** Expiries and cancellations within this many days go to "Use soon". */
export const EXPIRY_WARN_DAYS = 7;
export const GROUPS = Object.freeze(['useSoon', 'needsReading', 'later', 'ended']);

/**
 * The billing period that contains `now`. Always counts from the original start
 * date, so a plan started on the 31st renews on the 31st when the month has one.
 * @param {string} anchorDate 'YYYY-MM-DD' @param {number} months @param {Date} now
 * @returns {{ start: Date, next: Date }}
 */
export function billingWindow(anchorDate, months, now) {
  const anchor = parseDateOnly(anchorDate);
  if (now < anchor) return { start: addMonthsClamped(anchor, -months), next: anchor };
  const monthsSince = (now.getFullYear() - anchor.getFullYear()) * 12 + (now.getMonth() - anchor.getMonth());
  let periods = Math.floor(monthsSince / months);
  while (addMonthsClamped(anchor, periods * months) > now) periods -= 1;
  while (addMonthsClamped(anchor, (periods + 1) * months) <= now) periods += 1;
  return {
    start: addMonthsClamped(anchor, periods * months),
    next: addMonthsClamped(anchor, (periods + 1) * months),
  };
}

/**
 * The fixed window that contains `now`, given any one known reset time.
 * @param {string} anchorIso a reset time, past or future @param {number} periodMs @param {Date} now
 * @returns {{ start: Date, next: Date }}
 */
export function fixedWindow(anchorIso, periodMs, now) {
  const anchor = Date.parse(anchorIso);
  const t = now.getTime();
  let next = anchor + Math.ceil((t - anchor) / periodMs) * periodMs;
  if (next <= t) next += periodMs;
  return { start: new Date(next - periodMs), next: new Date(next) };
}

const timeOf = (iso) => Date.parse(iso);
const lastWith = (events, field) => events.findLast((e) => e[field] !== undefined && e[field] !== null);

function usage(usedPct, assumed = false) {
  if (usedPct === null || usedPct === undefined) return { usedPct: null, leftPct: null, assumed };
  return { usedPct, leftPct: Math.max(0, Math.round((100 - usedPct) * 10) / 10), assumed };
}

/** A usage reading inside the window counts. One from before means the limit reset since. */
function usageInWindow(lastUsed, windowStart) {
  if (!lastUsed) return usage(null);
  return timeOf(lastUsed.at) >= windowStart.getTime() ? usage(lastUsed.used_pct) : usage(0, true);
}

function fixedStatus({ base, quota, evs, now }) {
  const anchor = lastWith(evs, 'resets_at')?.resets_at ?? quota.window.anchor;
  const lastUsed = lastWith(evs, 'used_pct');
  if (!anchor) {
    return { ...base, state: 'unknown', windowStart: null, nextAt: null, ...usage(lastUsed?.used_pct ?? null) };
  }
  const w = fixedWindow(anchor, quota.window.hours * HOUR_MS, now);
  return { ...base, state: 'ok', windowStart: w.start, nextAt: w.next, ...usageInWindow(lastUsed, w.start) };
}

function rollingStatus({ base, quota, evs, now }) {
  const lengthMs = quota.window.hours * HOUR_MS;
  const lastReset = lastWith(evs, 'resets_at');
  const lastUsed = lastWith(evs, 'used_pct');
  if (lastReset && timeOf(lastReset.resets_at) > now.getTime()) {
    const nextAt = new Date(lastReset.resets_at);
    const windowStart = new Date(nextAt.getTime() - lengthMs);
    const inWindow = lastUsed && timeOf(lastUsed.at) >= windowStart.getTime();
    return { ...base, state: 'ok', windowStart, nextAt, ...usage(inWindow ? lastUsed.used_pct : null) };
  }
  const recent = lastUsed && now.getTime() - timeOf(lastUsed.at) < lengthMs;
  const resetSinceReading = lastReset && lastUsed && timeOf(lastReset.resets_at) > timeOf(lastUsed.at);
  if (recent && !resetSinceReading) {
    return { ...base, state: 'ok', windowStart: null, nextAt: null, ...usage(lastUsed.used_pct) };
  }
  return { ...base, state: 'idle', windowStart: null, nextAt: null, ...usage(0, true) };
}

function billingStatus({ base, sub, quota, evs, now }) {
  const lastUsed = lastWith(evs, 'used_pct');
  if (sub.cancels_at && quota.id === PLAN_RENEWAL_QUOTA_ID) {
    const endsAt = parseDateOnly(sub.cancels_at);
    return { ...base, state: 'ending', windowStart: null, nextAt: endsAt, ...usage(lastUsed?.used_pct ?? null) };
  }
  const w = billingWindow(sub.started_on, quota.window.months, now);
  return { ...base, state: 'ok', windowStart: w.start, nextAt: w.next, ...usageInWindow(lastUsed, w.start) };
}

function expiryStatus({ base, quota, evs, now }) {
  const endsAt = parseDateOnly(quota.window.on);
  const lastUsed = lastWith(evs, 'used_pct');
  const state = now >= endsAt ? 'expired' : 'ok';
  return { ...base, state, windowStart: null, nextAt: endsAt, ...usage(lastUsed?.used_pct ?? null) };
}

function balanceStatus({ base, quota, evs, now }) {
  const lastBalance = lastWith(evs, 'balance');
  const endsAt = quota.window.expires_on ? parseDateOnly(quota.window.expires_on) : null;
  let state = lastBalance ? 'ok' : 'unknown';
  if (endsAt && now >= endsAt) state = 'expired';
  return {
    ...base, state, windowStart: null, nextAt: endsAt, ...usage(null),
    balance: lastBalance?.balance ?? null, unit: quota.window.unit,
  };
}

const STATUS_BY_TYPE = Object.freeze({
  fixed: fixedStatus,
  rolling: rollingStatus,
  billing_cycle: billingStatus,
  expiry: expiryStatus,
  balance: balanceStatus,
});

/**
 * Where one quota stands right now.
 * @returns {{ subscriptionId: string, quotaId: string, label: string, type: string,
 *   state: 'ok'|'idle'|'unknown'|'ending'|'ended'|'expired', windowStart: Date|null, nextAt: Date|null,
 *   usedPct: number|null, leftPct: number|null, assumed: boolean, balance: number|null,
 *   unit: string|null, lastReadingAt: Date|null }}
 */
export function quotaStatus(sub, quota, events, now) {
  const evs = events
    .filter((e) => e.subscription_id === sub.id && e.quota_id === quota.id)
    .sort((a, b) => timeOf(a.at) - timeOf(b.at));
  const latest = evs.at(-1);
  const base = {
    subscriptionId: sub.id, quotaId: quota.id, label: quota.label, type: quota.window.type,
    lastReadingAt: latest ? new Date(latest.at) : null, balance: null, unit: null,
  };
  if (sub.cancels_at && now >= parseDateOnly(sub.cancels_at)) {
    return { ...base, state: 'ended', windowStart: null, nextAt: parseDateOnly(sub.cancels_at), ...usage(null) };
  }
  const toStatus = STATUS_BY_TYPE[quota.window.type];
  if (!toStatus) return { ...base, state: 'unknown', windowStart: null, nextAt: null, ...usage(null) };
  const status = toStatus({ base, sub, quota, evs, now });
  return sub.cancels_at ? clampToCancel(status, parseDateOnly(sub.cancels_at)) : status;
}

/** A reset or renewal after the plan ends never happens: count down to the end instead. */
function clampToCancel(status, endsAt) {
  if (status.state !== 'ok' || !status.nextAt || status.nextAt <= endsAt) return status;
  return { ...status, state: 'ending', nextAt: endsAt };
}

function groupOf(status, now) {
  if (status.state === 'ended' || status.state === 'expired') return 'ended';
  if (status.state === 'unknown') return 'needsReading';
  if (!status.nextAt) return 'later';
  const msLeft = status.nextAt.getTime() - now.getTime();
  const worthUsing = (status.leftPct === null || status.leftPct >= MIN_LEFT_PCT) && status.balance !== 0;
  const isDeadline = status.type === 'expiry' || status.type === 'balance' || status.state === 'ending';
  if (isDeadline) return worthUsing && msLeft <= EXPIRY_WARN_DAYS * DAY_MS ? 'useSoon' : 'later';
  if (status.type === 'billing_cycle' && status.leftPct === null) return 'later';
  return worthUsing && msLeft <= USE_SOON_HOURS * HOUR_MS ? 'useSoon' : 'later';
}

/** Sort rows by their next reset or end, soonest first; rows with no date go last. */
export function byNextAt(a, b) {
  const ta = a.status.nextAt?.getTime() ?? Infinity;
  const tb = b.status.nextAt?.getTime() ?? Infinity;
  if (ta === tb) return 0;
  return ta < tb ? -1 : 1;
}

/**
 * Every quota of every active subscription, grouped for the home screen and
 * sorted soonest first. Archived email IDs and subscriptions are left out.
 * @returns {Record<'useSoon'|'needsReading'|'later'|'ended', Array<{ subscription: object, identity: object, status: object }>>}
 */
export function buildBoard(data, now) {
  const identities = new Map(data.identities.filter((i) => !i.archived_at).map((i) => [i.id, i]));
  const rows = data.subscriptions
    .filter((s) => !s.archived_at && identities.has(s.identity_id))
    .flatMap((s) => s.quotas.map((q) => ({
      subscription: s,
      identity: identities.get(s.identity_id),
      status: quotaStatus(s, q, data.events, now),
    })));
  const grouped = rows.map((row) => ({ ...row, group: groupOf(row.status, now) }));
  return Object.fromEntries(GROUPS.map((g) => [g, grouped.filter((r) => r.group === g).sort(byNextAt)]));
}

/**
 * The board as the screen shows it: one entry per plan, each with its limits, ordered so
 * the account to use next comes first. Pure: same data and time, same answer.
 */
import { buildBoard, byNextAt, GROUPS } from './engine.js';
import { PROVIDERS, findProvider, findPlan, PLAN_RENEWAL_QUOTA_ID } from './registry.js';

const PROVIDER_NAMES = new Set(PROVIDERS.map((p) => p.name.toLowerCase()));
/** Providers whose plan names already carry the brand ("Google AI Pro"). */
const SELF_NAMED = new Set(['gemini']);

const isRenewalRow = (row) => row.status.quotaId === PLAN_RENEWAL_QUOTA_ID;
const timeOrInfinity = (date) => date?.getTime() ?? Infinity;
const earliest = (rows) => [...rows].sort(byNextAt)[0] ?? null;

/**
 * The name people know the account by: its nickname, unless the nickname only repeats a
 * provider ("Claude"), which says nothing about whose account it is; else the email's name part.
 * @param {{ email?: string, label?: string }} identity @returns {string}
 */
export function accountName(identity) {
  const label = typeof identity.label === 'string' ? identity.label.trim() : '';
  if (label && !PROVIDER_NAMES.has(label.toLowerCase())) return label;
  const local = String(identity.email ?? '').split('@')[0];
  // Capitalised so it sits beside typed nicknames; only the first letter changes.
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : 'Account';
}

/** @param {{ provider: string, plan: string, label?: string }} sub @returns {string} 'Claude Pro' */
export function planName(sub) {
  const provider = findProvider(sub.provider);
  const plan = findPlan(sub.provider, sub.plan);
  if (!provider || !plan || provider.id === 'other') return sub.label || 'Plan';
  return SELF_NAMED.has(provider.id) ? plan.name : `${provider.name} ${plan.name}`;
}

function latestReading(rows) {
  const times = rows.map((r) => r.status.lastReadingAt?.getTime()).filter((t) => t !== undefined);
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

/** One plan, from its rows on the board. */
function toAccount(subscription, identity, rows) {
  const limits = rows.filter((r) => !isRenewalRow(r));
  const urgent = earliest(rows.filter((r) => r.group === 'useSoon'));
  return Object.freeze({
    id: subscription.id,
    name: accountName(identity),
    email: identity.email,
    plan: planName(subscription),
    subscription,
    identity,
    limits,
    renewal: rows.find(isRenewalRow) ?? null,
    urgent,
    next: earliest(limits.filter((r) => r.status.nextAt && r.group !== 'ended')),
    lastReadingAt: latestReading(rows),
    ended: rows.every((r) => r.group === 'ended'),
  });
}

/** Use soon first (soonest reset first), then by next reset, then plans still waiting for their first reading. */
function compareAccounts(a, b) {
  const rank = (x) => (x.urgent ? 0 : x.lastReadingAt ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const ta = timeOrInfinity((a.urgent ?? a.next)?.status.nextAt);
  const tb = timeOrInfinity((b.urgent ?? b.next)?.status.nextAt);
  return ta - tb;
}

/** Rows in the order the plan lists its limits (5-hour before weekly). */
const inQuotaOrder = (subscription) => (a, b) => subscription.quotas.findIndex((q) => q.id === a.status.quotaId)
  - subscription.quotas.findIndex((q) => q.id === b.status.quotaId);

/**
 * @param {{ identities: object[], subscriptions: object[], events: object[] }} data @param {Date} now
 * @returns {{ accounts: object[], ended: object[], lead: { account: object, limit: object }|null,
 *   next: { account: object, limit: object }|null }}
 *   lead: the account to use next and its limit that resets soonest while still unused.
 *   next: when there is no lead, the next limit to reset anywhere on the board.
 */
export function buildAccounts(data, now) {
  const board = buildBoard(data, now);
  const rows = GROUPS.flatMap((group) => board[group]);
  const subs = [...new Map(rows.map((r) => [r.subscription.id, r])).values()];
  const all = subs.map(({ subscription, identity }) => toAccount(subscription, identity,
    rows.filter((r) => r.subscription.id === subscription.id).sort(inQuotaOrder(subscription))));
  const accounts = all.filter((a) => !a.ended).sort(compareAccounts);
  const first = accounts[0];
  const lead = first?.urgent ? { account: first, limit: first.urgent } : null;
  const soonest = accounts.filter((a) => a.next).sort((a, b) => byNextAt(a.next, b.next))[0];
  return {
    accounts,
    ended: all.filter((a) => a.ended),
    lead,
    next: lead || !soonest ? null : { account: soonest, limit: soonest.next },
  };
}

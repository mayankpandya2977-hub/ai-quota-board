/** Words for where one limit stands, shared by the board, Up next and the detail sheet. Pure. */
import { formatCountdown, formatWhen } from './format.js';
import { DAY_MS } from './dates.js';

export const DATE_ONLY_TYPES = new Set(['billing_cycle', 'expiry', 'balance']);
const WEEK_DAYS = 7;

export const isOver = (s) => s.state === 'ended' || s.state === 'expired';
export const pct = (value) => `${Math.round(value)}%`;
/** @param {string} text @returns {string} the text with a capital first letter */
export const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** @returns {'ends'|'expires'|'resets'} */
export function verbFor(s) {
  if (s.state === 'ending') return 'ends';
  if (s.type === 'expiry' || s.type === 'balance') return 'expires';
  return 'resets';
}

export const countdown = (s, now) => formatCountdown(s.nextAt.getTime() - now.getTime());

/** The number beside a limit: '72%', '12 credits', 'ended' or '—'. */
export function valueText(s) {
  if (s.type === 'balance') return s.balance === null ? '—' : `${s.balance} ${s.unit}`;
  if (isOver(s)) return 'ended';
  return s.leftPct === null ? '—' : pct(s.leftPct);
}

/** The line under a limit: 'resets in 2h 10m', 'full · starts when used', 'no reading yet'. */
export function metaText(s, now) {
  if (isOver(s)) return 'ended';
  if (s.state === 'idle') return 'full · starts when used';
  const when = s.nextAt ? `${verbFor(s)} in ${countdown(s, now)}` : null;
  if (s.leftPct === null && s.type !== 'balance') return ['no reading yet', when].filter(Boolean).join(' · ');
  return when ?? 'reset time not read yet';
}

/** The exact moment: 'resets Today 4:10 PM', 'resets Wed 6:54 PM', or null when it is not known. */
export function exactText(s, now) {
  if (!s.nextAt) return null;
  if (DATE_ONLY_TYPES.has(s.type)) return `${verbFor(s)} ${formatWhen(s.nextAt, now, { dateOnly: true })}`;
  const { day, time } = dayAndTime(s.nextAt, now);
  return `${verbFor(s)} ${day} ${time}`;
}

const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/**
 * For the Up next timeline: a day word and a clock time.
 * @param {Date} date @param {Date} now @returns {{ day: string, time: string }} { day: 'Today', time: '16:10' }
 */
export function dayAndTime(date, now) {
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
  const days = Math.round((midnight(date) - midnight(now)) / DAY_MS);
  if (days === 0) return { day: 'Today', time };
  if (days === 1) return { day: 'Tomorrow', time };
  const options = days > 0 && days < WEEK_DAYS ? { weekday: 'short' } : { day: 'numeric', month: 'short' };
  return { day: new Intl.DateTimeFormat(undefined, options).format(date), time };
}

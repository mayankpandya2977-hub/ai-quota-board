/** Text for people: countdowns, dates, window descriptions. Pure functions. */
import { HOUR_MS, DAY_MS, toDateOnly, parseDateOnly } from './dates.js';

const MINUTE_MS = 60 * 1000;

/** @param {number} ms time left @returns {string} '35m', '20h 05m' or '3d 4h' */
export function formatCountdown(ms) {
  if (ms <= 0) return 'now';
  const totalMinutes = Math.ceil(ms / MINUTE_MS);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 48) return `${totalHours}h ${String(totalMinutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(totalHours / 24)}d ${totalHours % 24}h`;
}

/** @param {Date} date @param {Date} now @returns {string} 'just now', '5m ago', '3h ago', '4d ago' */
export function formatAgo(date, now) {
  const ms = now.getTime() - date.getTime();
  if (ms < MINUTE_MS) return 'just now';
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)}m ago`;
  if (ms < 2 * DAY_MS) return `${Math.floor(ms / HOUR_MS)}h ago`;
  return `${Math.floor(ms / DAY_MS)}d ago`;
}

/**
 * @param {Date} date @param {Date} now @param {{ dateOnly?: boolean }} [options]
 * @returns {string} 'Today 14:00', 'Tomorrow 09:30', 'Thu 17 Dec, 10:00' or 'Thu 17 Dec'
 */
export function formatWhen(date, now, { dateOnly = false } = {}) {
  const yearPart = date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' };
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...yearPart }).format(date);
  if (dateOnly) return day;
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date);
  const target = toDateOnly(date);
  if (target === toDateOnly(now)) return `Today ${time}`;
  if (target === toDateOnly(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return `Tomorrow ${time}`;
  return `${day}, ${time}`;
}

/** @param {string} dateOnly 'YYYY-MM-DD' @returns {string} 'Tue 3 Nov 2026' style */
export function formatDate(dateOnly) {
  return formatWhen(parseDateOnly(dateOnly), new Date(0), { dateOnly: true });
}

/** @param {Date} date @returns {string} value for an <input type="datetime-local"> */
export function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${toDateOnly(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const every = (hours) => {
  if (hours === 24) return 'every day';
  if (hours === 168) return 'every week';
  return `every ${hours}h`;
};

/** @param {{ type: string }} window @returns {string} plain-English description of a limit window */
export function describeWindow(window) {
  switch (window.type) {
    case 'rolling': return `starts on first use, lasts ${window.hours}h`;
    case 'fixed': return `resets ${every(window.hours)}`;
    case 'billing_cycle': return window.months === 12 ? 'yearly' : window.months === 1 ? 'monthly' : `every ${window.months} months`;
    case 'expiry': return `ends ${formatDate(window.on)}`;
    case 'balance': return window.expires_on ? `${window.unit} balance, expires ${formatDate(window.expires_on)}` : `${window.unit} balance`;
    default: return 'unknown type';
  }
}

/**
 * Date helpers shared by the engine and the model.
 * A date-only string ('YYYY-MM-DD') always means local midnight on that day.
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** @param {unknown} value @returns {boolean} true for a real calendar date such as '2026-02-28' */
export function isDateOnly(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_ONLY.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** @param {unknown} value @returns {boolean} true for a full ISO time with a zone, e.g. '2026-12-16T10:15:00.000Z' */
export function isIsoDateTime(value) {
  return typeof value === 'string' && ISO_DATETIME.test(value) && !Number.isNaN(Date.parse(value));
}

/** @param {string} value 'YYYY-MM-DD' @returns {Date} local midnight */
export function parseDateOnly(value) {
  if (!isDateOnly(value)) throw new RangeError(`Not a YYYY-MM-DD date: ${value}`);
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** @param {Date} date @returns {string} the local calendar date as 'YYYY-MM-DD' */
export function toDateOnly(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Add whole months, keeping the time of day. A day that doesn't exist in the
 * target month becomes that month's last day (Jan 31 + 1 month = Feb 28).
 * @param {Date} date @param {number} months @returns {Date}
 */
export function addMonthsClamped(date, months) {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(
    year, month, Math.min(date.getDate(), lastDay),
    date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds(),
  );
}

/**
 * "Up next": the next resets across every account, soonest first. Pure: same accounts and
 * time, same list. Each item keeps its limit's place in its account, so its dot can wear
 * the same colour as that limit's ring.
 */

const OVER = new Set(['ended', 'expired']);
export const UP_NEXT_MAX = 5;

/**
 * @param {Array<{ limits: Array<{ status: { state: string, nextAt: Date|null } }> }>} accounts
 * @param {Date} now @param {number} [max]
 * @returns {Array<{ account: object, limit: object, index: number, at: Date }>}
 */
export function upNext(accounts, now, max = UP_NEXT_MAX) {
  return accounts
    .flatMap((account) => account.limits.map((limit, index) => ({ account, limit, index, at: limit.status.nextAt })))
    .filter((item) => item.at && !OVER.has(item.limit.status.state) && item.at.getTime() > now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, max);
}

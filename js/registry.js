/**
 * Plan templates. A starting point, not the truth: providers change limits often.
 * Each subscription copies its template's quotas when created, so you can edit
 * them later without touching anyone else's data.
 */

/** The quota that stands for the plan itself renewing. Cancelling a plan ends this one. */
export const PLAN_RENEWAL_QUOTA_ID = 'billing';

const quota = (id, label, window) => Object.freeze({ id, label, window: Object.freeze(window) });
const plan = (id, name, quotas) => Object.freeze({ id, name, quotas: Object.freeze(quotas) });
const provider = (id, name, hint, plans) => Object.freeze({ id, name, hint, plans: Object.freeze(plans) });

const RENEWAL = quota(PLAN_RENEWAL_QUOTA_ID, 'Plan renews', { type: 'billing_cycle', months: 1 });
const SESSION_5H = quota('session', '5-hour session', { type: 'rolling', hours: 5 });
const WEEKLY = quota('weekly', 'Weekly limit', { type: 'fixed', hours: 168 });
const CODEX_5H = quota('codex_session', 'Codex 5-hour limit', { type: 'rolling', hours: 5 });
const CODEX_WEEKLY = quota('codex_weekly', 'Codex weekly limit', { type: 'fixed', hours: 168 });
const DAILY = quota('daily', 'Daily limits', { type: 'fixed', hours: 24 });
const AI_CREDITS = quota('ai_credits', 'Monthly AI credits', { type: 'billing_cycle', months: 1 });

export const PROVIDERS = Object.freeze([
  provider('claude', 'Claude', 'On claude.ai, Settings → Usage shows % used and when each limit resets.', [
    plan('pro', 'Pro', [SESSION_5H, WEEKLY, RENEWAL]),
    plan('max5', 'Max 5x', [SESSION_5H, WEEKLY, RENEWAL]),
    plan('max20', 'Max 20x', [SESSION_5H, WEEKLY, RENEWAL]),
  ]),
  provider('chatgpt', 'ChatGPT', 'Look for Usage in Codex settings. Chat limits show a reset time when you hit them.', [
    plan('plus', 'Plus', [CODEX_5H, CODEX_WEEKLY, RENEWAL]),
    plan('pro', 'Pro', [CODEX_5H, CODEX_WEEKLY, RENEWAL]),
  ]),
  provider('gemini', 'Gemini', 'Gemini tells you when a limit resets once you hit it. Credits are on your Google AI plan page.', [
    plan('ai_pro', 'Google AI Pro', [DAILY, AI_CREDITS, RENEWAL]),
    plan('ai_ultra', 'Google AI Ultra', [DAILY, AI_CREDITS, RENEWAL]),
  ]),
  provider('other', 'Other', 'Save it, then add its limits under Manage.', [
    plan('custom', 'Custom', [RENEWAL]),
  ]),
]);

/** @param {string} id @returns {object|null} */
export const findProvider = (id) => PROVIDERS.find((p) => p.id === id) ?? null;

/** @param {string} providerId @param {string} planId @returns {object|null} */
export const findPlan = (providerId, planId) => findProvider(providerId)?.plans.find((p) => p.id === planId) ?? null;

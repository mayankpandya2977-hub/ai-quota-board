/**
 * Records and their rules. Every function returns a new object; nothing is changed in place.
 *
 *   identity      one email ID           data/identities/<id>.json
 *   subscription  one plan on one email  data/subscriptions/<id>.json  (holds its quotas)
 *   event         one reading            data/events/YYYY/MM/<time>-<id>.json  (never edited)
 */
import { isDateOnly, isIsoDateTime, toDateOnly } from './dates.js';
import { findProvider, findPlan, PLAN_RENEWAL_QUOTA_ID } from './registry.js';

export const WINDOW_TYPES = Object.freeze(['rolling', 'fixed', 'billing_cycle', 'expiry', 'balance']);
export const ENTITY_KINDS = Object.freeze(['identities', 'subscriptions']);
export const EVENT_SOURCES = Object.freeze(['manual', 'screenshot', 'email', 'agent', 'api', 'extension']);

const ID_LENGTH = 10;
const MAX_HOURS = 24 * 366;
const MAX_QUOTAS = 20;
const MAX = Object.freeze({ label: 60, subscriptionLabel: 80, note: 200, unit: 10, email: 254, name: 40 });
const ID = /^[a-z0-9]{1,40}$/;
const QUOTA_ID = /^[a-z0-9_]{1,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ValidationError extends Error {
  /** @param {string[]} errors */
  constructor(errors) {
    super(errors.join(' '));
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

/** @returns {string} 10 random lowercase letters and digits */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID.test(v);
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isOptional = (v, check) => v === undefined || check(v);
const isPresent = (v) => v !== undefined && v !== null && v !== '';
const isNumberIn = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function assertValid(record, validate) {
  const errors = validate(record);
  if (errors.length > 0) throw new ValidationError(errors);
  return record;
}

function validateWindow(w) {
  if (!isObject(w) || !WINDOW_TYPES.includes(w.type)) return ['Unknown limit type.'];
  const errors = [];
  if (w.type === 'rolling' || w.type === 'fixed') {
    if (!(isNumberIn(w.hours, 0, MAX_HOURS) && w.hours > 0)) errors.push(`Hours must be above 0 and at most ${MAX_HOURS}.`);
    if (w.type === 'fixed' && !isOptional(w.anchor, isIsoDateTime)) errors.push('Reset time is not a valid time.');
  }
  if (w.type === 'billing_cycle' && !(Number.isInteger(w.months) && w.months >= 1 && w.months <= 12)) {
    errors.push('Billing period must be 1 to 12 months.');
  }
  if (w.type === 'expiry' && !isDateOnly(w.on)) errors.push('Expiry date must be a real date.');
  if (w.type === 'balance') {
    if (!isText(w.unit, MAX.unit)) errors.push(`Unit must be 1 to ${MAX.unit} characters.`);
    if (!isOptional(w.expires_on, isDateOnly)) errors.push('Balance expiry must be a real date.');
  }
  return errors;
}

/** @param {unknown} q @returns {string[]} problems, empty when valid */
export function validateQuota(q) {
  if (!isObject(q)) return ['Limit is not an object.'];
  const errors = [];
  if (typeof q.id !== 'string' || !QUOTA_ID.test(q.id)) errors.push('Limit id is missing or has odd characters.');
  if (!isText(q.label, MAX.label)) errors.push(`Limit name must be 1 to ${MAX.label} characters.`);
  return [...errors, ...validateWindow(q.window)];
}

/** @param {unknown} x @returns {string[]} */
export function validateIdentity(x) {
  if (!isObject(x)) return ['Record is not an object.'];
  const errors = [];
  if (!isId(x.id)) errors.push('Missing or bad id.');
  if (typeof x.email !== 'string' || x.email.length > MAX.email || !EMAIL.test(x.email)) errors.push('Email address is not valid.');
  if (!isOptional(x.label, (v) => typeof v === 'string' && v.length <= MAX.label)) errors.push(`Label must be ${MAX.label} characters or fewer.`);
  if (!isOptional(x.created_at, isIsoDateTime)) errors.push('created_at is not a valid time.');
  if (!isOptional(x.archived_at, isIsoDateTime)) errors.push('archived_at is not a valid time.');
  return errors;
}

/** @param {unknown} s @returns {string[]} */
export function validateSubscription(s) {
  if (!isObject(s)) return ['Record is not an object.'];
  const errors = [];
  if (!isId(s.id)) errors.push('Missing or bad id.');
  if (!isId(s.identity_id)) errors.push('Missing or bad email ID link.');
  if (!isText(s.provider, MAX.name) || !isText(s.plan, MAX.name)) errors.push('Provider and plan are required.');
  if (!isText(s.label, MAX.subscriptionLabel)) errors.push(`Name must be 1 to ${MAX.subscriptionLabel} characters.`);
  if (!isDateOnly(s.started_on)) errors.push('Start date must be a real date.');
  for (const field of ['cancels_at', 'ended_on']) {
    if (!isOptional(s[field], isDateOnly)) errors.push(`${field} must be a real date.`);
  }
  for (const field of ['created_at', 'archived_at']) {
    if (!isOptional(s[field], isIsoDateTime)) errors.push(`${field} is not a valid time.`);
  }
  if (s.retired_quota_ids !== undefined && !(Array.isArray(s.retired_quota_ids) && s.retired_quota_ids.every((id) => typeof id === 'string' && id.length <= 100))) {
    errors.push('Removed limit ids must be a list of text.');
  }
  if (!Array.isArray(s.quotas) || s.quotas.length > MAX_QUOTAS) return [...errors, `Limits must be a list of at most ${MAX_QUOTAS}.`];
  const ids = s.quotas.map((q) => q?.id);
  if (new Set(ids).size !== ids.length) errors.push('Two limits share the same id.');
  return [...errors, ...s.quotas.flatMap(validateQuota)];
}

/** @param {unknown} e @returns {string[]} */
export function validateEvent(e) {
  if (!isObject(e)) return ['Record is not an object.'];
  const errors = [];
  if (!isId(e.id)) errors.push('Missing or bad id.');
  if (!isIsoDateTime(e.at)) errors.push('Reading time is not valid.');
  if (!isId(e.subscription_id)) errors.push('Missing subscription link.');
  if (typeof e.quota_id !== 'string' || !QUOTA_ID.test(e.quota_id)) errors.push('Missing limit link.');
  if (!EVENT_SOURCES.includes(e.source)) errors.push('Unknown reading source.');
  if (!isOptional(e.used_pct, (v) => isNumberIn(v, 0, 100))) errors.push('Used % must be 0 to 100.');
  if (!isOptional(e.resets_at, isIsoDateTime)) errors.push('Reset time is not valid.');
  if (!isOptional(e.balance, (v) => isNumberIn(v, -1e9, 1e9))) errors.push('Balance must be a number.');
  if (!isOptional(e.note, (v) => typeof v === 'string' && v.length <= MAX.note)) errors.push(`Note must be ${MAX.note} characters or fewer.`);
  if (![e.used_pct, e.resets_at, e.balance].some(isPresent)) errors.push('Enter at least a used %, a reset time or a balance.');
  return errors;
}

/** @param {{ email: string, label?: string, now: Date }} input */
export function createIdentity({ email, label, now }) {
  const cleanLabel = typeof label === 'string' ? label.trim() : '';
  return assertValid({
    id: newId(),
    email: String(email ?? '').trim().toLowerCase(),
    ...(cleanLabel ? { label: cleanLabel } : {}),
    created_at: now.toISOString(),
  }, validateIdentity);
}

/**
 * A subscription with its own copy of the plan template's limits.
 * @param {{ identityId: string, providerId: string, planId: string, startedOn: string,
 *   billingMonths?: number, label?: string, now: Date }} input
 */
export function createSubscription({ identityId, providerId, planId, startedOn, billingMonths = 1, label, now }) {
  const provider = findProvider(providerId);
  const template = findPlan(providerId, planId);
  if (!provider || !template) throw new ValidationError([`Unknown plan: ${providerId}/${planId}.`]);
  const quotas = structuredClone(template.quotas).map((q) => (q.id === PLAN_RENEWAL_QUOTA_ID
    ? { ...q, window: { ...q.window, months: Number(billingMonths) } }
    : q));
  const cleanLabel = typeof label === 'string' ? label.trim() : '';
  return assertValid({
    id: newId(),
    identity_id: identityId,
    provider: provider.id,
    plan: template.id,
    label: cleanLabel || `${provider.name} ${template.name}`,
    started_on: startedOn,
    created_at: now.toISOString(),
    quotas,
  }, validateSubscription);
}

/**
 * One reading. Only the fields you filled in are kept.
 * @param {{ subscriptionId: string, quotaId: string, usedPct?: number, resetsAt?: string,
 *   balance?: number, note?: string, source?: string, now: Date }} input
 */
export function createEvent({ subscriptionId, quotaId, usedPct, resetsAt, balance, note, source = 'manual', now }) {
  return assertValid({
    id: newId(),
    at: now.toISOString(),
    subscription_id: subscriptionId,
    quota_id: quotaId,
    source,
    ...(isPresent(usedPct) ? { used_pct: Number(usedPct) } : {}),
    ...(isPresent(resetsAt) ? { resets_at: resetsAt } : {}),
    ...(isPresent(balance) ? { balance: Number(balance) } : {}),
    ...(isPresent(note) ? { note: String(note).trim() } : {}),
  }, validateEvent);
}

/** @template T @param {T} entity @param {Date} now @returns {T} a copy marked archived */
export function archiveEntity(entity, now) {
  return { ...entity, archived_at: now.toISOString() };
}

/** Close the old subscription and open a new one on the same email and provider. */
export function changePlan(oldSub, planId, now) {
  const billingMonths = oldSub.quotas.find((q) => q.id === PLAN_RENEWAL_QUOTA_ID)?.window.months ?? 1;
  const today = toDateOnly(now);
  return {
    archived: { ...archiveEntity(oldSub, now), ended_on: today },
    created: createSubscription({
      identityId: oldSub.identity_id, providerId: oldSub.provider, planId, startedOn: today, billingMonths, now,
    }),
  };
}

/** @param {object} sub @param {string|null} date 'YYYY-MM-DD', or null to undo */
export function setCancelDate(sub, date) {
  const { cancels_at: _dropped, ...rest } = sub;
  return assertValid(date ? { ...rest, cancels_at: date } : rest, validateSubscription);
}

const slug = (text) => String(text ?? '').toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);

function buildWindow({ type, hours, months, on, unit, anchor, expiresOn }) {
  if (type === 'rolling') return { type, hours: Number(hours) };
  if (type === 'fixed') return { type, hours: Number(hours), ...(isPresent(anchor) ? { anchor } : {}) };
  if (type === 'billing_cycle') return { type, months: Number(months) };
  if (type === 'expiry') return { type, on };
  if (type === 'balance') return { type, unit: String(unit ?? '').trim(), ...(isPresent(expiresOn) ? { expires_on: expiresOn } : {}) };
  return { type };
}

/** Add a limit the template didn't have. Its id comes from the name and is kept unique. */
export function addQuota(sub, input) {
  const base = slug(input.label) || 'limit';
  const taken = new Set([...sub.quotas.map((q) => q.id), ...(sub.retired_quota_ids ?? [])]);
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
  const quota = assertValid({ id, label: String(input.label ?? '').trim(), window: buildWindow(input) }, validateQuota);
  return assertValid({ ...sub, quotas: [...sub.quotas, quota] }, validateSubscription);
}

/** @param {object} sub @param {string} quotaId */
export function removeQuota(sub, quotaId) {
  const retired = [...new Set([...(sub.retired_quota_ids ?? []), quotaId])];
  return { ...sub, quotas: sub.quotas.filter((q) => q.id !== quotaId), retired_quota_ids: retired };
}

/** @param {'identities'|'subscriptions'} kind */
export function entityPath(kind, entity, root = 'data') {
  if (!ENTITY_KINDS.includes(kind)) throw new ValidationError([`Unknown record kind: ${kind}.`]);
  if (!isId(entity.id)) throw new ValidationError(['Missing or bad id.']);
  return `${root}/${kind}/${entity.id}.json`;
}

/** One file per reading, so two people saving at once never touch the same file. */
export function eventPath(event, root = 'data') {
  if (!isId(event.id)) throw new ValidationError(['Missing or bad id.']);
  const iso = new Date(event.at).toISOString();
  const stamp = `${iso.slice(0, 19).replace(/[-:]/g, '')}Z`;
  return `${root}/events/${iso.slice(0, 4)}/${iso.slice(5, 7)}/${stamp}-${event.id}.json`;
}

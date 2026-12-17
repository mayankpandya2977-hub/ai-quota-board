/** Pop-up forms: log a reading, add a limit, change plan. Errors show inside the dialog. */
import { h, field, icon } from './dom.js';
import { HOUR_MS } from './dates.js';
import { findProvider } from './registry.js';

const MINUTE_MS = 60 * 1000;
const blankToUndefined = (v) => (v === null || String(v).trim() === '' ? undefined : String(v).trim());

function localInputToIso(value, what) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${what} is not a valid date and time.`);
  return date.toISOString();
}

let dialogCount = 0;

function openFormDialog({ title, intro, body, submitLabel, onSubmit }) {
  dialogCount += 1;
  const titleId = `dialog-title-${dialogCount}`;
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn' }, submitLabel);
  const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': titleId });
  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      submit.disabled = true;
      error.hidden = true;
      try {
        await onSubmit(new FormData(form));
        dialog.close();
      } catch (err) {
        error.textContent = err instanceof Error ? err.message : 'Something went wrong.';
        error.hidden = false;
      } finally {
        submit.disabled = false;
      }
    },
  },
  h('header', { class: 'sheet-head' },
    h('h2', { id: titleId }, title),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('close'))),
  intro && h('p', { class: 'muted' }, intro),
  body,
  error,
  h('div', { class: 'btn-row end' },
    h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dialog.close() }, 'Cancel'),
    submit));
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function resetFields() {
  return h('fieldset', { class: 'reset-fields' },
    h('legend', null, 'When does it reset? (copy from the usage page)'),
    field('Resets at', h('input', { type: 'datetime-local', name: 'resetsAt' })),
    h('div', { class: 'in-row' },
      h('span', null, 'or resets in'),
      h('input', { type: 'number', name: 'inH', min: 0, max: 8784, inputmode: 'numeric', 'aria-label': 'Hours until reset', placeholder: '0' }),
      h('span', null, 'h'),
      h('input', { type: 'number', name: 'inM', min: 0, max: 59, inputmode: 'numeric', 'aria-label': 'Minutes until reset', placeholder: '0' }),
      h('span', null, 'm')));
}

function readResetsAt(fd, now) {
  const hours = Number(fd.get('inH') || 0);
  const minutes = Number(fd.get('inM') || 0);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0) {
    throw new Error('Hours and minutes must be zero or more.');
  }
  if (hours > 0 || minutes > 0) return new Date(now.getTime() + hours * HOUR_MS + minutes * MINUTE_MS).toISOString();
  return localInputToIso(fd.get('resetsAt'), 'Reset time');
}

/** @param {{ subscription: object, quota: object, identity: object, onSave: (input: object) => Promise<void> }} input */
export function openLogDialog({ subscription, quota, identity, onSave }) {
  const type = quota.window.type;
  const timed = type === 'fixed' || type === 'rolling';
  const body = [
    type === 'balance'
      ? field(`Balance left (${quota.window.unit})`, h('input', { type: 'number', name: 'balance', step: 'any', inputmode: 'decimal', required: true, autofocus: true }))
      : field('Used %', h('input', { type: 'number', name: 'used', min: 0, max: 100, step: 'any', inputmode: 'decimal', placeholder: 'e.g. 40', autofocus: true }),
        'The % used shown on the usage page. Leave empty if it only shows a reset time.'),
    timed && resetFields(),
    field('Note (optional)', h('input', { name: 'note', maxlength: 200 })),
  ];
  return openFormDialog({
    title: `${subscription.label} · ${quota.label}`,
    intro: [identity.label || identity.email, findProvider(subscription.provider)?.hint].filter(Boolean).join(' — '),
    body,
    submitLabel: 'Save reading',
    onSubmit: async (fd) => {
      const now = new Date();
      await onSave({
        usedPct: blankToUndefined(fd.get('used')),
        balance: blankToUndefined(fd.get('balance')),
        resetsAt: timed ? readResetsAt(fd, now) : undefined,
        note: blankToUndefined(fd.get('note')),
        now,
      });
    },
  });
}

const LIMIT_TYPES = Object.freeze([
  ['fixed', 'Resets on a schedule (daily, weekly)'],
  ['rolling', 'Starts on first use (like a 5-hour session)'],
  ['billing_cycle', 'Renews with the plan (monthly credits)'],
  ['expiry', 'Ends on a date (trial, promo)'],
  ['balance', 'A balance that runs down (credits)'],
]);
const FIELDS_BY_TYPE = Object.freeze({
  fixed: ['hours', 'anchor'], rolling: ['hours'], billing_cycle: ['months'], expiry: ['on'], balance: ['unit', 'expiresOn'],
});

/** @param {{ subscription: object, onSave: (input: object) => Promise<void> }} input */
export function openAddQuotaDialog({ subscription, onSave }) {
  const typeSelect = h('select', { name: 'type' }, LIMIT_TYPES.map(([value, label]) => h('option', { value }, label)));
  const groups = {
    hours: field('Length in hours', h('input', { type: 'number', name: 'hours', min: 0.25, step: 'any', value: 24 }), '24 = daily, 168 = weekly, 5 = a 5-hour session'),
    anchor: field('Next reset (optional)', h('input', { type: 'datetime-local', name: 'anchor' }), 'Or leave empty and log a reading later.'),
    months: field('Every how many months', h('input', { type: 'number', name: 'months', min: 1, max: 12, value: 1 })),
    on: field('Ends on', h('input', { type: 'date', name: 'on' })),
    unit: field('Unit', h('input', { name: 'unit', maxlength: 10, value: 'USD' })),
    expiresOn: field('Expires on (optional)', h('input', { type: 'date', name: 'expiresOn' })),
  };
  const sync = () => {
    for (const [key, el] of Object.entries(groups)) el.hidden = !FIELDS_BY_TYPE[typeSelect.value].includes(key);
  };
  typeSelect.addEventListener('change', sync);
  sync();
  return openFormDialog({
    title: `Add a limit to ${subscription.label}`,
    body: [field('Name', h('input', { name: 'label', required: true, maxlength: 60, placeholder: 'e.g. Deep research', autofocus: true })), field('Type', typeSelect), Object.values(groups)],
    submitLabel: 'Add limit',
    onSubmit: async (fd) => {
      const type = fd.get('type');
      await onSave({
        label: fd.get('label'), type,
        hours: fd.get('hours'), months: fd.get('months'), on: fd.get('on'), unit: fd.get('unit'),
        anchor: type === 'fixed' ? localInputToIso(fd.get('anchor'), 'Next reset') : undefined,
        expiresOn: blankToUndefined(fd.get('expiresOn')),
      });
    },
  });
}

/** @param {{ subscription: object, onSave: (planId: string) => Promise<void> }} input */
export function openChangePlanDialog({ subscription, onSave }) {
  const provider = findProvider(subscription.provider);
  const plans = provider?.plans ?? [];
  return openFormDialog({
    title: `Change plan: ${subscription.label}`,
    intro: 'The current plan is archived and kept in history. The new plan starts today with its own limits.',
    body: field('New plan', h('select', { name: 'plan', value: subscription.plan }, plans.map((p) => h('option', { value: p.id }, `${provider.name} ${p.name}`)))),
    submitLabel: 'Change plan',
    onSubmit: async (fd) => {
      const planId = fd.get('plan');
      if (planId === subscription.plan) throw new Error('Pick a different plan, or press Cancel.');
      await onSave(planId);
    },
  });
}

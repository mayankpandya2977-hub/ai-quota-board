/** The "Accounts" screen: each email ID, the plans on it, and their limits. */
import { h, field, icon } from './dom.js';
import { toDateOnly } from './dates.js';
import { formatDate, describeWindow } from './format.js';
import { PROVIDERS, findProvider, PLAN_RENEWAL_QUOTA_ID } from './registry.js';

const identityName = (i) => (i.label ? `${i.label} (${i.email})` : i.email);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function adder(summary, open, form) {
  return h('details', { class: 'adder', open }, h('summary', null, icon('plus'), summary), form);
}

function addIdentityForm(actions, open) {
  const form = h('form', {
    class: 'form-grid',
    onsubmit: async (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      await actions.addIdentity({ email: fd.get('email'), label: fd.get('label') });
    },
  },
  field('Email', h('input', { type: 'email', name: 'email', required: true, autocomplete: 'off', placeholder: 'you@gmail.com' })),
  field('Label (optional)', h('input', { name: 'label', maxlength: 60, placeholder: 'Work, Personal, Team seat 1…' })),
  h('div', { class: 'span-all btn-row' }, h('button', { type: 'submit', class: 'btn' }, 'Add email ID')));
  return adder('Add an email ID', open, form);
}

function addSubscriptionForm(identities, now, actions, open) {
  if (identities.length === 0) return null;
  const providerSelect = h('select', { name: 'provider' }, PROVIDERS.map((p) => h('option', { value: p.id }, p.name)));
  const planSelect = h('select', { name: 'plan' });
  const hint = h('small', { class: 'hint' });
  const syncPlans = () => {
    const provider = findProvider(providerSelect.value);
    planSelect.replaceChildren(...provider.plans.map((p) => h('option', { value: p.id }, p.name)));
    hint.textContent = provider.hint;
  };
  providerSelect.addEventListener('change', syncPlans);
  syncPlans();

  const form = h('form', {
    class: 'form-grid',
    onsubmit: async (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      await actions.addSubscription({
        identityId: fd.get('identity'), providerId: fd.get('provider'), planId: fd.get('plan'),
        startedOn: fd.get('started'), billingMonths: Number(fd.get('billing')), label: fd.get('label'),
      });
    },
  },
  field('Email ID', h('select', { name: 'identity', required: true }, identities.map((i) => h('option', { value: i.id }, identityName(i))))),
  field('Provider', providerSelect, hint),
  field('Plan', planSelect),
  field('Started or renews on', h('input', { type: 'date', name: 'started', required: true, value: toDateOnly(now) }),
    'Your billing day. Renewals are counted from it.'),
  field('Billed', h('select', { name: 'billing' }, h('option', { value: '1' }, 'Monthly'), h('option', { value: '12' }, 'Yearly'))),
  field('Name (optional)', h('input', { name: 'label', maxlength: 80, placeholder: 'e.g. Perplexity Pro' })),
  h('div', { class: 'span-all btn-row' },
    h('button', { type: 'submit', class: 'btn' }, 'Add subscription'),
    h('small', { class: 'hint' }, 'Limits come from a template. Check them against your account.')));
  return adder('Add a subscription', open, form);
}

function limitRow(sub, quota, actions) {
  return h('li', { class: 'limit' },
    h('span', null, h('span', { class: 'limit-name' }, quota.label), ' ', h('span', { class: 'muted' }, describeWindow(quota.window))),
    h('button', {
      type: 'button', class: 'icon-btn', 'aria-label': `Remove the limit ${quota.label}`, title: 'Remove',
      onclick: () => actions.removeQuota(sub, quota),
    }, icon('close')));
}

function subscriptionBlock(sub, actions) {
  const renewal = sub.quotas.find((q) => q.id === PLAN_RENEWAL_QUOTA_ID);
  const cancelInput = h('input', { type: 'date', name: 'cancel', value: sub.cancels_at ?? '', 'aria-label': `Last day of ${sub.label}` });
  const facts = [
    `Started ${formatDate(sub.started_on)}`,
    renewal && `billed ${describeWindow(renewal.window)}`,
    sub.cancels_at && `ends ${formatDate(sub.cancels_at)}`,
  ].filter(Boolean).join(' · ');
  return h('article', { class: 'sub', 'aria-label': sub.label },
    h('h3', null, sub.label),
    h('p', { class: 'muted' }, facts),
    h('ul', { class: 'limits' }, sub.quotas.map((q) => limitRow(sub, q, actions))),
    h('div', { class: 'sub-actions' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.openAddQuota(sub) }, 'Add limit'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.openChangePlan(sub) }, 'Change plan'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.archiveSubscription(sub) }, 'Archive')),
    h('form', {
      class: 'cancel-form',
      onsubmit: (event) => {
        event.preventDefault();
        actions.setCancel(sub, cancelInput.value || null);
      },
    },
    h('span', { class: 'muted' }, 'Cancelled? Ends on'),
    cancelInput,
    h('button', { type: 'submit', class: 'btn btn-quiet' }, 'Save')));
}

function accountSection(identity, subs, actions) {
  const own = subs.filter((s) => s.identity_id === identity.id);
  const headingId = `acct-${identity.id}`;
  return h('section', { class: 'account', 'aria-labelledby': headingId },
    h('header', { class: 'account-head' },
      h('div', null,
        h('h2', { id: headingId }, identity.label || identity.email),
        h('p', { class: 'muted' }, [identity.label && identity.email, plural(own.length, 'subscription')].filter(Boolean).join(' · '))),
      h('button', {
        type: 'button', class: 'btn btn-quiet', 'aria-label': `Archive ${identity.email}`,
        onclick: () => actions.archiveIdentity(identity, own.length),
      }, 'Archive')),
    own.length > 0
      ? own.map((s) => subscriptionBlock(s, actions))
      : h('p', { class: 'muted' }, 'No subscriptions on this email yet.'));
}

/**
 * @param {{ data: object, now: Date, actions: Record<string, Function> }} input
 * @returns {HTMLElement}
 */
export function renderManage({ data, now, actions }) {
  const identities = data.identities.filter((i) => !i.archived_at);
  const subs = data.subscriptions.filter((s) => !s.archived_at);
  const archived = data.identities.length - identities.length + data.subscriptions.length - subs.length;
  return h('div', { class: 'manage' },
    h('h1', { class: 'screen-title' }, 'Accounts'),
    h('div', { class: 'adders' },
      addSubscriptionForm(identities, now, actions, identities.length > 0 && subs.length === 0),
      addIdentityForm(actions, identities.length === 0)),
    identities.map((identity) => accountSection(identity, subs, actions)),
    archived > 0 && h('p', { class: 'muted footnote' }, `${plural(archived, 'archived item')} kept in the history, hidden here.`));
}

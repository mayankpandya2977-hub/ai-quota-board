/** The pane at the foot of the board: which repo it reads, and how to connect or forget it. */
import { h, field } from './dom.js';

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

/** @param {object} settings @returns {boolean} */
export const isConnected = (settings) => settings.mode === 'github'
  && Boolean(settings.owner) && Boolean(settings.repo) && Boolean(settings.token);

function connectForm(settings, actions) {
  const form = h('form', {
    class: 'form-grid',
    onsubmit: async (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      await actions.connect({
        mode: 'github',
        owner: clean(fd.get('owner')),
        repo: clean(fd.get('repo')),
        branch: clean(fd.get('branch')) || 'main',
        token: clean(fd.get('token')) || settings.token || '',
      });
    },
  },
  field('Owner', h('input', { name: 'owner', value: settings.owner ?? '', autocomplete: 'off', spellcheck: 'false', required: true })),
  field('Repo', h('input', { name: 'repo', value: settings.repo ?? '', autocomplete: 'off', spellcheck: 'false', required: true })),
  field('Branch', h('input', { name: 'branch', value: settings.branch ?? 'main', autocomplete: 'off', spellcheck: 'false' })),
  field('Token', h('input', {
    type: 'password', name: 'token', autocomplete: 'off', spellcheck: 'false',
    placeholder: settings.token ? 'Saved. Paste a new one to replace it.' : 'github_pat_…',
  }), 'Kept in this browser only, and sent only to api.github.com.'),
  h('div', { class: 'btn-row' }, h('button', { type: 'submit', class: 'btn' }, 'Connect')));
  return form;
}

/**
 * @param {{ settings: object, actions: { connect: Function, forget: Function } }} input
 * @returns {HTMLElement}
 */
export function renderSource({ settings, actions }) {
  const connected = isConnected(settings);
  return h('details', { class: 'pane source', open: !connected },
    h('summary', null,
      h('span', { class: 'source-title' }, 'Data'),
      h('span', { class: 'source-repo' }, connected ? `${settings.owner}/${settings.repo}` : 'Not connected')),
    settings.fromSite
      ? h('p', { class: 'hint source-note' }, 'Connected by the site password, read-only.')
      : connectForm(settings, actions),
    connected && h('div', { class: 'btn-row source-forget' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.forget() }, 'Forget on this device')));
}

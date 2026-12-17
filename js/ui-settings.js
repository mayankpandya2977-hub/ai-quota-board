/** The "Settings" screen: light or night, where data is saved, GitHub connection, backup. */
import { h, field, icon } from './dom.js';

const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';
const THEMES = Object.freeze([['auto', 'Match device'], ['light', 'Light'], ['night', 'Night']]);
const DATA_FILES = Object.freeze([
  ['data/identities/<id>.json', 'One file per email ID'],
  ['data/subscriptions/<id>.json', 'One file per plan, with its limits'],
  ['data/events/YYYY/MM/<time>-<id>.json', 'One file per reading, never edited'],
]);
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

function themeSection(theme, actions) {
  return h('section', { class: 'section', 'aria-labelledby': 'set-look' },
    h('h2', { id: 'set-look' }, 'Look'),
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': 'set-look' },
      THEMES.map(([value, label]) => h('label', { class: 'segment' },
        h('input', { type: 'radio', name: 'theme', value, checked: theme === value, onchange: () => actions.setTheme(value) }),
        h('span', null, label)))));
}

function storageForm(settings, actions) {
  const mode = settings.mode === 'github' ? 'github' : 'local';
  const ghFields = h('fieldset', { class: 'form-grid gh-fields', hidden: mode !== 'github' },
    h('legend', { class: 'span-all' }, 'Your GitHub repo'),
    field('Owner', h('input', { name: 'owner', value: settings.owner ?? '', autocomplete: 'off', spellcheck: 'false', placeholder: 'your-username' }),
      'Your GitHub username, or an organization name.'),
    field('Repo name', h('input', { name: 'repo', value: settings.repo ?? '', autocomplete: 'off', spellcheck: 'false', placeholder: 'ai-usage-data' })),
    field('Branch', h('input', { name: 'branch', value: settings.branch ?? 'main', autocomplete: 'off', spellcheck: 'false' })),
    field('Token', h('input', {
      type: 'password', name: 'token', autocomplete: 'off', spellcheck: 'false',
      placeholder: settings.token ? 'Saved. Paste a new one to replace it.' : 'github_pat_…',
    }), 'Saved in this browser only, and sent only to api.github.com.'));
  const radio = (value, label) => h('label', { class: 'choice' },
    h('input', { type: 'radio', name: 'mode', value, checked: mode === value, onchange: () => { ghFields.hidden = value !== 'github'; } }),
    h('span', null, label));
  const form = h('form', {
    class: 'section',
    'aria-labelledby': 'set-store',
    onsubmit: async (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      await actions.saveSettings({
        mode: fd.get('mode') === 'github' ? 'github' : 'local',
        owner: clean(fd.get('owner')),
        repo: clean(fd.get('repo')),
        branch: clean(fd.get('branch')) || 'main',
        token: clean(fd.get('token')) || settings.token || '',
      });
    },
  },
  h('h2', { id: 'set-store' }, 'Where your data is saved'),
  h('div', { class: 'choices', role: 'radiogroup', 'aria-labelledby': 'set-store' },
    radio('local', 'This device only'),
    radio('github', 'A GitHub repo, shared with your team, with history')),
  ghFields,
  h('div', { class: 'btn-row' }, h('button', { type: 'submit', class: 'btn' }, 'Save and load')));
  return form;
}

function setupSteps(settings) {
  return h('details', { class: 'adder', open: settings.mode === 'github' && !settings.token },
    h('summary', null, icon('plus'), 'How to connect GitHub (about 10 minutes)'),
    h('ol', { class: 'steps' },
      h('li', null, 'On GitHub, create a ', h('strong', null, 'private'), ' repo, for example ', h('code', null, 'ai-usage-data'), '. Tick "Add a README".'),
      h('li', null, 'Create a fine-grained token: ',
        h('a', { href: TOKEN_PAGE, target: '_blank', rel: 'noopener noreferrer' }, 'open GitHub’s token page'),
        '. Pick "Only select repositories" and choose that repo. Under Repository permissions, set ',
        h('strong', null, 'Contents'), ' to ', h('strong', null, 'Read and write'), '. Set an expiry date.'),
      h('li', null, 'Above, choose "A GitHub repo", fill in owner, repo and token, then press Save and load.')),
    h('p', { class: 'hint' }, 'Anyone who uses this browser profile could read the saved token. That is why it should reach one repo only, and expire.'));
}

function dataSection(settings, actions) {
  const onGitHub = settings.mode === 'github';
  return h('section', { class: 'section', 'aria-labelledby': 'set-data' },
    h('h2', { id: 'set-data' }, 'Your data'),
    h('p', { class: 'muted' }, 'Plain JSON files, so the repo’s history shows who changed what.'),
    h('ul', { class: 'layout' }, DATA_FILES.map(([path, what]) => h('li', null, h('code', null, path), h('span', { class: 'muted' }, what)))),
    h('div', { class: 'btn-row' },
      onGitHub && h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.copyDeviceToGitHub() }, 'Copy this device’s data to GitHub'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => actions.exportBackup() }, 'Download a backup'),
      settings.token && h('button', { type: 'button', class: 'btn btn-quiet danger', onclick: () => actions.forgetToken() }, 'Forget the token')));
}

/** @param {{ settings: object, theme: string, actions: Record<string, Function> }} input @returns {HTMLElement} */
export function renderSettings({ settings, theme, actions }) {
  return h('div', { class: 'settings' },
    h('h1', { class: 'screen-title' }, 'Settings'),
    themeSection(theme, actions),
    storageForm(settings, actions),
    setupSteps(settings),
    dataSection(settings, actions));
}

/**
 * The Settings sheet: how the board looks on this device (Light, Night or Match device, and
 * one of four glass styles), and which data it reads. Nothing here changes the team's data.
 */
import { h, icon } from './dom.js';
import { THEMES, THEME_NAMES, STYLES } from './appearance.js';
import { sheetHead } from './ui-sheet.js';

const THEME_ICONS = Object.freeze({ auto: 'auto', light: 'sun', night: 'moon' });

function appearanceGroup(theme) {
  return h('fieldset', { class: 'settings-group' },
    h('legend', { class: 'group-title' }, 'Appearance'),
    h('div', { class: 'segmented', 'data-index': String(THEMES.indexOf(theme)) },
      THEMES.map((id) => h('label', { class: 'segment' },
        h('input', { type: 'radio', name: 'theme', value: id, checked: id === theme }),
        icon(THEME_ICONS[id]),
        h('span', null, THEME_NAMES[id])))));
}

function styleGroup(style) {
  return h('fieldset', { class: 'settings-group' },
    h('legend', { class: 'group-title' }, 'Style'),
    h('div', { class: 'swatches' },
      STYLES.map(({ id, name }) => h('label', { class: 'swatch-option' },
        h('input', { type: 'radio', name: 'style', value: id, checked: id === style }),
        h('span', { class: 'swatch', 'data-swatch': id }, icon('check')),
        h('span', { class: 'swatch-name' }, name)))));
}

function dataGroup(settings, connected, onForget) {
  const rows = connected
    ? [
      h('div', { class: 'group-row' }, h('span', { class: 'row-title' }, 'Team repo'),
        h('span', { class: 'row-value-text' }, `${settings.owner}/${settings.repo}`)),
      h('div', { class: 'group-row' }, h('span', { class: 'row-title' }, 'Access'),
        h('span', { class: 'row-value-text' }, settings.fromSite ? 'Read-only, from the site password' : 'Your own token')),
      h('button', { type: 'button', class: 'group-row row-button row-danger', onclick: onForget }, 'Forget on this device'),
    ]
    : [h('div', { class: 'group-row' }, h('span', { class: 'row-title' }, 'Not connected'),
      h('span', { class: 'row-value-text' }, 'Connect on the board'))];
  return h('section', { class: 'settings-group', 'aria-labelledby': 'data-title' },
    h('h3', { id: 'data-title', class: 'group-title' }, 'Data'),
    h('div', { class: 'group' }, rows));
}

/**
 * @param {{ appearance: { theme: string, style: string }, settings: object, connected: boolean,
 *   onAppearance: (appearance: { theme: string, style: string }) => void, onForget: Function }} input
 * @returns {HTMLElement}
 */
export function renderSettings({ appearance, settings, connected, onAppearance, onForget }) {
  const form = h('form', { class: 'settings-form', onsubmit: (event) => event.preventDefault() },
    appearanceGroup(appearance.theme),
    styleGroup(appearance.style));
  form.addEventListener('change', () => {
    const fd = new FormData(form);
    const next = { theme: String(fd.get('theme')), style: String(fd.get('style')) };
    form.querySelector('.segmented').dataset.index = String(THEMES.indexOf(next.theme));
    onAppearance(next);
  });
  return h('div', { class: 'settings' },
    sheetHead({ title: 'Settings', closeLabel: 'Done' }),
    form,
    dataGroup(settings, connected, onForget),
    h('p', { class: 'settings-foot' },
      'Readings arrive on their own from the Quotas Chrome extension. Nothing on this board can be edited.'));
}

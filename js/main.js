/**
 * App wiring: the saved connection, loading the team repo on a timer, and rendering the board.
 * The board only reads: readings, accounts and plans all arrive from the browser extension.
 */
import { GitHubStore, emptyData } from './stores.js';
import { formatAgo } from './format.js';
import { h, icon, showToast } from './dom.js';
import { renderBoard, renderNotice } from './ui-board.js';
import { renderSource, isConnected } from './ui-source.js';

const SETTINGS_KEY = 'aiut:settings:v1';
/** The hosted site's remembered password key (gate/gate.js KEY_STORE). */
const GATE_KEY = 'aiut:gate:v1';
const THEME_KEY = 'aiut:theme:v1';
const THEMES = Object.freeze(['auto', 'light', 'night']);
const THEME_NAMES = Object.freeze({ auto: 'Match device', light: 'Light', night: 'Night' });
const THEME_ICONS = Object.freeze({ auto: 'auto', light: 'sun', night: 'moon' });
const THEME_COLORS = Object.freeze({ light: '#eef0f6', night: '#07080c' }); // must match --ground in css/app.css
const TICK_MS = 60 * 1000;
/** The extension reads every 30 minutes, so a fresh look every 5 is plenty. */
const RELOAD_MS = 5 * 60 * 1000;

const messageOf = (err) => (err instanceof Error ? err.message : 'Something went wrong.');

function readSettings() {
  // sessionStorage: a connection the hosted site's password screen gave this tab only.
  const text = localStorage.getItem(SETTINGS_KEY) ?? sessionStorage.getItem(SETTINGS_KEY);
  if (text === null) return { settings: { mode: 'local' }, warning: null };
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return { settings: parsed, warning: null };
  } catch {
    // Fall through to the warning below.
  }
  return { settings: { mode: 'local' }, warning: 'The saved connection could not be read. Connect again below.' };
}

function makeStore(settings) {
  if (!isConnected(settings)) return { store: null, error: null };
  try {
    const store = new GitHubStore({
      owner: settings.owner, repo: settings.repo, branch: settings.branch || 'main', token: settings.token, cache: localStorage,
    });
    return { store, error: null };
  } catch (err) {
    return { store: null, error: `The saved connection is incomplete: ${messageOf(err)}` };
  }
}

function readTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  return THEMES.includes(saved) ? saved : 'auto';
}

/** Light, night, or follow the device. js/theme.js applies the saved choice before first paint. */
function applyTheme(theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  // Each meta keeps its own media query; with "auto" each shows its own scheme's colour.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const metaIsDark = (meta.getAttribute('media') ?? '').includes('dark');
    const night = theme === 'night' || (theme === 'auto' && metaIsDark);
    meta.setAttribute('content', night ? THEME_COLORS.night : THEME_COLORS.light);
  }
}

const boot = readSettings();
const bootStore = makeStore(boot.settings);
let state = Object.freeze({
  settings: boot.settings, store: bootStore.store, theme: readTheme(),
  data: emptyData(), warnings: [], error: null, loading: false, loadedAt: null,
});

function setState(patch) {
  state = Object.freeze({ ...state, ...patch });
  render();
}

let loadSeq = 0;

/** Only the latest load wins. */
async function load() {
  if (!state.store) return;
  const seq = ++loadSeq;
  setState({ loading: true });
  try {
    const { data, warnings } = await state.store.load();
    if (seq === loadSeq) setState({ data, warnings, loading: false, loadedAt: new Date(), error: null });
  } catch (err) {
    if (seq === loadSeq) setState({ loading: false, error: messageOf(err) });
  }
}

/** Background and button reloads: never stack a second load on one in flight. */
function requestLoad() {
  if (!state.loading) load();
}

const isStale = (ms) => !state.loadedAt || Date.now() - state.loadedAt.getTime() > ms;

/** Prefixes of what js/stores.js caches in localStorage: repo files, which hold account emails. */
const CACHE_PREFIXES = Object.freeze(['aiut:blob:', 'aiut:data:']);

function forgetCachedData() {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  keys.filter((key) => key && CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)))
    .forEach((key) => localStorage.removeItem(key));
}

const actions = Object.freeze({
  connect: async (settings) => {
    try {
      if (!isConnected(settings)) throw new Error('Fill in owner, repo and token.');
      const { store, error } = makeStore(settings);
      if (error) throw new Error(error);
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      setState({ settings, store, data: emptyData(), warnings: [], loadedAt: null, error: null });
      await load();
      if (!state.error) showToast(`Connected to ${settings.owner}/${settings.repo}.`);
    } catch (err) {
      showToast(messageOf(err), 'error');
    }
  },
  forget: () => {
    if (!confirm('Forget this connection on this device? The board goes blank until you connect again.')) return;
    localStorage.removeItem(SETTINGS_KEY);
    sessionStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(GATE_KEY);
    forgetCachedData();
    location.reload();
  },
});

function cycleTheme() {
  const theme = THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length];
  if (theme === 'auto') localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, theme);
  applyTheme(theme);
  setState({ theme });
}

function syncText() {
  if (!state.store) return 'Not connected';
  if (state.loading) return 'Syncing…';
  if (state.error) return 'Sync failed';
  return state.loadedAt ? `Synced ${formatAgo(state.loadedAt, new Date())}` : '';
}

function banners(now) {
  return [
    boot.warning && !state.store && h('div', { class: 'banner', role: 'alert' }, h('p', null, boot.warning)),
    state.error && h('div', { class: 'banner', role: 'alert' },
      h('p', null, state.error),
      state.loadedAt && h('p', null, `The board below is from the last good sync, ${formatAgo(state.loadedAt, now)}.`),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => load() }, 'Try again')),
    state.warnings.length > 0 && h('details', { class: 'banner' },
      h('summary', null, `${state.warnings.length} file(s) in the repo could not be read`),
      h('ul', null, state.warnings.map((w) => h('li', null, w)))),
  ].filter(Boolean);
}

function view(now) {
  if (!state.store) {
    return renderNotice('Connect your team’s data',
      'Point the board at the GitHub repo the Quotas extension writes to. On the shared site, the password does this for you.');
  }
  if (state.loadedAt === null) return renderNotice(state.error ? 'The board could not load' : 'Loading the board…', null);
  return renderBoard({ data: state.data, now });
}

function render() {
  const reload = document.getElementById('reload');
  reload.hidden = !state.store;
  reload.setAttribute('aria-busy', state.loading ? 'true' : 'false');
  const themeButton = document.getElementById('theme');
  const nextTheme = THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length];
  themeButton.replaceChildren(icon(THEME_ICONS[state.theme]));
  themeButton.setAttribute('aria-label', `Theme: ${THEME_NAMES[state.theme]}. Switch to ${THEME_NAMES[nextTheme]}.`);
  themeButton.title = `Theme: ${THEME_NAMES[state.theme]}`;
  document.getElementById('sync').textContent = syncText();
  const now = new Date();
  boardSlot.replaceChildren(...banners(now), view(now));
  renderSourceOnce();
}

/**
 * The board re-renders every minute; the Data pane must not, or a half-typed connection,
 * its focus and its open/closed state would be wiped. It is rebuilt only when settings change.
 */
const boardSlot = h('div', { class: 'board-slot' });
let sourcePane = null;
let sourceSettings = null;

function renderSourceOnce() {
  if (sourcePane && sourceSettings === state.settings) return;
  const next = renderSource({ settings: state.settings, actions });
  if (sourcePane) sourcePane.replaceWith(next);
  else document.getElementById('main').replaceChildren(boardSlot, next);
  sourcePane = next;
  sourceSettings = state.settings;
}

const reloadButton = document.getElementById('reload');
reloadButton.append(icon('refresh'));
reloadButton.addEventListener('click', requestLoad);
document.getElementById('theme').addEventListener('click', cycleTheme);
applyTheme(state.theme);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (state.store && isStale(2 * TICK_MS)) requestLoad();
  else render();
});
setInterval(() => {
  if (document.hidden) return;
  if (state.store && isStale(RELOAD_MS)) requestLoad();
  else render();
}, TICK_MS);

if (bootStore.error) showToast(bootStore.error, 'error');
render();
load();

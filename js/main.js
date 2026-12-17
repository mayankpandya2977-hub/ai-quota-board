/**
 * App wiring: the saved connection, loading the team repo on a timer, the large title, pull to
 * refresh, and the two sheets (an account's details, Settings).
 * The board only reads: readings, accounts and plans all arrive from the browser extension.
 */
import { GitHubStore, emptyData } from './stores.js';
import { formatAgo } from './format.js';
import { h, icon, showToast } from './dom.js';
import { renderBoard, renderNotice } from './ui-board.js';
import { renderSource, isConnected } from './ui-source.js';
import { openSheet, isSheetOpen } from './ui-sheet.js';
import { renderDetail } from './ui-detail.js';
import { renderSettings } from './ui-settings.js';
import { readAppearance, applyAppearance, saveAppearance, followDevice } from './appearance.js';
import { attachPullToRefresh } from './pull-refresh.js';
import { watchLargeTitle } from './ui-nav.js';

const SETTINGS_KEY = 'aiut:settings:v1';
/** The hosted site's remembered password key (gate/gate.js KEY_STORE). */
const GATE_KEY = 'aiut:gate:v1';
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

const boot = readSettings();
const bootStore = makeStore(boot.settings);
let state = Object.freeze({
  settings: boot.settings, store: bootStore.store, appearance: readAppearance(),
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

function setAppearance(appearance) {
  saveAppearance(appearance);
  applyAppearance(appearance);
  setState({ appearance });
}

function openDetail(account) {
  openSheet({
    label: `${account.name}, details`,
    content: renderDetail({ account, events: state.data.events, now: new Date() }),
  });
}

function openSettings() {
  openSheet({
    label: 'Settings',
    content: renderSettings({
      appearance: state.appearance, settings: state.settings, connected: Boolean(state.store),
      onAppearance: setAppearance, onForget: actions.forget,
    }),
  });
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

/** The rings sweep in once, when the board first shows; the minute ticks after that stay still. */
let ringsDrawn = false;

function view(now) {
  if (!state.store) {
    return renderNotice('Connect your team’s data',
      'Point the board at the GitHub repo the Quotas extension writes to. On the shared site, the password does this for you.');
  }
  if (state.loadedAt === null) return renderNotice(state.error ? 'The board could not load' : 'Loading the board…', null);
  const draw = !ringsDrawn;
  ringsDrawn = true;
  return renderBoard({ data: state.data, now, onOpen: openDetail, draw });
}

function render() {
  const reload = document.getElementById('reload');
  reload.hidden = !state.store;
  reload.setAttribute('aria-busy', state.loading ? 'true' : 'false');
  document.getElementById('sync').textContent = syncText();
  const now = new Date();
  boardSlot.replaceChildren(...banners(now), view(now));
  renderSourceOnce();
}

/**
 * The board re-renders every minute; the connect form must not, or a half-typed connection
 * and its focus would be wiped. It shows only while not connected, and is rebuilt only when
 * settings change. Once connected, the connection lives in Settings.
 */
const boardSlot = document.getElementById('board');
const sourceSlot = document.getElementById('source');
let sourceSettings = null;

function renderSourceOnce() {
  if (sourceSettings === state.settings) return;
  sourceSettings = state.settings;
  sourceSlot.replaceChildren(...(state.store ? [] : [renderSource({ settings: state.settings, actions })]));
}

const reloadButton = document.getElementById('reload');
reloadButton.append(icon('refresh'));
reloadButton.addEventListener('click', requestLoad);
const settingsButton = document.getElementById('settings');
settingsButton.append(icon('settings'));
settingsButton.addEventListener('click', openSettings);
applyAppearance(state.appearance);
followDevice(() => state.appearance.theme);
watchLargeTitle(document.getElementById('large-title'), document.getElementById('nav'));
const pullIndicator = document.getElementById('ptr');
pullIndicator.append(icon('refresh'));
attachPullToRefresh({ indicator: pullIndicator, onRefresh: () => load(), isBlocked: () => isSheetOpen() || !state.store });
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

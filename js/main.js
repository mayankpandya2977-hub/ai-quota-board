/** App wiring: settings, the active store, actions, and rendering the current tab. */
import { LocalStore, GitHubStore, ConflictError, emptyData } from './stores.js';
import {
  createIdentity, createSubscription, createEvent, archiveEntity, changePlan, setCancelDate, addQuota, removeQuota,
} from './model.js';
import { toDateOnly } from './dates.js';
import { formatAgo } from './format.js';
import { h, showToast, downloadJson } from './dom.js';
import { renderBoard } from './ui-board.js';
import { renderManage } from './ui-manage.js';
import { renderSettings } from './ui-settings.js';
import { openLogDialog, openAddQuotaDialog, openChangePlanDialog } from './ui-dialogs.js';

const SETTINGS_KEY = 'aiut:settings:v1';
const THEME_KEY = 'aiut:theme:v1';
const THEMES = Object.freeze(['auto', 'light', 'night']);
const THEME_COLORS = Object.freeze({ light: '#f3f5f7', night: '#171819' }); // must match --ground in css/app.css
const TABS = Object.freeze(['now', 'manage', 'settings']);
const TICK_MS = 60 * 1000;
const STALE_MS = 2 * 60 * 1000;

const messageOf = (err) => (err instanceof Error ? err.message : 'Something went wrong.');
const upsert = (list, record) => (list.some((r) => r.id === record.id)
  ? list.map((r) => (r.id === record.id ? record : r))
  : [...list, record]);
const tabFromHash = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'now');

function readSettings() {
  // sessionStorage: a data connection the hosted site's password screen gave this tab only.
  const text = localStorage.getItem(SETTINGS_KEY) ?? sessionStorage.getItem(SETTINGS_KEY);
  if (text === null) return { settings: { mode: 'local' }, warning: null };
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return { settings: parsed, warning: null };
  } catch {
    // Fall through to the warning below.
  }
  return { settings: { mode: 'local' }, warning: 'Saved settings could not be read, so the app is using this device. Check Settings.' };
}

function makeStore(settings) {
  if (settings.mode !== 'github') return { store: new LocalStore(localStorage), error: null };
  try {
    const store = new GitHubStore({
      owner: settings.owner, repo: settings.repo, branch: settings.branch || 'main', token: settings.token, cache: localStorage,
    });
    return { store, error: null };
  } catch (err) {
    return { store: new LocalStore(localStorage), error: `GitHub settings are incomplete: ${messageOf(err)} Using this device for now.` };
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
  tab: tabFromHash(), settings: boot.settings, store: bootStore.store, theme: readTheme(),
  data: emptyData(), warnings: [], error: null, loading: true, loadedAt: null, settleKey: null,
});

function setState(patch) {
  state = Object.freeze({ ...state, ...patch });
  render();
}

let loadSeq = 0;
let writeSeq = 0;

/** Only the latest load wins; if something was saved while it ran, load again so it isn't lost. */
async function load() {
  const seq = ++loadSeq;
  const writesAtStart = writeSeq;
  setState({ loading: true });
  try {
    const { data, warnings } = await state.store.load();
    if (seq !== loadSeq) return;
    if (writeSeq !== writesAtStart) return load();
    setState({ data, warnings, loading: false, loadedAt: new Date(), error: null });
  } catch (err) {
    if (seq === loadSeq) setState({ loading: false, error: messageOf(err) });
  }
}

function showSaved(kind, record) {
  writeSeq += 1;
  setState({ data: { ...state.data, [kind]: upsert(state.data[kind], record) } });
}

/** Run a store call; if someone else saved first, reload so the next try starts from fresh data. */
async function persist(call) {
  try {
    return await call();
  } catch (err) {
    if (err instanceof ConflictError) await load();
    throw err;
  }
}

/** Save records one at a time (one commit each on GitHub); the screen shows each as soon as it is saved. */
async function saveRecords(kind, records) {
  for (const record of records) {
    await persist(() => state.store.saveEntity(kind, record));
    showSaved(kind, record);
  }
}

const withToast = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (err) {
    showToast(messageOf(err), 'error');
  }
};

function goTo(tab) {
  location.hash = tab;
}

function openLog(row) {
  const quota = row.subscription.quotas.find((q) => q.id === row.status.quotaId);
  openLogDialog({
    subscription: row.subscription,
    quota,
    identity: row.identity,
    onSave: async ({ usedPct, balance, resetsAt, note, now }) => {
      const event = createEvent({ subscriptionId: row.subscription.id, quotaId: quota.id, usedPct, balance, resetsAt, note, now });
      await persist(() => state.store.addEvent(event));
      state = Object.freeze({ ...state, settleKey: `${row.subscription.id}/${quota.id}` });
      showSaved('events', event);
      showToast('Reading saved.');
    },
  });
}

async function copyDeviceToGitHub() {
  if (!(state.store instanceof GitHubStore)) throw new Error('Connect a GitHub repo first.');
  const { data: device } = await new LocalStore(localStorage).load();
  const missing = (kind) => device[kind]
    .filter((r) => !state.data[kind].some((x) => x.id === r.id))
    .map((r) => [kind, r]);
  const todo = [...missing('identities'), ...missing('subscriptions'), ...missing('events')];
  if (todo.length === 0) {
    showToast('Nothing new to copy: the repo already has everything on this device.');
    return;
  }
  if (!confirm(`Copy ${todo.length} item(s) from this device to ${state.store.describe()}? Each becomes one commit.`)) return;
  try {
    for (const [index, [kind, record]] of todo.entries()) {
      if (kind === 'events') await state.store.addEvent(record);
      else await state.store.saveEntity(kind, record);
      showToast(`Copied ${index + 1} of ${todo.length}…`);
    }
  } finally {
    await load();
  }
  showToast(`Copied ${todo.length} item(s) to GitHub.`);
}

async function saveSettings(settings) {
  if (settings.mode === 'github' && (!settings.owner || !settings.repo || !settings.token)) {
    throw new Error('Fill in owner, repo and token, or choose "This device only".');
  }
  const { store, error } = makeStore(settings);
  if (error) throw new Error(error);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  setState({ settings, store, data: emptyData(), warnings: [], loadedAt: null });
  await load();
  if (!state.error) showToast(settings.mode === 'github' ? `Connected to ${settings.owner}/${settings.repo}.` : 'Saving on this device only.');
}

const actions = Object.freeze({
  addIdentity: withToast(async ({ email, label }) => {
    const identity = createIdentity({ email, label, now: new Date() });
    if (state.data.identities.some((i) => !i.archived_at && i.email === identity.email)) {
      throw new Error(`${identity.email} is already on the list.`);
    }
    await saveRecords('identities', [identity]);
    showToast(`Added ${identity.email}.`);
  }),
  archiveIdentity: withToast(async (identity, count) => {
    const also = count > 0 ? ` and its ${count} subscription(s)` : '';
    if (!confirm(`Archive ${identity.email}${also}? Archived items stay in the history but leave every list.`)) return;
    const now = new Date();
    const subs = state.data.subscriptions.filter((s) => s.identity_id === identity.id && !s.archived_at);
    await saveRecords('subscriptions', subs.map((s) => archiveEntity(s, now)));
    await saveRecords('identities', [archiveEntity(identity, now)]);
    showToast(`Archived ${identity.email}.`);
  }),
  addSubscription: withToast(async (input) => {
    const sub = createSubscription({ ...input, now: new Date() });
    await saveRecords('subscriptions', [sub]);
    showToast(`Added ${sub.label}. Next: log a reading on the Now tab.`);
  }),
  archiveSubscription: withToast(async (sub) => {
    if (!confirm(`Archive ${sub.label}? It stays in the history but leaves every list.`)) return;
    await saveRecords('subscriptions', [archiveEntity(sub, new Date())]);
    showToast(`Archived ${sub.label}.`);
  }),
  removeQuota: withToast(async (sub, quota) => {
    if (!confirm(`Remove the limit "${quota.label}" from ${sub.label}? Its past readings stay in the data.`)) return;
    await saveRecords('subscriptions', [removeQuota(sub, quota.id)]);
  }),
  setCancel: withToast(async (sub, date) => {
    await saveRecords('subscriptions', [setCancelDate(sub, date)]);
    showToast(date ? `${sub.label} is marked to end on ${date}.` : 'Cancellation date cleared.');
  }),
  openAddQuota: (sub) => openAddQuotaDialog({
    subscription: sub,
    onSave: async (input) => {
      await saveRecords('subscriptions', [addQuota(sub, input)]);
      showToast(`Added the limit "${String(input.label).trim()}".`);
    },
  }),
  openChangePlan: (sub) => openChangePlanDialog({
    subscription: sub,
    onSave: async (planId) => {
      const { archived, created } = changePlan(sub, planId, new Date());
      await saveRecords('subscriptions', [created, archived]);
      showToast(`${created.label} starts today.`);
    },
  }),
  saveSettings: withToast(saveSettings),
  setTheme: (theme) => {
    if (!THEMES.includes(theme)) return;
    if (theme === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    setState({ theme });
  },
  copyDeviceToGitHub: withToast(copyDeviceToGitHub),
  exportBackup: () => downloadJson(`ai-quota-backup-${toDateOnly(new Date())}.json`, state.data),
  forgetToken: withToast(async () => {
    if (!confirm('Forget the GitHub token saved in this browser? The app switches to this device’s data.')) return;
    const { token: _removed, ...rest } = state.settings;
    await saveSettings({ ...rest, mode: 'local' });
  }),
});

function sourceText() {
  const where = state.store.describe();
  if (state.loading) return `${where} · loading…`;
  if (state.loadedAt) return `${where} · ${formatAgo(state.loadedAt, new Date())}`;
  return where;
}

function banners() {
  return [
    state.error && h('div', { class: 'banner error', role: 'alert' },
      h('p', null, state.error),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => load() }, 'Try again')),
    state.warnings.length > 0 && h('details', { class: 'banner warn' },
      h('summary', null, `${state.warnings.length} item(s) could not be read`),
      h('ul', null, state.warnings.map((w) => h('li', null, w)))),
  ].filter(Boolean);
}

function view(now) {
  if (state.tab === 'manage') return renderManage({ data: state.data, now, actions });
  if (state.tab === 'settings') return renderSettings({ settings: state.settings, theme: state.theme, actions });
  if (state.loading && state.loadedAt === null) return h('p', { class: 'muted loading' }, 'Loading…');
  return renderBoard({ data: state.data, now, onLog: openLog, onStart: () => goTo('manage'), settleKey: state.settleKey });
}

function render() {
  for (const button of document.querySelectorAll('[data-tab]')) {
    if (button.dataset.tab === state.tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  document.getElementById('source').textContent = sourceText();
  document.getElementById('main').replaceChildren(...banners(), view(new Date()));
  // The settle motion plays once, on the render right after a reading is saved.
  if (state.settleKey) state = Object.freeze({ ...state, settleKey: null });
}

for (const button of document.querySelectorAll('[data-tab]')) {
  button.addEventListener('click', () => goTo(button.dataset.tab));
}
document.getElementById('reload').addEventListener('click', () => load());
window.addEventListener('hashchange', () => {
  const hash = location.hash.slice(1);
  if (hash && !TABS.includes(hash)) return; // e.g. the skip link's #main: not a tab change
  setState({ tab: tabFromHash() });
});
applyTheme(state.theme);
document.addEventListener('visibilitychange', () => {
  if (document.hidden || state.tab !== 'now') return;
  const stale = !state.loadedAt || Date.now() - state.loadedAt.getTime() > STALE_MS;
  if (state.store instanceof GitHubStore && stale) load();
  else render();
});
setInterval(() => {
  if (!document.hidden && state.tab === 'now') render();
}, TICK_MS);

if (boot.warning) showToast(boot.warning, 'error');
if (bootStore.error) showToast(bootStore.error, 'error');
load();

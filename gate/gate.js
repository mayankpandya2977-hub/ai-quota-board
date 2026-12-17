/**
 * The password screen of the hosted page. The right password opens the encrypted app page
 * (see gate-crypto.js) and writes it in place of this one; the app then loads as usual.
 * When the site carries a read-only data connection (gate-payload.js), it is handed to the app,
 * so the team sees the data with the password alone.
 * "Remember on this device" keeps the derived key, never the password, in this browser; unticked,
 * the data connection lasts only for this tab.
 */
import { deriveKey, unlockWithKey, exportKey, importKey, fromBase64 } from './gate-crypto.js';
import { APP_SETTINGS_KEY, parsePayload, siteSettings, mayReplaceSettings } from './gate-payload.js';

const KEY_STORE = 'aiut:gate:v1';
const $ = (id) => document.getElementById(id);
const locked = { ...$('locked').dataset };

function readStore() {
  try {
    return window.localStorage.getItem(KEY_STORE);
  } catch {
    return null; // Storage blocked (private mode, strict settings): the password is asked each visit.
  }
}

function writeStore(value) {
  try {
    if (value === null) window.localStorage.removeItem(KEY_STORE);
    else window.localStorage.setItem(KEY_STORE, value);
  } catch {
    // Storage blocked: nothing is remembered, which is the safe outcome.
  }
}

/**
 * Hands the site's data connection to the app, never over settings a person saved themselves.
 * Remembered: kept in this browser. Not remembered: this tab only, and an older remembered copy
 * is removed, so the app doesn't pick up a stale token from it.
 */
function connectApp(connect, remember) {
  if (!connect) return;
  const settings = JSON.stringify(siteSettings(connect));
  try {
    const saved = window.localStorage.getItem(APP_SETTINGS_KEY);
    if (!mayReplaceSettings(saved)) return;
    if (remember) {
      window.localStorage.setItem(APP_SETTINGS_KEY, settings);
      return;
    }
    window.localStorage.removeItem(APP_SETTINGS_KEY);
    window.sessionStorage.setItem(APP_SETTINGS_KEY, settings);
  } catch {
    // Storage blocked: the app opens on this device's data, and Settings can still connect GitHub.
  }
}

function openApp(text, remember) {
  const { page, connect } = parsePayload(text);
  connectApp(connect, remember);
  document.open();
  document.write(page);
  document.close();
}

/** Opens straight away on a device that chose "Remember" with the current password. */
async function openRemembered() {
  const raw = readStore();
  if (!raw) return false;
  const html = await importKey(raw).then((key) => unlockWithKey(locked, key), () => null);
  if (html === null) {
    writeStore(null); // The password changed since: ask again.
    return false;
  }
  openApp(html, true);
  return true;
}

function showError(message) {
  $('gate-error').textContent = message;
  $('gate-error').hidden = !message;
}

async function onSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Opening…';
  showError('');
  const key = await deriveKey(form.password.value, fromBase64(locked.salt), Number(locked.iterations));
  const html = await unlockWithKey(locked, key);
  if (html === null) {
    button.disabled = false;
    button.textContent = 'Open';
    showError("That password didn't work.");
    form.password.select();
    return;
  }
  writeStore(form.remember.checked ? await exportKey(key) : null);
  openApp(html, form.remember.checked);
}

if (!(await openRemembered())) {
  const form = $('gate');
  form.addEventListener('submit', (event) => {
    onSubmit(event).catch((err) => showError(`Couldn't open the page: ${err.message}`));
  });
  form.hidden = false;
  form.password.focus();
}

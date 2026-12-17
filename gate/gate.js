/**
 * The password screen of the hosted page. The right password opens the encrypted app page
 * (see gate-crypto.js) and writes it in place of this one; the app then loads as usual.
 * "Remember on this device" keeps the derived key, never the password, in this browser.
 */
import { deriveKey, unlockWithKey, exportKey, importKey, fromBase64 } from './gate-crypto.js';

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

function openApp(html) {
  document.open();
  document.write(html);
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
  openApp(html);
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
  openApp(html);
}

if (!(await openRemembered())) {
  const form = $('gate');
  form.addEventListener('submit', (event) => {
    onSubmit(event).catch((err) => showError(`Couldn't open the page: ${err.message}`));
  });
  form.hidden = false;
  form.password.focus();
}

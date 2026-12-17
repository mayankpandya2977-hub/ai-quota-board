/**
 * What the site password unlocks, as JSON: { page, connect }
 *   page     the app's index.html
 *   connect  null, or { owner, repo, branch, token }: a read-only GitHub connection the
 *            password screen hands to the app, so the password alone shows the team the data
 * Shared by gate.js (browser) and scripts/site-builder.js (Node).
 */

/** The app's settings key: must match SETTINGS_KEY in js/main.js (test/gate.test.js checks). */
export const APP_SETTINGS_KEY = 'aiut:settings:v1';
const NAME = /^(?!\.+$)[A-Za-z0-9_.-]+$/; // not "." or "..", which would change the API path

/** @returns {boolean} */
export function isConnection(value) {
  return Boolean(value) && typeof value === 'object'
    && NAME.test(value.owner ?? '') && NAME.test(value.repo ?? '') && NAME.test(value.branch ?? '')
    && typeof value.token === 'string' && value.token.length > 0;
}

/** @param {{ page: string, connect: object|null }} payload @returns {string} */
export function makePayload({ page, connect }) {
  if (typeof page !== 'string' || page.length === 0) throw new Error('The app page is empty.');
  if (connect !== null && !isConnection(connect)) throw new Error('The data connection needs owner, repo, branch and token.');
  return JSON.stringify({ page, connect });
}

/** @param {string} text @returns {{ page: string, connect: object|null }} older builds held the page alone */
export function parsePayload(text) {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed.page === 'string') return { page: parsed.page, connect: isConnection(parsed.connect) ? parsed.connect : null };
  } catch {
    // Not JSON: an older build whose payload is the page itself.
  }
  return { page: text, connect: null };
}

/** The app settings for the site's connection; fromSite marks them as the password screen's own. */
export const siteSettings = ({ owner, repo, branch, token }) => ({ mode: 'github', owner, repo, branch, token, fromSite: true });

/**
 * The password screen may write app settings only where none were saved, or where it wrote them
 * itself (a new token after the old one expired). Settings a person saved in the app are theirs.
 * @param {string|null} savedText what the app has saved under APP_SETTINGS_KEY
 */
export function mayReplaceSettings(savedText) {
  if (savedText === null) return true;
  try {
    return JSON.parse(savedText)?.fromSite === true;
  } catch {
    return false;
  }
}

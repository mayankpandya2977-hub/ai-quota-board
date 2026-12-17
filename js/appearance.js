/**
 * How the board looks: Light, Night or Match device, and one of four glass styles.
 * Saved per device. js/theme.js applies the saved choice before first paint; this module
 * applies changes after load, and tells the Android app which colour its bars should take.
 */

export const THEMES = Object.freeze(['auto', 'light', 'night']);
export const THEME_KEY = 'aiut:theme:v1';
export const STYLE_KEY = 'aiut:style:v1';
export const THEME_NAMES = Object.freeze({ auto: 'Match device', light: 'Light', night: 'Night' });
export const STYLES = Object.freeze([
  Object.freeze({ id: 'dichroic', name: 'Dichroic' }),
  Object.freeze({ id: 'aurora', name: 'Aurora' }),
  Object.freeze({ id: 'rose', name: 'Rosé' }),
  Object.freeze({ id: 'graphite', name: 'Graphite' }),
]);
const DEFAULT_STYLE = 'dichroic';
/** Must match --ground in css/app.css and the colours in js/theme.js. */
const GROUND = Object.freeze({ light: '#eef0f6', night: '#07080c' });

/** @param {unknown} value @returns {'auto'|'light'|'night'} */
export const parseTheme = (value) => (THEMES.includes(value) ? value : 'auto');
/** @param {unknown} value @returns {string} a style id */
export const parseStyle = (value) => (STYLES.some((s) => s.id === value) ? value : DEFAULT_STYLE);
/** @param {string} theme @param {boolean} prefersDark @returns {boolean} */
export const isNight = (theme, prefersDark) => theme === 'night' || (theme === 'auto' && prefersDark);
/** @param {boolean} night @returns {{ color: string, dark: boolean }} */
export const barColors = (night) => ({ color: night ? GROUND.night : GROUND.light, dark: night });

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

function readKey(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // Storage blocked: the defaults apply.
  }
}

function writeKey(key, value, fallback) {
  try {
    if (value === fallback) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
}

/** @returns {{ theme: string, style: string }} */
export const readAppearance = () => ({ theme: parseTheme(readKey(THEME_KEY)), style: parseStyle(readKey(STYLE_KEY)) });

/** The Android app's bars sit outside the page: it exposes QuotasApp.setBars to colour them. */
function paintAppBars(night) {
  const bridge = window.QuotasApp;
  if (!bridge || typeof bridge.setBars !== 'function') return;
  const { color, dark } = barColors(night);
  bridge.setBars(color, dark);
}

/** @param {{ theme: string, style: string }} appearance */
export function applyAppearance({ theme, style }) {
  const root = document.documentElement;
  if (theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = theme;
  if (style === DEFAULT_STYLE) delete root.dataset.style;
  else root.dataset.style = style;
  // Each meta keeps its own media query; with "auto" each shows its own scheme's colour.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const metaIsDark = (meta.getAttribute('media') ?? '').includes('dark');
    meta.setAttribute('content', barColors(isNight(theme, metaIsDark)).color);
  }
  paintAppBars(isNight(theme, darkQuery().matches));
}

/** @param {{ theme: string, style: string }} appearance */
export function saveAppearance({ theme, style }) {
  writeKey(THEME_KEY, theme, 'auto');
  writeKey(STYLE_KEY, style, DEFAULT_STYLE);
}

/** Keeps the app's bars in step when the device switches light/dark under "Match device". */
export function followDevice(getTheme) {
  darkQuery().addEventListener('change', (event) => {
    if (getTheme() === 'auto') paintAppBars(event.matches);
  });
}

/*
 * Runs before the stylesheet paints, so a saved Light or Night choice never flashes the
 * other theme first. No saved choice means the CSS follows the device setting.
 * main.js handles changes after load (key and values must match THEME_KEY / THEMES there).
 */
(function applySavedTheme() {
  var saved = null;
  try {
    saved = window.localStorage.getItem('aiut:theme:v1');
  } catch (err) {
    // Storage can be blocked (private mode, strict settings): following the device is the right fallback.
    saved = null;
  }
  if (saved !== 'light' && saved !== 'night') return;
  document.documentElement.setAttribute('data-theme', saved);
  // A saved choice beats the device setting, so both browser-bar colours follow it.
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i += 1) metas[i].setAttribute('content', saved === 'night' ? '#171819' : '#f3f5f7');
}());

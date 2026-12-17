/*
 * Runs before the stylesheets paint, so a saved Light or Night choice, or a saved glass style,
 * never flashes the default first. No saved theme means the CSS follows the device setting.
 * js/appearance.js handles changes after load (keys and values must match it).
 * Inside the Android app, it also colours the app's status and navigation bars to match, and
 * asks the app to draw the page under them: the app answers with their heights in CSS pixels.
 */
(function applySavedAppearance() {
  var theme = null;
  var style = null;
  try {
    theme = window.localStorage.getItem('aiut:theme:v1');
    style = window.localStorage.getItem('aiut:style:v1');
  } catch (err) {
    // Storage can be blocked (private mode, strict settings): the defaults are the right fallback.
    theme = null;
    style = null;
  }
  var root = document.documentElement;
  if (style === 'aurora' || style === 'rose' || style === 'graphite') root.setAttribute('data-style', style);
  var saved = theme === 'light' || theme === 'night' ? theme : null;
  if (saved) {
    root.setAttribute('data-theme', saved);
    // A saved choice beats the device setting, so both browser-bar colours follow it.
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i += 1) metas[i].setAttribute('content', saved === 'night' ? '#07080c' : '#eef0f6');
  }
  var night = saved ? saved === 'night' : Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  var bridge = window.QuotasApp;
  if (bridge && typeof bridge.setBars === 'function') bridge.setBars(night ? '#07080c' : '#eef0f6', night);
  if (bridge && typeof bridge.edgeToEdge === 'function') {
    var bars = String(bridge.edgeToEdge()).split(',');
    var top = Number(bars[0]);
    var bottom = Number(bars[1]);
    if (top >= 0 && top < 400) root.style.setProperty('--app-top', top + 'px');
    if (bottom >= 0 && bottom < 400) root.style.setProperty('--app-bottom', bottom + 'px');
  }
}());

/**
 * Tiny DOM helpers. All text goes in through textContent / text nodes, never innerHTML,
 * so nothing typed into the app (or read from the repo) can run as code.
 */

const TOAST_MS = { info: 3500, error: 9000 };
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Icon outlines on a 24px grid, drawn with one 2px stroke so they match. */
const ICON_PATHS = Object.freeze({
  refresh: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 4.5v4.2h-4.2'],
  sun: ['M12 8.25a3.75 3.75 0 1 0 0 7.5a3.75 3.75 0 1 0 0-7.5', 'M12 2.75v2', 'M12 19.25v2', 'M2.75 12h2', 'M19.25 12h2',
    'M5.46 5.46l1.41 1.41', 'M17.13 17.13l1.41 1.41', 'M5.46 18.54l1.41-1.41', 'M17.13 6.87l1.41-1.41'],
  moon: ['M19.5 14.6A7.75 7.75 0 0 1 9.4 4.5a7.75 7.75 0 1 0 10.1 10.1z'],
  auto: ['M12 3.75a8.25 8.25 0 1 0 0 16.5a8.25 8.25 0 1 0 0-16.5', 'M12 3.75v16.5', 'M12 8.5h4.5', 'M12 12h6', 'M12 15.5h4.5'],
  settings: ['M4 7.5h9', 'M17.5 7.5H20', 'M15.25 5.25a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 1 0 0-4.5',
    'M4 16.5h2.5', 'M11 16.5h9', 'M8.75 14.25a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 1 0 0-4.5'],
  close: ['M7 7l10 10', 'M17 7L7 17'],
  chevron: ['M9.5 6.5L15 12l-5.5 5.5'],
  check: ['M5.5 12.5l4 4L18.5 7.5'],
});
let toastTimer = null;

/**
 * h('button', { class: 'btn', onclick: fn }, 'Save') -> <button class="btn">Save</button>
 * Props: 'class', 'onX' handlers, booleans (true = attribute present), 'value' (set after children).
 * @param {string} tag @param {Record<string, unknown>|null} [props] @param {...unknown} children
 * @returns {HTMLElement}
 */
export function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  const { value, ...rest } = props ?? {};
  for (const [key, val] of Object.entries(rest)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'class') el.className = String(val);
    else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2), val);
    else el.setAttribute(key, val === true ? '' : String(val));
  }
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  if (value !== undefined && value !== null) el.value = String(value);
  return el;
}

/**
 * A decorative line icon (hidden from screen readers: the button around it carries the name).
 * @param {keyof typeof ICON_PATHS} name @returns {SVGSVGElement}
 */
export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [key, val] of Object.entries({ viewBox: '0 0 24 24', width: '20', height: '20', class: 'icon', 'aria-hidden': 'true', focusable: 'false' })) {
    svg.setAttribute(key, val);
  }
  for (const d of ICON_PATHS[name] ?? []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/**
 * An SVG element: svgEl('circle', { cx: 10, r: 4 }). Attributes only, never markup.
 * @param {string} tag @param {Record<string, string|number|null|undefined>} [attrs] @param {...Node} children
 * @returns {SVGElement}
 */
export function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== undefined && val !== null) el.setAttribute(key, String(val));
  }
  for (const child of children.flat(Infinity)) if (child) el.append(child);
  return el;
}

/** A labelled form field: label text, the control, then an optional hint. */
export function field(labelText, control, hint) {
  return h('label', { class: 'field' },
    h('span', { class: 'field-label' }, labelText),
    control,
    typeof hint === 'string' ? h('small', { class: 'hint' }, hint) : hint);
}

/** @param {string} message @param {'info'|'error'} [tone] */
export function showToast(message, tone = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, TOAST_MS[tone] ?? TOAST_MS.info);
}

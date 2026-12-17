/**
 * One bottom sheet, reused: an account's details and Settings slide up in it.
 * A native <dialog> opened with showModal(), so focus stays inside and Esc closes it.
 * Back (the browser's, or the Android app's) closes it too, through one history entry.
 * Dragging the handle down, or a flick, dismisses it.
 */
import { h, icon } from './dom.js';

const DISMISS_PX = 120;
const FLICK_PX_PER_MS = 0.65;
const NO_DRAG = 'button, a, input, label, select, textarea';

let dialog = null;
let body = null;
let onClosed = null;
let pushed = false; // this page added a history entry for the open sheet
let closing = false; // history.back() is on its way: a second close must not pop the board too

// A reload while a sheet was open (or the Android app restoring itself) lands on the sheet's
// history entry: step back onto the board's own entry, so Back never needs two presses.
if (window.history.state?.sheet) window.history.back();

function finishClose() {
  pushed = false;
  closing = false;
  if (!dialog?.open) return;
  dialog.close();
  const done = onClosed;
  onClosed = null;
  if (done) done();
}

/** Closes the open sheet, through history when it added an entry, so Back stays in step. */
export function closeSheet() {
  if (!dialog?.open || closing) return;
  if (!pushed) {
    finishClose();
    return;
  }
  closing = true;
  window.history.back(); // popstate finishes the close
}

/** @returns {boolean} */
export const isSheetOpen = () => Boolean(dialog?.open);

function attachDrag(target) {
  let startY = null;
  let startT = 0;
  let dy = 0;
  target.addEventListener('pointerdown', (event) => {
    const inHandle = event.target.closest('.sheet-grabber, .sheet-head');
    if (event.button !== 0 || !inHandle || event.target.closest(NO_DRAG)) return;
    startY = event.clientY;
    startT = event.timeStamp;
    dy = 0;
    target.setPointerCapture(event.pointerId);
    target.dataset.dragging = 'true';
  });
  target.addEventListener('pointermove', (event) => {
    if (startY === null) return;
    dy = Math.max(0, event.clientY - startY);
    target.style.setProperty('--drag', `${dy}px`);
  });
  const end = (event) => {
    if (startY === null) return;
    const flick = dy / Math.max(1, event.timeStamp - startT) > FLICK_PX_PER_MS;
    startY = null;
    delete target.dataset.dragging;
    if (event.type === 'pointerup' && (dy > DISMISS_PX || flick)) closeSheet();
    target.style.removeProperty('--drag');
  };
  target.addEventListener('pointerup', end);
  target.addEventListener('pointercancel', end);
}

function ensureDialog() {
  if (dialog) return;
  body = h('div', { class: 'sheet-body' });
  dialog = h('dialog', { class: 'sheet' }, h('div', { class: 'sheet-grabber', 'aria-hidden': 'true' }), body);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSheet();
  });
  // A click on the dialog itself, not its content, is a click on the dimmed page around it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeSheet();
  });
  window.addEventListener('popstate', finishClose);
  attachDrag(dialog);
  document.body.append(dialog);
}

/**
 * The sheet's title bar: a title, an optional line under it, and a close button.
 * @param {{ title: string, subtitle?: string|null, closeLabel?: string }} input
 * @returns {HTMLElement}
 */
export function sheetHead({ title, subtitle = null, closeLabel = 'Close' }) {
  return h('header', { class: 'sheet-head' },
    h('div', { class: 'sheet-heading' },
      h('h2', { class: 'sheet-title' }, title),
      subtitle && h('p', { class: 'sheet-subtitle' }, subtitle)),
    closeLabel === 'Done'
      ? h('button', { type: 'button', class: 'sheet-done', onclick: closeSheet }, 'Done')
      : h('button', { type: 'button', class: 'orb orb-small', 'aria-label': closeLabel, onclick: closeSheet }, icon('close')));
}

/**
 * @param {{ label: string, content: HTMLElement, onClose?: Function }} input
 *   label: what a screen reader announces for the sheet
 */
export function openSheet({ label, content, onClose }) {
  ensureDialog();
  if (dialog.open && onClosed) onClosed();
  dialog.setAttribute('aria-label', label);
  body.replaceChildren(content);
  onClosed = onClose ?? null;
  if (dialog.open) return;
  dialog.showModal();
  dialog.scrollTop = 0;
  window.history.pushState({ ...(window.history.state ?? {}), sheet: true }, '');
  pushed = true;
}

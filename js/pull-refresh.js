/**
 * Pull to refresh, for touch screens. Pull down from the very top: the page follows the
 * finger with resistance and the orb above it turns; let go past the line to sync, and the
 * orb spins until the sync is done. css/board.css reads --pull and the data-* states.
 */

const THRESHOLD_PX = 70;
const MAX_PX = 118;
const RESISTANCE = 0.5;
const HOLD_PX = 58;

/**
 * @param {{ indicator: HTMLElement, onRefresh: () => Promise<unknown>, isBlocked: () => boolean }} input
 *   isBlocked: true while pulling must do nothing (a sheet is open, nothing to sync)
 */
export function attachPullToRefresh({ indicator, onRefresh, isBlocked }) {
  const root = document.documentElement;
  let startY = null;
  let pull = 0;
  let busy = false;

  const show = (px) => {
    root.style.setProperty('--pull', `${px}px`);
    indicator.style.setProperty('--pull-progress', String(Math.min(1, px / THRESHOLD_PX)));
    indicator.dataset.armed = px >= THRESHOLD_PX ? 'true' : 'false';
  };

  const release = () => {
    startY = null;
    delete root.dataset.pulling;
  };

  window.addEventListener('touchstart', (event) => {
    if (busy || event.touches.length !== 1 || window.scrollY > 0 || isBlocked()) return;
    startY = event.touches[0].clientY;
    pull = 0;
  }, { passive: true });

  window.addEventListener('touchmove', (event) => {
    if (startY === null) return;
    const dy = event.touches[0].clientY - startY;
    if (dy <= 0 || window.scrollY > 0) {
      release();
      show(0);
      return;
    }
    pull = Math.min(MAX_PX, dy * RESISTANCE);
    root.dataset.pulling = 'true';
    show(pull);
  }, { passive: true });

  window.addEventListener('touchcancel', () => {
    release();
    show(0);
  });

  window.addEventListener('touchend', async () => {
    if (startY === null) return;
    release();
    if (pull < THRESHOLD_PX) {
      show(0);
      return;
    }
    busy = true;
    root.dataset.refreshing = 'true';
    show(HOLD_PX);
    try {
      await onRefresh();
    } finally {
      busy = false;
      delete root.dataset.refreshing;
      show(0);
    }
  });
}

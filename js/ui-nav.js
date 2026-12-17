/**
 * The large title. While "Quotas" sits big at the top of the page the bar above it is clear;
 * once the title scrolls under the bar, the bar turns to glass and shows the title small.
 */

/** @param {HTMLElement} title the large h1 @param {HTMLElement} nav the sticky bar */
export function watchLargeTitle(title, nav) {
  if (!('IntersectionObserver' in window)) {
    nav.dataset.compact = 'true';
    return;
  }
  const observer = new IntersectionObserver(([entry]) => {
    nav.dataset.compact = entry.isIntersecting ? 'false' : 'true';
  }, { rootMargin: `-${nav.offsetHeight}px 0px 0px 0px`, threshold: 0 });
  observer.observe(title);
}

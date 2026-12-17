/**
 * Activity rings: one ring per limit, outermost first, each filled to what is left.
 * Ring colours come from the current glass style (css/styles.css), through gradients kept in
 * one shared <defs> block, so every ring on the page points at the same definitions.
 */
import { h, svgEl } from './dom.js';

/** At most three rings fit inside one another and stay readable. */
export const MAX_RINGS = 3;
const DEFS_ID = 'ring-defs';
/** The chart's line gradients run across its whole width (see js/ui-chart.js CHART_WIDTH). */
const CHART_WIDTH = 300;

const isOver = (status) => status.state === 'ended' || status.state === 'expired';

/** What a ring shows: % left, or nothing when there is no reading or the window is over. */
export function ringValue(status) {
  if (isOver(status) || status.leftPct === null || status.leftPct === undefined) return null;
  return Math.max(0, Math.min(100, status.leftPct));
}

function stops(prefix, n) {
  return [
    svgEl('stop', { offset: '0', class: `${prefix}-a${n}` }),
    svgEl('stop', { offset: '1', class: `${prefix}-b${n}` }),
  ];
}

/** Adds the shared gradients once. Kept rendered (not display:none), or some browsers drop them. */
export function ensureRingDefs() {
  if (document.getElementById(DEFS_ID)) return;
  const gradients = [1, 2, 3].flatMap((n) => [
    svgEl('linearGradient', { id: `ring-g${n}`, x1: '0', y1: '0', x2: '1', y2: '1' }, stops('stop', n)),
    svgEl('linearGradient', {
      id: `chart-g${n}`, gradientUnits: 'userSpaceOnUse', x1: '0', y1: '0', x2: String(CHART_WIDTH), y2: '0',
    }, stops('stop', n)),
    svgEl('linearGradient', { id: `area-g${n}`, x1: '0', y1: '0', x2: '0', y2: '1' },
      svgEl('stop', { offset: '0', class: `area-a${n}` }),
      svgEl('stop', { offset: '1', class: `area-b${n}` })),
  ]);
  const defs = svgEl('svg', { id: DEFS_ID, class: 'svg-defs', width: '0', height: '0', 'aria-hidden': 'true', focusable: 'false' },
    svgEl('defs', {}, gradients));
  document.body.append(defs);
}

/**
 * @param {Array<{ status: object }>} limits in the plan's order (5-hour before weekly)
 * @param {{ size?: number, stroke?: number, gap?: number, draw?: boolean }} [options]
 *   draw: sweep the rings in, for the moment they first appear
 * @returns {SVGSVGElement} decorative: the numbers beside it carry the same values as text
 */
export function rings(limits, { size = 84, stroke = 9, gap = 3, draw = false } = {}) {
  ensureRingDefs();
  const centre = size / 2;
  const shown = limits.slice(0, MAX_RINGS);
  const circles = shown.flatMap((limit, i) => {
    const r = centre - stroke / 2 - i * (stroke + gap);
    const value = ringValue(limit.status);
    const track = svgEl('circle', { class: `ring-track ring-track-${i + 1}`, cx: centre, cy: centre, r, 'stroke-width': stroke });
    if (value === null) return [track];
    const arc = svgEl('circle', {
      class: `ring-value ring-${i + 1}`, cx: centre, cy: centre, r, 'stroke-width': stroke,
      pathLength: '100', transform: `rotate(-90 ${centre} ${centre})`,
    });
    // A hair above zero still shows a dot, as Apple's rings do.
    arc.style.setProperty('--pct', String(Math.max(value, 0.5)));
    return [track, arc];
  });
  return svgEl('svg', {
    class: 'rings', viewBox: `0 0 ${size} ${size}`, width: size, height: size,
    'aria-hidden': 'true', focusable: 'false', 'data-draw': draw ? 'true' : null,
  }, circles);
}

/** A coloured dot matching a limit's ring; limits past the third ring get a plain one. */
export const ringDot = (index) => h('span', {
  class: index < MAX_RINGS ? `dot dot-${index + 1}` : 'dot', 'aria-hidden': 'true',
});

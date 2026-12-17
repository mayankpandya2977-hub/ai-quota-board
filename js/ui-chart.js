/**
 * The detail sheet's chart for one limit: what was left over the last 7 days. One line per
 * window (a reset starts a new one), a soft area under each, day lines and weekday labels.
 * Draws js/history.js usageSeries output; the colours are the limit's ring colours.
 */
import { h, svgEl } from './dom.js';

export const CHART_WIDTH = 300;
const CHART_HEIGHT = 100;
const PAD = 5;
const GRID = Object.freeze([100, 50, 0]);
/** A day needs at least this share of itself on the chart to get a label. */
const MIN_LABELLED_DAY = 0.5;

const spanOf = (series) => series.to.getTime() - series.from.getTime();
const xOf = (series, at) => ((at.getTime() - series.from.getTime()) / spanOf(series)) * CHART_WIDTH;
const yOf = (leftPct) => PAD + ((100 - leftPct) / 100) * (CHART_HEIGHT - 2 * PAD);
const fix = (n) => n.toFixed(2);

function linePath(series, seg) {
  if (seg.length === 1) {
    const x = xOf(series, seg[0].at);
    const y = yOf(seg[0].leftPct);
    return `M${fix(x - 1.5)} ${fix(y)}L${fix(x + 1.5)} ${fix(y)}`;
  }
  return seg.map((p, i) => `${i ? 'L' : 'M'}${fix(xOf(series, p.at))} ${fix(yOf(p.leftPct))}`).join('');
}

function areaPath(series, seg) {
  const first = xOf(series, seg[0].at);
  const last = xOf(series, seg.at(-1).at);
  return `${linePath(series, seg)}L${fix(last)} ${CHART_HEIGHT}L${fix(first)} ${CHART_HEIGHT}Z`;
}

/** Local midnights inside the span. */
function midnights(series) {
  const out = [];
  const day = new Date(series.from);
  day.setHours(24, 0, 0, 0);
  while (day < series.to) {
    out.push(new Date(day));
    day.setDate(day.getDate() + 1);
  }
  return out;
}

function dayLabels(series, marks) {
  const edges = [series.from, ...marks, series.to];
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const dayMs = spanOf(series) / Math.max(1, edges.length - 1);
  return edges.slice(0, -1)
    .map((start, i) => ({ start, end: edges[i + 1] }))
    .filter(({ start, end }) => (end - start) >= MIN_LABELLED_DAY * Math.min(dayMs, 24 * 3600e3))
    .map(({ start, end }) => {
      const label = h('span', { class: 'chart-day' }, weekday.format(start));
      label.style.setProperty('--x', fix(((xOf(series, start) + xOf(series, end)) / 2 / CHART_WIDTH) * 100));
      return label;
    });
}

function describe(label, segments) {
  const points = segments.flat();
  const lowest = Math.round(Math.min(...points.map((p) => p.leftPct)));
  return `${label}, last 7 days: ${points.length} readings, lowest ${lowest}% left.`;
}

/**
 * @param {{ from: Date, to: Date, segments: Array<Array<{ at: Date, leftPct: number }>> }} series
 * @param {{ index: number, label: string }} options index: the limit's ring (0 = outermost)
 * @returns {HTMLElement}
 */
export function usageChart(series, { index, label }) {
  if (series.segments.length === 0) return h('p', { class: 'chart-empty' }, 'No readings in the last 7 days.');
  const n = Math.min(index, 2) + 1;
  const marks = midnights(series);
  const grid = GRID.map((v) => svgEl('line', { class: 'chart-grid', x1: 0, x2: CHART_WIDTH, y1: fix(yOf(v)), y2: fix(yOf(v)) }));
  const days = marks.map((m) => svgEl('line', {
    class: 'chart-daymark', x1: fix(xOf(series, m)), x2: fix(xOf(series, m)), y1: 0, y2: CHART_HEIGHT,
  }));
  const areas = series.segments.filter((seg) => seg.length > 1)
    .map((seg) => svgEl('path', { class: `chart-area chart-area-${n}`, d: areaPath(series, seg) }));
  const lines = series.segments.map((seg) => svgEl('path', { class: `chart-line chart-line-${n}`, d: linePath(series, seg) }));
  const yLabels = GRID.map((v) => {
    const tick = h('span', { class: 'chart-tick' }, v === 0 ? '0' : `${v}%`);
    tick.style.setProperty('--y', fix((yOf(v) / CHART_HEIGHT) * 100));
    return tick;
  });
  return h('figure', { class: 'chart', role: 'img', 'aria-label': describe(label, series.segments) },
    h('div', { class: 'chart-plot' },
      svgEl('svg', {
        class: 'chart-svg', viewBox: `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`, preserveAspectRatio: 'none',
        'aria-hidden': 'true', focusable: 'false',
      }, grid, days, areas, lines),
      yLabels),
    h('div', { class: 'chart-days', 'aria-hidden': 'true' }, dayLabels(series, marks)));
}

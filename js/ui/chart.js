/**
 * Dependency-free SVG area chart for daily usage series (profile page) — a
 * small purpose-built renderer. All state lives inside the container —
 * teardown is simply discarding it, which popups do.
 */
import { escapeHtml } from '../core/dom.js';

const W = 640;
const H = 240;
const M = { top: 14, right: 14, bottom: 28, left: 58 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

let gradientSeq = 0;

/** Smallest "nice" max (1/2/2.5/5 × 10ⁿ) ≥ value, so grid labels stay round. */
function niceCeil(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * base >= value) return m * base;
  }
  return 10 * base;
}

export function renderUsageChart(container, {
  points = [],
  formatValue = String,
  formatTick = formatValue,
  formatDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  color = '#3b82f6',
} = {}) {
  container.classList.add('relative');

  const series = points.filter((p) => Number.isFinite(p?.t) && Number.isFinite(p?.v));
  if (series.length < 2) {
    container.innerHTML = `
      <div class="flex h-48 items-center justify-center text-sm text-slate-500">
        Not enough data for the last 30 days yet.
      </div>
    `;
    return;
  }

  const n = series.length;
  const xStep = PLOT_W / (n - 1);
  const xAt = (i) => M.left + i * xStep;
  const yMax = niceCeil(Math.max(...series.map((p) => p.v), 0));
  const yAt = (v) => M.top + PLOT_H * (1 - v / yMax);
  const baseY = M.top + PLOT_H;

  const gradientId = `chart-fill-${++gradientSeq}`;
  const line = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(2)},${yAt(p.v).toFixed(2)}`).join('');
  const area = `${line}L${xAt(n - 1).toFixed(2)},${baseY}L${M.left},${baseY}Z`;

  const grid = [0, 1, 2, 3, 4]
    .map((i) => {
      const v = (yMax * i) / 4;
      const y = yAt(v);
      return `
        <line x1="${M.left}" y1="${y}" x2="${W - M.right}" y2="${y}" stroke="rgb(148 163 184 / 0.12)" stroke-width="1" ${i === 0 ? 'stroke-opacity="1" stroke="rgb(148 163 184 / 0.25)"' : ''}/>
        <text x="${M.left - 8}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="rgb(148 163 184 / 0.85)">${escapeHtml(formatTick(v))}</text>
      `;
    })
    .join('');

  const xTicks = [0, 1, 2, 3, 4]
    .map((i) => {
      const index = Math.round((i * (n - 1)) / 4);
      return `<text x="${xAt(index)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="rgb(148 163 184 / 0.85)">${escapeHtml(formatDate(series[index].t))}</text>`;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="block w-full" role="img" aria-label="Usage chart">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28"></stop>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.02"></stop>
        </linearGradient>
      </defs>
      ${grid}
      ${xTicks}
      <path d="${area}" fill="url(#${gradientId})"></path>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>
      <g data-crosshair opacity="0" style="transition: opacity 120ms ease">
        <line data-rule y1="${M.top}" y2="${baseY}" stroke="rgb(255 255 255 / 0.25)" stroke-width="1"></line>
        <circle data-dot r="4" fill="${color}" stroke="rgb(13 20 36)" stroke-width="2"></circle>
      </g>
      <rect data-overlay x="${M.left}" y="${M.top}" width="${PLOT_W}" height="${PLOT_H}" fill="transparent"></rect>
    </svg>
    <div data-tooltip class="pointer-events-none absolute z-10 hidden -translate-x-1/2 rounded-lg border border-white/10 bg-surface-overlay px-2.5 py-1.5 text-center shadow-md whitespace-nowrap">
      <div data-tooltip-value class="text-xs font-semibold text-white"></div>
      <div data-tooltip-date class="text-[10px] text-slate-400"></div>
    </div>
  `;

  const svg = container.querySelector('svg');
  const overlay = container.querySelector('[data-overlay]');
  const crosshair = container.querySelector('[data-crosshair]');
  const rule = container.querySelector('[data-rule]');
  const dot = container.querySelector('[data-dot]');
  const tooltip = container.querySelector('[data-tooltip]');
  const tooltipValue = container.querySelector('[data-tooltip-value]');
  const tooltipDate = container.querySelector('[data-tooltip-date]');

  function showAt(index) {
    const point = series[index];
    const x = xAt(index);
    const y = yAt(point.v);
    rule.setAttribute('x1', x);
    rule.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    crosshair.setAttribute('opacity', '1');
    tooltipValue.textContent = formatValue(point.v);
    tooltipDate.textContent = formatDate(point.t);
    // Clamped near the edges so the tooltip never overflows the popup.
    const xPercent = (x / W) * 100;
    const clamped = Math.max(9, Math.min(91, xPercent));
    tooltip.style.left = `${clamped}%`;
    tooltip.style.top = `${Math.max(0, (y / H) * 100 - 13)}%`;
    tooltip.classList.remove('hidden');
  }

  function hide() {
    crosshair.setAttribute('opacity', '0');
    tooltip.classList.add('hidden');
  }

  overlay.addEventListener('pointermove', (event) => {
    const box = svg.getBoundingClientRect();
    if (box.width === 0) return;
    const svgX = ((event.clientX - box.left) / box.width) * W;
    const index = Math.max(0, Math.min(n - 1, Math.round((svgX - M.left) / xStep)));
    showAt(index);
  });
  overlay.addEventListener('pointerleave', hide);
  overlay.addEventListener('pointerdown', (event) => {
    // Touch: there is no hover, so a tap pins the tooltip on the nearest day.
    const box = svg.getBoundingClientRect();
    if (box.width === 0) return;
    const svgX = ((event.clientX - box.left) / box.width) * W;
    const index = Math.max(0, Math.min(n - 1, Math.round((svgX - M.left) / xStep)));
    showAt(index);
  });
}

/**
 * Non-interactive area chart for stat tiles: same series, stripped of axes,
 * grid and crosshair — pure decoration (the tile opens the full chart), so
 * it stays aria-hidden. preserveAspectRatio="none" fills any tile width;
 * vector-effect keeps the stroke from distorting.
 */
export function renderSparkline(container, { points = [], color = '#3b82f6' } = {}) {
  const series = points.filter((p) => Number.isFinite(p?.v));
  if (series.length < 2) {
    container.innerHTML = '';
    return;
  }

  const SW = 300;
  const SH = 56;
  const PAD = 3;
  const n = series.length;
  const xAt = (i) => PAD + (i * (SW - PAD * 2)) / (n - 1);
  const yMax = Math.max(...series.map((p) => p.v), 0) || 1; // all-zero -> flat line on the baseline
  const yAt = (v) => PAD + (SH - PAD * 2) * (1 - v / yMax);
  const baseY = SH - 1;

  const gradientId = `spark-fill-${++gradientSeq}`;
  const line = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(2)},${yAt(p.v).toFixed(2)}`).join('');
  const area = `${line}L${xAt(n - 1).toFixed(2)},${baseY}L${xAt(0).toFixed(2)},${baseY}Z`;
  const last = series[n - 1];

  container.innerHTML = `
    <svg viewBox="0 0 ${SW} ${SH}" preserveAspectRatio="none" class="block h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.25"></stop>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.02"></stop>
        </linearGradient>
      </defs>
      <path d="${area}" fill="url(#${gradientId})"></path>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"></path>
      <circle cx="${xAt(n - 1).toFixed(2)}" cy="${yAt(last.v).toFixed(2)}" r="3" fill="${color}"></circle>
    </svg>
  `;
}

/** Stat summary under a chart — 'flow' mode shows totals, otherwise the latest value. */
export function chartStatsHtml(series, formatValue, { mode = 'flow' } = {}) {
  const values = series.map((p) => p.v);
  const peak = Math.max(...values, 0);
  const total = values.reduce((sum, v) => sum + v, 0);
  const average = values.length ? total / values.length : 0;
  const latest = values[values.length - 1] ?? 0;

  const stats =
    mode === 'flow'
      ? [
          { label: '30-day total', value: total },
          { label: 'Peak day', value: peak },
          { label: 'Daily average', value: average },
        ]
      : [
          { label: 'Current', value: latest },
          { label: 'Peak', value: peak },
          { label: 'Daily average', value: average },
        ];

  return `
    <div class="mt-4 grid grid-cols-3 gap-2">
      ${stats
        .map(
          (stat) => `
            <div class="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-center">
              <div class="truncate text-sm font-semibold text-white" title="${escapeHtml(formatValue(stat.value))}">${escapeHtml(formatValue(stat.value))}</div>
              <div class="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">${escapeHtml(stat.label)}</div>
            </div>
          `
        )
        .join('')}
    </div>
  `;
}

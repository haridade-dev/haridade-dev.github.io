/**
 * Legal-page chrome (/terms, /privacy, /abusepolicy): sections render as
 * NUMBERED cards — the numbers are visible because the texts cross-reference
 * them ("the address listed in Section 1"). Helpers are marginless by design:
 * legalPage() stacks them with a space-y wrapper, so they never fight each
 * other's spacing.
 */
import { icon } from '../core/dom.js';

/** Same visual language as rendered markdown links (.md-desc a). */
export function legalLink(href, label) {
  const external = href.startsWith('http');
  return `<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''} class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300 hover:decoration-brand-300">${label}</a>`;
}

export function legalP(html) {
  return `<p class="text-sm leading-relaxed text-slate-300">${html}</p>`;
}

export function legalKv(rows) {
  return `
    <div class="space-y-2 rounded-xl bg-white/[0.04] p-4 text-sm ring-1 ring-white/10">
      ${rows
        .map(
          ([label, value]) => `
            <div class="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <span class="shrink-0 text-slate-400 sm:w-32">${label}</span>
              <span class="text-white">${value}</span>
            </div>`
        )
        .join('')}
    </div>`;
}

export function legalNote(html) {
  return `<div class="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">${legalP(html)}</div>`;
}

export function legalDefs(items) {
  return `
    <div class="space-y-3 text-sm">
      ${items
        .map(
          ([term, definition]) => `
            <div class="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
              <span class="shrink-0 font-medium text-brand-400 sm:w-28">${term}</span>
              <span class="leading-relaxed text-slate-300">${definition}</span>
            </div>`
        )
        .join('')}
    </div>`;
}

export function legalSub(title, iconName, iconClass = 'text-slate-400') {
  return `<h3 class="flex items-center gap-1.5 text-sm font-medium text-white">${iconName ? icon(iconName, `size-4 ${iconClass}`) : ''}${title}</h3>`;
}

export function legalIconList(items) {
  return `
    <ul class="space-y-3 text-sm">
      ${items
        .map(
          ([iconName, html]) => `
            <li class="flex items-start gap-2.5">
              ${icon(iconName, 'mt-0.5 size-4 shrink-0 text-slate-500')}
              <span class="leading-relaxed text-slate-300">${html}</span>
            </li>`
        )
        .join('')}
    </ul>`;
}

export function legalDiscList(items) {
  return `
    <ul class="list-disc space-y-1 pl-5 text-sm text-slate-300 marker:text-slate-500">
      ${items.map((item) => `<li>${item}</li>`).join('')}
    </ul>`;
}

/** `color` is a full literal class at the call site so Tailwind's static scan picks it up. */
export function legalBorderBlock(title, text, color = 'border-red-500/70') {
  return `
    <div class="border-l-2 ${color} pl-4">
      <h3 class="mb-1 text-sm font-medium text-white">${title}</h3>
      <p class="text-sm leading-relaxed text-slate-400">${text}</p>
    </div>`;
}

/**
 * First column renders slightly brighter — it is the row label. The table
 * keeps a minimum width and scrolls horizontally rather than crushing its
 * columns on narrow screens.
 */
export function legalTable(headers, rows) {
  return `
    <div class="overflow-x-auto rounded-xl ring-1 ring-white/10">
      <table class="w-full min-w-[34rem] text-left text-sm">
        <thead>
          <tr class="bg-white/[0.06]">
            ${headers.map((header) => `<th class="p-3 font-medium text-white">${header}</th>`).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-white/[0.06]">
          ${rows
            .map(
              (cells) => `
                <tr>
                  ${cells
                    .map(
                      (cell, index) =>
                        `<td class="p-3 align-top leading-relaxed ${index === 0 ? 'text-slate-300' : 'text-slate-400'}">${cell}</td>`
                    )
                    .join('')}
                </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}

export function legalCardGrid(items) {
  return `
    <div class="grid gap-4 sm:grid-cols-2">
      ${items
        .map(
          ([iconName, title, text]) => `
            <div class="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
              <h3 class="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-white">${iconName ? icon(iconName, 'size-4 shrink-0 text-brand-400') : ''}${title}</h3>
              <p class="text-sm leading-relaxed text-slate-400">${text}</p>
            </div>`
        )
        .join('')}
    </div>`;
}

export function legalPage({ icon: iconName, title, description, intro, sections }) {
  return {
    title,
    description,
    render() {
      return `
        <div class="mx-auto max-w-4xl">
          <header class="mb-10 text-center sm:mb-12">
            <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
              ${icon(iconName, 'size-7')}
            </span>
            <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">${title}</h1>
            <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">${intro}</p>
          </header>

          <div class="space-y-5">
            ${sections
              .map(
                (section, index) => `
                  <section class="panel p-5 sm:p-8">
                    <h2 class="mb-4 flex items-center gap-2.5 text-lg font-semibold text-white">
                      ${icon(section.icon, 'size-5 shrink-0 text-brand-400')}
                      <span><span class="text-brand-400">${index + 1}.</span> ${section.title}</span>
                    </h2>
                    <div class="space-y-4">
                      ${section.body}
                    </div>
                  </section>`
              )
              .join('')}
          </div>
        </div>
      `;
    },
  };
}

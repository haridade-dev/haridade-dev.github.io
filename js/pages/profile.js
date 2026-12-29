import { escapeHtml, formatBytes, formatCount, formatDate, icon, refreshIcons } from '../core/dom.js';
import { IS_PROD_HOST } from '../core/config.js';
import { navigate } from '../core/navigation.js';
import { store, getActiveAccount } from '../accounts/accountStore.js';
import {
  accountsReady,
  initAccounts,
  logoutAccount,
  refreshActiveAccountRaw,
} from '../accounts/accountService.js';
import {
  accountDisplayName,
  accountIconUrl,
  accountTierBadge,
  isGuestAccount,
  subscriptionProviderLabel,
} from '../accounts/identity.js';
import { api, ApiError } from '../services/api.js';
import { openCreditCheckout } from '../checkout/checkout.js';
import {
  openCancelSubscriptionPopup,
  openConvertToSubscriptionPopup,
  openExtendSubscriptionPopup,
  openManageSubscriptionPopup,
  openSwitchToPaygPopup,
  subscriptionExpired,
  subscriptionGraceEnd,
} from '../checkout/planManagement.js';
import {
  UPLOAD_PROXY_AUTO,
  UPLOAD_REGIONS,
  getUploadProxy,
  setUploadProxy,
  regionById,
} from '../uploads/uploadRegions.js';
import {
  THUMBNAIL_SIZES,
  getShowThumbnails,
  setShowThumbnails,
  getThumbnailSize,
  setThumbnailSize,
  PAGE_SIZES,
  DEFAULT_PAGE_SIZE,
  isPremiumPageSize,
  getPageSize,
  setPageSize,
} from '../files/displayPrefs.js';
import { showPremiumUpsell } from '../ui/premiumUpsell.js';
import { toast } from '../ui/toast.js';
import { popup } from '../ui/popup.js';
import { renderUsageChart, renderSparkline, chartStatsHtml } from '../ui/chart.js';

const FREE_TRAFFIC_LIMIT_30D = 1_000_000_000_000;

const METRIC_COLORS = { traffic: '#60a5fa', storage: '#fb923c', credit: '#34d399' };

function last30Days() {
  const now = new Date();
  const days = [];
  for (let i = 29; i >= 0; i--) {
    days.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
  }
  return days;
}

function flattenDated(tree) {
  const map = new Map();
  if (!tree || typeof tree !== 'object') return map;
  for (const [year, months] of Object.entries(tree)) {
    for (const [month, days] of Object.entries(months ?? {})) {
      for (const [day, entry] of Object.entries(days ?? {})) {
        const date = new Date(Number(year), Number(month) - 1, Number(day));
        if (!Number.isNaN(date.getTime())) map.set(date.toDateString(), entry);
      }
    }
  }
  return map;
}

const sumTrafficEntry = (entry) =>
  (entry?.trafficDirectGenerated ?? 0) + (entry?.trafficReqDownloaded ?? 0) + (entry?.trafficWebDownloaded ?? 0);

/**
 * 30-day series, one point per day. Today is read from statsCurrent because
 * it is not in the history yet; credit days without a settled balance are
 * skipped entirely — charting them as 0 would show a bogus balance drop.
 */
export function dailySeries(account, metric) {
  const days = last30Days();
  const todayKey = days[days.length - 1].toDateString();

  if (metric === 'traffic') {
    if (account.tier === 'premium') {
      const history = flattenDated(account.statsHistory);
      return days.map((day) => ({
        t: day.getTime(),
        v: day.toDateString() === todayKey
          ? sumTrafficEntry(account.statsCurrent)
          : sumTrafficEntry(history.get(day.toDateString())),
      }));
    }
    const ipTraffic = flattenDated(account.ipTraffic); // entries are plain byte counts (or ipTraffic = 0)
    return days.map((day) => ({ t: day.getTime(), v: Number(ipTraffic.get(day.toDateString())) || 0 }));
  }

  if (metric === 'storage') {
    const history = flattenDated(account.statsHistory);
    return days.map((day) => ({
      t: day.getTime(),
      v: day.toDateString() === todayKey
        ? (account.statsCurrent?.storage ?? 0)
        : (history.get(day.toDateString())?.storage ?? 0),
    }));
  }

  if (metric === 'credit') {
    const history = flattenDated(account.creditConsumption);
    return days
      .filter((day) => history.has(day.toDateString())) // settled days only — see above
      .map((day) => ({ t: day.getTime(), v: Number(history.get(day.toDateString())?.credit) || 0 }));
  }

  return [];
}

export function trafficUsed30d(account, hasRaw) {
  if (account.tier !== 'premium' && !hasRaw) return null;
  return dailySeries(account, 'traffic').reduce((sum, point) => sum + point.v, 0);
}

export function creditSpent30d(account) {
  const window = new Set(last30Days().map((day) => day.toDateString()));
  let total = 0;
  for (const [key, entry] of flattenDated(account.creditConsumption)) {
    if (window.has(key)) total += Number(entry?.totalCreditCost) || 0;
  }
  return total;
}

/**
 * Runway projection: a minimum monthly charge applies, so the burn rate can
 * never drop below it — project with the worse of the two.
 */
export function creditRunway(account) {
  const credit = Number(account.credit) || 0;
  if (credit <= 0) return null;
  const spent = creditSpent30d(account);
  const minDaily = (Number(account.creditMinMonthlyPrice) || 5) / 30;
  const dailyBurn = Math.max(spent / 30, minDaily);
  if (dailyBurn <= 0) return null;
  const days = credit / dailyBurn;
  if (days >= 730) return { text: 'over 2 years of credit left at the current rate', tone: 'text-emerald-400' };
  if (days >= 60) return { text: `≈ ${Math.round(days / 30)} months of credit left at the current rate`, tone: 'text-emerald-400' };
  if (days >= 21) return { text: `≈ ${Math.round(days / 7)} weeks of credit left at the current rate`, tone: 'text-amber-400' };
  const rounded = Math.max(1, Math.round(days));
  return { text: `≈ ${rounded} day${rounded > 1 ? 's' : ''} of credit left at the current rate`, tone: 'text-red-400' };
}

let view = null;

function badgeHtml(account) {
  const badge = accountTierBadge(account);
  return `
    <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${badge.classes}">
      ${icon(badge.icon, 'size-3.5')} ${badge.label}
    </span>
    ${account.isAdmin === true ? `
    <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/25">
      ${icon('shield-check', 'size-3.5')} Admin
    </span>` : ''}
  `;
}

function barHtml(fraction, baseClass) {
  if (fraction == null) return '';
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  const cls = pct >= 90 ? 'bg-red-500' : pct >= 75 ? 'bg-amber-500' : baseClass;
  return `
    <div class="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/5">
      <div class="h-full rounded-full ${cls} transition-[width] duration-500" style="width: ${pct}%"></div>
    </div>
  `;
}

function chartButtonHtml(metric, label) {
  return `
    <button type="button" data-chart="${metric}" title="30-day history" aria-label="${label} history"
            class="icon-btn ml-auto size-7 rounded-lg">
      ${icon('chart-line', 'size-4')}
    </button>
  `;
}

/** Empty until paintSparklines() fills it after each paint. */
function sparklineHtml(metric, label) {
  return `
    <button type="button" data-chart="${metric}" data-spark="${metric}"
            title="Open the full 30-day ${label} chart" aria-label="Open the full 30-day ${label} chart"
            class="mt-auto block h-16 w-full cursor-pointer rounded-lg pt-3 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">
    </button>
  `;
}

function bannerHtml(account) {
  const premium = account.tier === 'premium';
  const name = accountDisplayName(account);

  // The single contextual primary action; everything else lives on the plan card.
  const cta = !premium
    ? `<a href="/premium" class="btn-primary">${icon('crown', 'size-4')} Upgrade to Premium</a>`
    : account.premiumType === 'credit'
      ? `<button type="button" data-plan-action="add-credits" class="btn-primary">${icon('plus', 'size-4')} Add credits</button>`
      : subscriptionExpired(account)
        ? `<button type="button" data-plan-action="extend" class="btn-primary">${icon('calendar-clock', 'size-4')} Extend subscription</button>`
        : '';

  return `
    <section class="panel relative overflow-hidden p-5 sm:p-6">
      <div class="relative flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <img src="${accountIconUrl(account)}" alt="" width="64" height="64" draggable="false"
             class="size-16 shrink-0 rounded-full shadow-md shadow-brand-950/40 ring-2 ring-white/15" />
        <div class="min-w-0 flex-1 text-center sm:text-left">
          <div class="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
            <h1 class="max-w-full truncate text-xl font-bold text-white sm:text-2xl">${escapeHtml(name)}</h1>
            ${badgeHtml(account)}
          </div>
          <p class="mt-1.5 flex items-center justify-center gap-1.5 text-xs text-slate-500 sm:justify-start">
            ${icon('calendar-days', 'size-3.5')} Member since ${escapeHtml(formatDate(account.createTime))}
          </p>
        </div>
        <div class="flex shrink-0 flex-col items-center gap-2.5 sm:items-end">
          ${cta}
        </div>
      </div>
    </section>
  `;
}

function buildAlerts(account) {
  const alerts = [];
  const premium = account.tier === 'premium';
  const subscription = premium && account.premiumType !== 'credit';

  if (store.get('syncError')) {
    alerts.push({
      tone: 'warning',
      iconName: 'cloud-off',
      html: `Couldn't refresh the account — showing the last synced data.
             <button type="button" data-refresh class="ml-1">Retry now</button>`,
    });
  }

  if (account.tier === 'guest') {
    alerts.push({
      tone: 'warning',
      iconName: 'timer',
      html: `This temporary guest account only exists in this browser and expires after inactivity.
             The API token below is the only way back in — save it somewhere safe.`,
    });
  } else if (account.tier === 'standard') {
    alerts.push({
      tone: 'info',
      iconName: 'info',
      html: `Files on free accounts are removed after a period of inactivity.
             <a href="/premium">Upgrade to Premium</a> for permanent storage.`,
    });
  }

  if (premium && account.premiumType === 'credit') {
    const credit = Number(account.credit) || 0;
    const sign = account.currencySign ?? '$';
    if (credit <= 0) {
      alerts.push({
        tone: 'danger',
        iconName: 'triangle-alert',
        html: `Your credit balance is empty — Premium benefits deactivate automatically within a few days.
               <a href="/premium">Add credits</a> to keep your plan.`,
      });
    } else if (credit < 5) {
      alerts.push({
        tone: 'warning',
        iconName: 'wallet',
        html: `Your credit balance is running low (${escapeHtml(sign)}${credit.toFixed(2)}).
               <a href="/premium">Add credits</a> to keep Premium active.`,
      });
    }
  }

  if (subscription) {
    const graceEnd = subscriptionGraceEnd(account);
    if (subscriptionExpired(account)) {
      alerts.push({
        tone: 'danger',
        iconName: 'calendar-x',
        html: `Your subscription expired on ${escapeHtml(formatDate(Number(account.subscriptionEndDate)))} —
               Premium ${graceEnd ? `will be deactivated around ${escapeHtml(formatDate(graceEnd))}` : 'will be deactivated soon'} unless you extend it.
               <button type="button" data-plan-action="extend">Extend now</button>`,
      });
    } else if (graceEnd) {
      // External providers carry no end date — the deactivation deadline is the only signal.
      alerts.push({
        tone: 'danger',
        iconName: 'heart-crack',
        html: `Your ${escapeHtml(subscriptionProviderLabel(account.subscriptionProvider))} membership is no longer active —
               Premium will be deactivated around ${escapeHtml(formatDate(graceEnd))} unless you renew.
               <button type="button" data-plan-action="manage-subscription">Manage subscription</button>`,
      });
    }
  }

  // Surface approaching subscription limits here, not as permanent tile noise.
  if (subscription) {
    const storageLimit = Number(account.subscriptionLimitStorage) || 0;
    if (storageLimit > 0) {
      const fraction = (account.statsCurrent?.storage ?? 0) / storageLimit;
      if (fraction >= 0.9) {
        alerts.push({
          tone: 'danger',
          iconName: 'hard-drive',
          html: `Storage is ${Math.round(fraction * 100)}% full — free up space in the
                 <a href="/myfiles">file manager</a> before uploads start failing.`,
        });
      } else if (fraction >= 0.75) {
        alerts.push({
          tone: 'warning',
          iconName: 'hard-drive',
          html: `Storage is ${Math.round(fraction * 100)}% full.`,
        });
      }
    }
    const trafficLimit = Number(account.subscriptionLimitDirectTraffic) || 0;
    const trafficUsed = trafficUsed30d(account, true); // premium: store data suffices
    if (trafficLimit > 0 && trafficUsed != null) {
      const fraction = trafficUsed / trafficLimit;
      if (fraction >= 0.9) {
        alerts.push({
          tone: 'danger',
          iconName: 'gauge',
          html: `The 30-day traffic allowance is ${Math.round(fraction * 100)}% used — downloads will be throttled to a halt once it runs out.`,
        });
      } else if (fraction >= 0.75) {
        alerts.push({
          tone: 'warning',
          iconName: 'gauge',
          html: `The 30-day traffic allowance is ${Math.round(fraction * 100)}% used.`,
        });
      }
    }
  }

  return alerts;
}

function alertRowHtml({ tone, iconName, html }) {
  const chips = {
    info: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
    warning: 'bg-amber-500/10 text-amber-400 ring-amber-500/20',
    danger: 'bg-red-500/10 text-red-400 ring-red-500/20',
  };
  return `
    <div class="flex items-start gap-2.5">
      <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md ring-1 ${chips[tone]}">${icon(iconName, 'size-3')}</span>
      <p class="min-w-0 flex-1 text-xs leading-relaxed text-slate-300 [&_a]:font-semibold [&_a]:text-white [&_a]:underline [&_a]:underline-offset-2 [&_button]:font-semibold [&_button]:text-white [&_button]:underline [&_button]:underline-offset-2">${html}</p>
    </div>
  `;
}

function attentionHtml(account) {
  const alerts = buildAlerts(account);
  if (!alerts.length) return '';
  return `
    <section class="panel flex flex-col gap-1.5 px-3.5 py-3" aria-label="Needs attention">
      ${alerts.map(alertRowHtml).join('')}
    </section>
  `;
}

function tileShellHtml({ chip, iconName, label, extra = '', body }) {
  return `
    <div class="panel flex flex-col p-4 sm:p-5 lg:col-span-2">
      <div class="mb-3 flex items-center gap-2">
        <span class="flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 ${chip}">${icon(iconName, 'size-4')}</span>
        <span class="text-sm font-medium text-slate-300">${label}</span>
        ${extra}
      </div>
      ${body}
    </div>
  `;
}

function storageTileHtml(account) {
  const premium = account.tier === 'premium';
  const subscription = premium && account.premiumType !== 'credit';
  const used = account.statsCurrent?.storage ?? 0;
  const limit = Number(account.subscriptionLimitStorage) || 0;

  return tileShellHtml({
    chip: 'bg-orange-500/10 text-orange-400 ring-orange-500/20',
    iconName: 'hard-drive',
    label: 'Storage',
    // statsHistory exists for premium only — free tiers get no history chart.
    extra: premium ? chartButtonHtml('storage', 'Storage') : '',
    body: `
      <div class="flex flex-wrap items-baseline gap-x-2">
        <span class="text-2xl font-bold tracking-tight text-white">${escapeHtml(formatBytes(used))}</span>
        <span class="text-xs text-slate-500">/ ${subscription ? escapeHtml(formatBytes(limit)) : premium ? 'Unlimited' : 'Temporary'}</span>
      </div>
      ${subscription ? barHtml(limit > 0 ? used / limit : null, 'bg-orange-500') : ''}
      ${premium && !subscription ? `<p class="mt-2 text-[11px] leading-relaxed text-slate-500">Billed ${escapeHtml(account.currencySign ?? '$')}${Number(account.creditStorageRate ?? 3).toFixed(2)} per TB / month.</p>` : ''}
      ${premium ? sparklineHtml('storage', 'storage') : ''}
    `,
  });
}

function trafficTileHtml(account, view) {
  const premium = account.tier === 'premium';
  const subscription = premium && account.premiumType !== 'credit';
  const used = trafficUsed30d(account, Boolean(view.raw));
  const limit = subscription ? Number(account.subscriptionLimitDirectTraffic) || 0 : premium ? 0 : FREE_TRAFFIC_LIMIT_30D;

  const usedHtml = used == null
    ? '<span class="inline-block h-6 w-16 animate-pulse rounded bg-white/10 align-middle"></span>'
    : `<span class="text-2xl font-bold tracking-tight text-white">${escapeHtml(formatBytes(used))}</span>`;

  return tileShellHtml({
    chip: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
    iconName: 'gauge',
    label: 'Traffic',
    extra: `
      ${!premium ? `<span class="cursor-help text-slate-500 transition-colors hover:text-slate-300" title="Free traffic is metered per IP address, not per account — on a shared IP (office, mobile network, VPN) this can include other people's downloads.">${icon('info', 'size-3.5')}</span>` : ''}
      ${used != null ? chartButtonHtml('traffic', 'Traffic') : ''}
    `,
    body: `
      <div class="flex flex-wrap items-baseline gap-x-2">
        ${usedHtml}
        <span class="text-xs text-slate-500">/ ${subscription || !premium ? `${escapeHtml(formatBytes(limit))} <span class="text-slate-600">per 30 days</span>` : 'Unlimited'}</span>
      </div>
      ${barHtml(used != null && limit > 0 ? used / limit : null, 'bg-brand-500')}
      ${premium && !subscription ? `<p class="mt-2 text-[11px] leading-relaxed text-slate-500">Billed ${escapeHtml(account.currencySign ?? '$')}${Number(account.creditTrafficRate ?? 2).toFixed(2)} per TB.</p>` : ''}
      ${used != null ? sparklineHtml('traffic', 'traffic') : ''}
    `,
  });
}

function contentTileHtml(account) {
  const stats = account.statsCurrent ?? {};
  const box = (iconName, color, value, label) => `
    <div class="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-center">
      <span class="mx-auto mb-1.5 flex size-6 items-center justify-center rounded-md ${color}">${icon(iconName, 'size-3.5')}</span>
      <div class="text-lg font-bold text-white">${escapeHtml(formatCount(value))}</div>
      <div class="text-[11px] text-slate-500">${label}</div>
    </div>
  `;
  return tileShellHtml({
    chip: 'bg-sky-500/10 text-sky-400 ring-sky-500/20',
    iconName: 'files',
    label: 'Content',
    body: `
      <div class="mt-auto grid grid-cols-2 gap-2.5 pt-1">
        ${box('file', 'bg-purple-500/10 text-purple-400', stats.fileCount ?? 0, 'Files')}
        ${box('folder', 'bg-amber-500/10 text-amber-400', stats.folderCount ?? 0, 'Folders')}
      </div>
    `,
  });
}

function planRowHtml({ iconName, chip, label, value }) {
  return `
    <div class="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
      <span class="flex min-w-0 items-center gap-2.5">
        <span class="flex size-6.5 shrink-0 items-center justify-center rounded-md ring-1 ${chip}">${icon(iconName, 'size-3.5')}</span>
        <span class="truncate text-xs text-slate-400">${label}</span>
      </span>
      <span class="shrink-0 text-sm font-semibold text-white">${value}</span>
    </div>
  `;
}

function creditPlanHtml(account) {
  const sign = account.currencySign ?? '$';
  const credit = Number(account.credit) || 0;
  const runway = creditRunway(account);
  const hasHistory = account.creditConsumption && Object.keys(account.creditConsumption).length > 0;
  const storageRate = Number(account.creditStorageRate ?? 3).toFixed(2);
  const trafficRate = Number(account.creditTrafficRate ?? 2).toFixed(2);
  const minMonthly = Number(account.creditMinMonthlyPrice ?? 5).toFixed(2);

  return `
    <div class="panel relative flex flex-col overflow-hidden p-5 sm:col-span-2 sm:p-6 lg:col-span-3">
      <div class="relative flex h-full flex-col">
        <div class="mb-3 flex items-center gap-2.5">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            ${icon('crown', 'size-4.5')}
          </span>
          <h3 class="text-base font-semibold text-white">Premium</h3>
          <span class="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/20">Pay-as-you-go</span>
          ${hasHistory ? chartButtonHtml('credit', 'Credit balance') : ''}
        </div>
        <div class="flex flex-wrap items-baseline gap-x-2">
          <span class="text-3xl font-bold tracking-tight text-white">${escapeHtml(sign)}${credit.toFixed(2)}</span>
          <span class="text-xs text-slate-500">credit balance</span>
        </div>
        ${runway ? `<p class="mt-1.5 flex items-center gap-1.5 text-xs font-medium ${runway.tone}">${icon('hourglass', 'size-3.5')} ${runway.text}</p>` : ''}
        ${hasHistory ? sparklineHtml('credit', 'credit balance') : ''}
        <p class="mt-3 text-[11px] leading-relaxed text-slate-500">
          <span class="font-semibold text-slate-300">${escapeHtml(sign)}${creditSpent30d(account).toFixed(2)}</span>
          spent in the last 30 days · ${escapeHtml(sign)}${storageRate} per TB / month of storage,
          ${escapeHtml(sign)}${trafficRate} per TB of traffic — minimum ${escapeHtml(sign)}${minMonthly} / month.
        </p>
        <div class="mt-auto flex flex-col gap-2 pt-4 sm:flex-row">
          <button type="button" data-plan-action="add-credits"
                  class="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/40 transition-colors duration-150 hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400">
            ${icon('coins', 'size-4')} Add credits
          </button>
          <button type="button" data-plan-action="convert-subscription" class="btn-secondary flex-1">
            ${icon('repeat', 'size-4')} Convert to subscription
          </button>
        </div>
      </div>
    </div>
  `;
}

function subscriptionPlanHtml(account) {
  const provider = account.subscriptionProvider;
  const internal = provider === 'internal';
  const endDate = Number(account.subscriptionEndDate) || 0;
  const expired = subscriptionExpired(account);
  const graceEnd = subscriptionGraceEnd(account);
  const providerLabel = subscriptionProviderLabel(provider) || 'External';

  // A far-future end date means no fixed expiry.
  const validUntil = endDate >= 9_999_999_999 ? 'No fixed expiry' : formatDate(endDate);

  // Validity row is internal-only — external providers carry no end date.
  let validityRow = '';
  let note;
  if (internal) {
    validityRow = planRowHtml({
      iconName: 'calendar-clock',
      chip: expired ? 'bg-red-500/10 text-red-400 ring-red-500/20' : 'bg-rose-500/10 text-rose-400 ring-rose-500/20',
      label: expired ? 'Validity' : 'Valid until',
      value: expired
        ? `<span class="text-red-400">Expired ${escapeHtml(formatDate(endDate))}</span>`
        : escapeHtml(validUntil),
    });
    note = expired
      ? `<p class="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-red-300">
           ${icon('triangle-alert', 'mt-0.5 size-3.5 shrink-0')}
           <span>Premium ${graceEnd ? `will be deactivated around ${escapeHtml(formatDate(graceEnd))}` : 'will be deactivated soon'} unless the subscription is extended.</span>
         </p>`
      : `<p class="mt-3 text-[11px] leading-relaxed text-slate-500">One-time annual payment — no automatic renewal.</p>`;
  } else {
    note = graceEnd
      ? `<p class="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-red-300">
           ${icon('triangle-alert', 'mt-0.5 size-3.5 shrink-0')}
           <span>Your ${escapeHtml(providerLabel)} membership is no longer active — Premium will be deactivated around ${escapeHtml(formatDate(graceEnd))}.</span>
         </p>`
      : `<p class="mt-3 text-[11px] leading-relaxed text-slate-500">
           ${provider === 'patreon' ? 'Billed monthly via Patreon — renews automatically.' : `Billed via ${escapeHtml(providerLabel)} — managed externally.`}
         </p>`;
  }

  const actions = internal
    ? `
      <div class="mt-auto flex flex-col gap-2 pt-4">
        <button type="button" data-plan-action="extend" class="btn-primary w-full">
          ${icon('calendar-plus', 'size-4')} Extend duration
        </button>
        <div class="flex flex-col gap-2 sm:flex-row">
          <button type="button" data-plan-action="switch-payg" class="btn-secondary flex-1">
            ${icon('coins', 'size-4')} Switch to Pay As You Go
          </button>
          <button type="button" data-plan-action="cancel" class="btn-ghost flex-1">
            ${icon('ban', 'size-4')} Cancel
          </button>
        </div>
      </div>`
    : `
      <div class="mt-auto pt-4">
        <button type="button" data-plan-action="manage-subscription" class="btn-secondary w-full">
          ${icon('external-link', 'size-4')} Manage subscription
        </button>
      </div>`;

  return `
    <div class="panel relative flex flex-col overflow-hidden p-5 sm:col-span-2 sm:p-6 lg:col-span-3">
      <div class="relative flex h-full flex-col">
        <div class="mb-4 flex items-center gap-2.5">
          <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
            ${icon('crown', 'size-4.5')}
          </span>
          <h3 class="text-base font-semibold text-white">Premium</h3>
          <span class="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/20">Subscription</span>
        </div>
        <div class="flex flex-col gap-2">
          ${planRowHtml({
            iconName: 'store',
            chip: 'bg-violet-500/10 text-violet-400 ring-violet-500/20',
            label: 'Provider',
            value: escapeHtml(providerLabel),
          })}
          ${validityRow}
        </div>
        ${note}
        ${actions}
      </div>
    </div>
  `;
}

/** Premium only — non-premium pages carry the Upgrade action in the banner instead. */
function planCardHtml(account) {
  return account.premiumType === 'credit' ? creditPlanHtml(account) : subscriptionPlanHtml(account);
}

function securityCardHtml(account, revealToken, fullWidth) {
  const guest = isGuestAccount(account);
  const masked = '•'.repeat(24);
  const id = String(account.id ?? '');
  const shortId = id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;

  return `
    <div class="panel flex flex-col p-5 sm:col-span-2 sm:p-6 ${fullWidth ? 'lg:col-span-6' : 'lg:col-span-3'}">
      <div class="mb-4 flex items-center gap-3">
        <span class="flex size-9 items-center justify-center rounded-xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/20">
          ${icon('key-round', 'size-4.5')}
        </span>
        <h3 class="flex-1 text-base font-semibold text-white">${guest ? 'Access & recovery' : 'Sign-in & security'}</h3>
      </div>

      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 text-sm font-medium text-slate-300">
            ${icon('lock', 'size-4 text-amber-400')} API token
          </span>
          <div class="flex items-center gap-1">
            <button type="button" data-reveal-token title="${revealToken ? 'Hide token' : 'Reveal token'}"
                    aria-label="${revealToken ? 'Hide token' : 'Reveal token'}" aria-pressed="${revealToken}"
                    class="icon-btn size-8">
              ${icon(revealToken ? 'eye-off' : 'eye', 'size-4')}
            </button>
            <button type="button" data-copy="${escapeHtml(account.token)}" data-copy-label="API token"
                    title="Copy token" aria-label="Copy API token" class="icon-btn size-8">
              ${icon('copy', 'size-4')}
            </button>
          </div>
        </div>
        <code class="mt-2 block break-all rounded-lg bg-surface-base/70 px-3 py-2.5 font-mono text-xs ${revealToken ? 'text-slate-200' : 'select-none text-slate-500'}">${escapeHtml(revealToken ? account.token : masked)}</code>
        <p class="mt-2 text-[11px] leading-relaxed text-slate-500">
          ${guest
            ? 'This token is the <span class="font-semibold text-slate-300">only way back into this guest account</span> — it authenticates as the account itself. Save it somewhere safe (password manager) or attach the account on another device with it.'
            : 'Authenticates API requests and signs this account in on other devices. Anyone holding it has full access — keep it secret.'}
        </p>
      </div>

      ${guest ? '' : `
        <div class="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
          <span class="flex items-center gap-2 text-xs font-medium text-slate-400">
            ${icon('fingerprint', 'size-3.5 text-purple-400')} Account ID
          </span>
          <span class="flex items-center gap-1.5">
            <code class="rounded-md bg-surface-base/70 px-2 py-1 font-mono text-[11px] text-slate-400" title="${escapeHtml(id)}">${escapeHtml(shortId)}</code>
            <button type="button" data-copy="${escapeHtml(id)}" data-copy-label="Account ID"
                    title="Copy full ID" aria-label="Copy full account ID" class="icon-btn size-7 rounded-lg">
              ${icon('copy', 'size-3.5')}
            </button>
          </span>
        </div>

        <div class="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
          <div class="min-w-0">
            <span class="flex items-center gap-2 text-xs font-medium text-slate-400">
              ${icon('refresh-cw', 'size-3.5 text-sky-400')} Reset token
            </span>
            <p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
              Emails a new sign-in link to ${escapeHtml(account.email)} and signs this device out.
            </p>
          </div>
          <button type="button" data-reset-token
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">
            ${icon('key-round', 'size-3.5')} Reset
          </button>
        </div>
      `}
    </div>
  `;
}

/**
 * Device-local (localStorage) settings — shared with the file-manager
 * Display menu (files/displayPrefs.js).
 */
function preferencesHtml(premium) {
  const current = getUploadProxy();
  // A non-premium account sees the size in effect (100); the stored choice is
  // kept for when Premium comes back. Premium sizes stay listed (upsell on pick).
  const pageSize = premium ? getPageSize() : DEFAULT_PAGE_SIZE;
  const thumbsOn = getShowThumbnails();
  const thumbSize = getThumbnailSize();
  return `
    <section class="panel flex flex-col gap-4 p-5 sm:p-6" aria-label="Preferences">
      <div class="flex flex-wrap items-center gap-3">
        <span class="flex size-9 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400 ring-1 ring-sky-500/20">
          ${icon('sliders-horizontal', 'size-4.5')}
        </span>
        <h3 class="flex-1 text-base font-semibold text-white">Preferences</h3>
        <span class="rounded-full bg-white/5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 ring-1 ring-white/10">This device only</span>
      </div>

      <div class="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-medium text-slate-300">
            ${icon('globe', 'size-4 text-sky-400')} Upload proxy
          </span>
          <p class="mt-1 text-[11px] leading-relaxed text-slate-500">
            Uploads go through the closest location by default. Pin a region to force them through a
            specific one — the fix when the automatic pick is slow. Applies to new uploads from every
            account on this device and stays visible on the upload panel while pinned.
            Not sure which region is fastest?
            <a href="/speedtest" class="font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300">Run a speed test</a>.
            ${IS_PROD_HOST ? '' : 'On this environment, Automatic uses the dev upload proxy (upload-dev.gofile.io); a pinned region applies as-is.'}
          </p>
        </div>
        <select data-upload-proxy aria-label="Upload proxy" class="input shrink-0 sm:w-64">
          <option value="${UPLOAD_PROXY_AUTO}"${current === UPLOAD_PROXY_AUTO ? ' selected' : ''}>Automatic (closest region)</option>
          ${UPLOAD_REGIONS.map(
            (region) =>
              `<option value="${region.id}"${current === region.id ? ' selected' : ''}>${escapeHtml(region.label)}</option>`
          ).join('')}
        </select>
      </div>

      <div class="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-medium text-slate-300">
            ${icon('image', 'size-4 text-violet-400')} Thumbnails
          </span>
          <p class="mt-1 text-[11px] leading-relaxed text-slate-500">
            Show thumbnails for previewable media in the file manager lists — turning them off makes
            long listings lighter to load. Also togglable from the manager's Display menu.
          </p>
        </div>
        <button type="button" role="switch" aria-checked="${thumbsOn}" aria-label="Show thumbnails" data-thumbnails-toggle
                class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 ${thumbsOn ? 'bg-brand-500' : 'bg-white/10 hover:bg-white/15'}">
          <span class="size-5 rounded-full bg-white shadow transition-transform duration-150 ${thumbsOn ? 'translate-x-5' : 'translate-x-0'}"></span>
        </button>
      </div>

      <div class="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-medium text-slate-300">
            ${icon('proportions', 'size-4 text-emerald-400')} Thumbnail size
          </span>
          <p class="mt-1 text-[11px] leading-relaxed text-slate-500">
            How large thumbnails render in the file manager lists — only applies while thumbnails are shown.
          </p>
        </div>
        <select data-thumbnail-size aria-label="Thumbnail size" ${thumbsOn ? '' : 'disabled'}
                class="input shrink-0 sm:w-40 ${thumbsOn ? '' : 'opacity-50'}">
          ${Object.entries(THUMBNAIL_SIZES)
            .map(([value, label]) => `<option value="${value}"${thumbSize === value ? ' selected' : ''}>${label}</option>`)
            .join('')}
        </select>
      </div>

      <div class="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div class="min-w-0">
          <span class="flex items-center gap-2 text-sm font-medium text-slate-300">
            ${icon('list', 'size-4 text-amber-400')} Items per page
          </span>
          <p class="mt-1 text-[11px] leading-relaxed text-slate-500">
            How many items a file manager page lists. ${DEFAULT_PAGE_SIZE} by default; larger pages are a
            Premium feature and take longer to render on slower devices. Also available from the manager's Display menu.
          </p>
        </div>
        <select data-page-size aria-label="Items per page" class="input shrink-0 sm:w-40">
          ${PAGE_SIZES.map(
            (size) =>
              `<option value="${size}"${pageSize === size ? ' selected' : ''}>${size}${isPremiumPageSize(size) && !premium ? ' (Premium)' : ''}</option>`
          ).join('')}
        </select>
      </div>
    </section>
  `;
}

function dangerRowHtml(account) {
  if (isGuestAccount(account)) return '';
  const premium = account.tier === 'premium';
  return `
    <section class="flex flex-col gap-3 rounded-xl border border-red-500/20 bg-red-500/[0.04] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between" aria-label="Danger zone">
      <p class="min-w-0 text-xs leading-relaxed text-slate-400">
        <span class="font-semibold text-red-300">Danger zone.</span>
        ${premium
          ? ' Premium accounts are reviewed manually before deletion — the request goes through support.'
          : ' Deleting the account permanently removes it and all its data; the storage must be emptied first.'}
      </p>
      <button type="button" data-delete-account
              class="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-red-500/30 px-3 py-2 text-xs font-semibold text-red-300 transition-colors duration-150 hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400">
        ${icon('trash-2', 'size-3.5')} Delete account
      </button>
    </section>
  `;
}

function pageHtml(account, view) {
  // Overlay the raw refresh payload — it is fresher than the store record.
  const data = view.raw && view.raw.id === account.id ? { ...account, ...view.raw } : account;
  const premium = data.tier === 'premium';
  return `
    <div class="mx-auto flex max-w-5xl flex-col gap-4 sm:gap-5">
      ${bannerHtml(data)}
      ${attentionHtml(data)}
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-6">
        ${storageTileHtml(data)}
        ${trafficTileHtml(data, view)}
        ${contentTileHtml(data)}
        ${premium ? planCardHtml(data) : ''}
        ${securityCardHtml(data, view.revealToken, !premium)}
      </div>
      ${preferencesHtml(premium)}
      ${dangerRowHtml(data)}
    </div>
  `;
}

function skeletonHtml() {
  return `
    <div class="mx-auto flex max-w-5xl flex-col gap-4 sm:gap-5" aria-label="Loading profile">
      <div class="panel p-5 sm:p-6">
        <div class="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <span class="size-16 shrink-0 animate-pulse rounded-full bg-white/10"></span>
          <div class="w-full flex-1">
            <span class="mb-2 block h-5 w-44 animate-pulse rounded-full bg-white/10 max-sm:mx-auto"></span>
            <span class="mb-2 block h-3.5 w-56 animate-pulse rounded-full bg-white/5 max-sm:mx-auto"></span>
            <span class="block h-3 w-32 animate-pulse rounded-full bg-white/5 max-sm:mx-auto"></span>
          </div>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-6">
        <div class="panel h-40 animate-pulse lg:col-span-2"></div>
        <div class="panel h-40 animate-pulse lg:col-span-2"></div>
        <div class="panel h-40 animate-pulse sm:col-span-2 lg:col-span-2"></div>
      </div>
    </div>
  `;
}

function unavailableHtml() {
  return `
    <div class="mx-auto flex max-w-md flex-col items-center py-16 text-center sm:py-24">
      <div class="panel flex flex-col items-center gap-4 p-8">
        <span class="flex size-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">
          ${icon('cloud-off', 'size-6')}
        </span>
        <h1 class="text-lg font-semibold text-white">Account unavailable</h1>
        <p class="text-sm leading-relaxed text-slate-400">
          The HariFile API can't be reached right now, so no account could be loaded.
          The page will fill in by itself once the connection is back.
        </p>
        <button type="button" data-retry-boot class="btn-primary mt-2">
          ${icon('refresh-cw', 'size-4')} Retry
        </button>
      </div>
    </div>
  `;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context / permission — fall back to execCommand.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

function describeError(error) {
  if (error instanceof ApiError) {
    if (error.kind === 'rateLimit') return 'Too many requests — wait a minute and try again.';
    if (error.kind === 'invalid') return 'The API rejected this account session.';
    if (error.kind === 'input') return `The API rejected the request (${error.apiStatus ?? 'input error'}).`;
  }
  return 'Cannot reach the HariFile API. Check your connection and try again.';
}

function openChart(metric, account) {
  const sign = account.currencySign ?? '$';
  const defs = {
    traffic: { title: 'Traffic — last 30 days', format: formatBytes, mode: 'flow' },
    storage: { title: 'Storage — last 30 days', format: formatBytes, mode: 'level' },
    credit: {
      title: 'Credit balance — last 30 days',
      format: (v) => `${sign}${v.toFixed(2)}`,
      mode: 'level',
    },
  };
  const def = defs[metric];
  if (!def) return;
  const series = dailySeries(account, metric);
  popup.open({
    title: def.title,
    size: '2xl',
    content: () => {
      const wrap = document.createElement('div');
      const chartEl = document.createElement('div');
      wrap.append(chartEl);
      renderUsageChart(chartEl, {
        points: series,
        formatValue: def.format,
        formatTick: def.format,
        color: METRIC_COLORS[metric],
      });
      wrap.insertAdjacentHTML('beforeend', chartStatsHtml(series, def.format, { mode: def.mode }));
      return wrap;
    },
  });
}

async function confirmResetToken(account) {
  const ok = await popup.confirm({
    title: 'Reset API token?',
    message:
      `The current token stops working immediately, everywhere it is used — including this device, ` +
      `which will be signed out. A sign-in link with the new token is emailed to ${account.email}.`,
    confirmText: 'Reset token',
    danger: true,
  });
  if (!ok) return;

  const busy = toast.busy({ title: 'Resetting the API token…' });
  try {
    await api.resetAccountToken(account.id, account.token);
    // The stored token is dead now: detach locally, the emailed link re-attaches.
    await logoutAccount(account.id);
    busy.succeed({ title: 'Token reset — check your email for the new sign-in link', duration: 6000 });
  } catch (error) {
    busy.fail({ title: describeError(error) });
  }
}

async function confirmDeleteAccount(account) {
  if (account.tier === 'premium') {
    popup.open({
      title: 'Deleting a Premium account',
      size: 'sm',
      content: `
        <p class="text-sm leading-relaxed text-slate-400">
          Premium accounts require a manual review before deletion, so the request goes through
          support. Open a ticket from the contact page and we'll take care of it.
        </p>
      `,
      actions: [
        { label: 'Close', variant: 'ghost' },
        { label: 'Contact support', variant: 'primary', onClick: (handle) => {
          handle.close();
          navigate('/contact');
        } },
      ],
    });
    return;
  }

  const ok = await popup.confirm({
    title: 'Delete this account?',
    message:
      `${accountDisplayName(account)} and all its data will be permanently removed — this cannot be undone. ` +
      `The account must hold no files: empty the file manager first or the API rejects the deletion.`,
    confirmText: 'Delete permanently',
    danger: true,
  });
  if (!ok) return;

  const busy = toast.busy({ title: 'Deleting the account…' });
  try {
    await api.deleteAccount(account.token);
    await logoutAccount(account.id); // local detach + next account / guest minting
    busy.succeed({ title: 'Account deleted' });
    navigate('/');
  } catch (error) {
    if (error instanceof ApiError && error.apiStatus === 'error-rootFolder-notEmpty') {
      busy.dismiss();
      popup.open({
        title: 'The account still holds files',
        size: 'sm',
        content: `
          <p class="text-sm leading-relaxed text-slate-400">
            Deletion is only possible once the storage is empty. Remove every file and folder
            (including the recycle bin), then try again.
          </p>
        `,
        actions: [
          { label: 'Close', variant: 'ghost' },
          { label: 'Open file manager', variant: 'primary', onClick: (handle) => {
            handle.close();
            navigate('/myfiles');
          } },
        ],
      });
    } else {
      busy.fail({ title: describeError(error) });
    }
  }
}

function wire() {
  const outlet = view?.outlet;
  if (!outlet) return;

  for (const button of outlet.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', async () => {
      const ok = await copyText(button.dataset.copy);
      if (ok) toast.success(`${button.dataset.copyLabel ?? 'Value'} copied`);
      else toast.error('Copy failed — select and copy it manually');
    });
  }

  outlet.querySelector('[data-reveal-token]')?.addEventListener('click', () => {
    view.revealToken = !view.revealToken;
    paint();
    // Keep focus on the toggle across the re-render.
    outlet.querySelector('[data-reveal-token]')?.focus({ preventScroll: true });
  });

  for (const button of outlet.querySelectorAll('[data-chart]')) {
    button.addEventListener('click', () => {
      const account = displayAccount();
      if (account) openChart(button.dataset.chart, account);
    });
  }

  // Plan actions live in checkout/planManagement.js; purchases chain into
  // the shared checkout screens (checkout/checkout.js).
  for (const button of outlet.querySelectorAll('[data-plan-action]')) {
    button.addEventListener('click', () => {
      const account = displayAccount();
      if (!account) return;
      switch (button.dataset.planAction) {
        case 'extend':
          openExtendSubscriptionPopup(account);
          break;
        case 'switch-payg':
          openSwitchToPaygPopup(account);
          break;
        case 'cancel':
          openCancelSubscriptionPopup(account);
          break;
        case 'manage-subscription':
          openManageSubscriptionPopup(account);
          break;
        case 'add-credits':
          openCreditCheckout(account);
          break;
        case 'convert-subscription':
          openConvertToSubscriptionPopup(account);
          break;
      }
    });
  }

  for (const button of outlet.querySelectorAll('[data-refresh]')) {
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Retrying…';
      try {
        await refreshRaw();
      } finally {
        // Settling usually repaints the strip (syncError store change), which
        // detaches this button; if no repaint happened, restore it in place.
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = 'Retry now';
        }
      }
    });
  }

  outlet.querySelector('[data-upload-proxy]')?.addEventListener('change', (event) => {
    const id = event.target.value;
    setUploadProxy(id); // validated inside; unknown ids are ignored
    const region = regionById(id);
    toast.success({
      title: 'Upload proxy',
      message: region
        ? `New uploads are pinned to ${region.label} — visible on the upload panel.`
        : 'New uploads use the closest region again.',
    });
  });

  outlet.querySelector('[data-thumbnails-toggle]')?.addEventListener('click', () => {
    setShowThumbnails(!getShowThumbnails());
    paint(); // re-derives the switch + the size select's disabled state
    outlet.querySelector('[data-thumbnails-toggle]')?.focus({ preventScroll: true });
    toast.success({
      title: 'Thumbnails',
      message: getShowThumbnails() ? 'Shown in the file manager.' : 'Hidden — file manager lists load lighter.',
    });
  });

  outlet.querySelector('[data-thumbnail-size]')?.addEventListener('change', (event) => {
    const value = event.target.value;
    setThumbnailSize(value); // validated inside; unknown ids are ignored
    const label = THUMBNAIL_SIZES[value];
    if (label) toast.success({ title: 'Thumbnail size', message: `File manager thumbnails are now ${label.toLowerCase()}.` });
  });

  outlet.querySelector('[data-page-size]')?.addEventListener('change', (event) => {
    const size = Number.parseInt(event.target.value, 10);
    if (isPremiumPageSize(size) && getActiveAccount()?.tier !== 'premium') {
      event.target.value = String(DEFAULT_PAGE_SIZE); // back to the size in effect
      showPremiumUpsell(`${size} items per page`);
      return;
    }
    setPageSize(size); // validated inside; unknown values are ignored
    if (PAGE_SIZES.includes(size)) toast.success({ title: 'Items per page', message: `The file manager now lists ${size} items per page.` });
  });

  outlet.querySelector('[data-reset-token]')?.addEventListener('click', () => {
    const account = getActiveAccount();
    if (account) confirmResetToken(account);
  });

  outlet.querySelector('[data-delete-account]')?.addEventListener('click', () => {
    const account = getActiveAccount();
    if (account) confirmDeleteAccount(account);
  });

  outlet.querySelector('[data-retry-boot]')?.addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    await initAccounts(); // store subscriptions repaint the page
  });
}

function displayAccount() {
  const account = getActiveAccount();
  if (!account || !view) return account;
  return view.raw && view.raw.id === account.id ? { ...account, ...view.raw } : account;
}

function paintSparklines() {
  if (!view) return;
  const account = displayAccount();
  if (!account) return;
  for (const el of view.outlet.querySelectorAll('[data-spark]')) {
    const metric = el.dataset.spark;
    renderSparkline(el, { points: dailySeries(account, metric), color: METRIC_COLORS[metric] });
  }
}

function paint() {
  if (!view) return;
  const account = getActiveAccount();
  // No active account — guest being (re-)minted (skeleton) or boot failed (retry state).
  view.outlet.innerHTML = account
    ? pageHtml(account, view)
    : store.get('status') === 'error'
      ? unavailableHtml()
      : skeletonHtml();
  wire();
  paintSparklines();
  refreshIcons();
}

/**
 * Concurrent calls are allowed — an account switch mid-flight must not drop
 * the new account's refresh; the seq guard discards stale results instead.
 */
async function refreshRaw() {
  if (!view?.accountId) return;
  const seq = ++view.refreshSeq;
  try {
    const raw = await refreshActiveAccountRaw();
    if (view && seq === view.refreshSeq) {
      view.raw = raw;
      paint();
    }
  } catch {
    // syncError is flagged on the store by the service; the strip reflects it.
  }
}

function onStoreChange() {
  if (!view) return;
  const account = getActiveAccount();
  const id = account?.id ?? null;
  if (id !== view.accountId) {
    // Account switch (or drop): reset volatile state and re-fetch.
    view.accountId = id;
    view.raw = null;
    view.revealToken = false;
    paint();
    if (account) refreshRaw();
    return;
  }
  paint();
}

export const profilePage = {
  title: 'My Profile',
  description: 'Your HariFile account: plan, storage and traffic usage, security and account management.',
  robots: 'noindex', // private account page

  render() {
    return getActiveAccount()
      ? pageHtml(getActiveAccount(), { raw: null, revealToken: false })
      : skeletonHtml();
  },

  async onMount(outlet) {
    view = { outlet, raw: null, revealToken: false, accountId: null, refreshSeq: 0, unsubs: [] };
    await accountsReady;
    if (!view) return; // navigated away while booting

    view.accountId = getActiveAccount()?.id ?? null;
    paint();

    view.unsubs = ['accounts', 'activeId', 'syncError', 'status'].map((key) =>
      store.subscribe(key, onStoreChange)
    );

    if (view.accountId) refreshRaw();
  },

  onUnmount() {
    if (!view) return;
    for (const unsub of view.unsubs) unsub();
    view = null;
  },
};

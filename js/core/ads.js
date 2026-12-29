/**
 * Ad slot (#ad-slot, layout/shell.js) — filled from files/manager.js.
 * Provider scripts are third-party by design (like checkout/paypal.js).
 */
import { api } from '../services/api.js';

const CAP_MS = 43200 * 1000;
const NSFW_DOMAINS = ['simpcity.cr', 'socialmediagirls.com', 'sexbebin.com', 'azginkizlar.com', 'dobaklife24.com'];

const query = new URLSearchParams(location.search);
const forceAd = query.get('forceAd')?.toLowerCase() ?? null;
const random = query.get('random') ? parseFloat(`0.${query.get('random')}`) : Math.random();

let selected = false;
const scriptsInjected = new Set();
let countryPromise = null;

const UPSELL = '<small class="text-xs text-slate-500">To disable ads, <a href="/premium" class="text-brand-400 underline transition-colors hover:text-brand-300">upgrade</a> your account to Premium</small>';

function slot() {
  return document.getElementById('ad-slot');
}

function isNSFWReferer() {
  try {
    return NSFW_DOMAINS.some((domain) => document.referrer.includes(domain));
  } catch {
    return false;
  }
}

function capExpired(name) {
  try {
    const at = Number(localStorage.getItem(`gofile.ads.${name}At`));
    return !at || Date.now() - at > CAP_MS;
  } catch {
    return true;
  }
}

function stampCap(name) {
  try {
    localStorage.setItem(`gofile.ads.${name}At`, String(Date.now()));
  } catch { /* storage blocked */ }
}

function getCountry() {
  countryPromise ??= api.getIpInfo().then((info) => info?.country ?? null).catch(() => null);
  return countryPromise;
}

function injectScript(attrs, parent = document.head) {
  const script = document.createElement('script');
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  parent.appendChild(script);
  return script;
}

const PROVIDERS = {
  nordvpn: {
    html: `${UPSELL}
      <a href="https://go.nordvpn.net/aff_c?offer_id=15&amp;aff_id=28850" target="_blank" rel="sponsored noopener">
        <img src="/assets/img/amazon-campaign-japan-Q4-300x250.png" width="300" height="250" lang="ja" alt="NordVPN 特別セール 最大77%オフ＋Amazonギフトカード">
      </a>`,
  },
  adltbeta: {
    cap: 'adltbeta',
    html: `${UPSELL}<div data-bpid="0QK9Z2P04K3XW"></div>`,
    load() {
      if (scriptsInjected.has('adltbeta')) return;
      scriptsInjected.add('adltbeta');
      injectScript({ src: 'https://rapidfire.cc/s.js', 'data-sid': '0QJZ3W95H3AFW' });
    },
  },
  aads: {
    cap: 'aads',
    html: `${UPSELL}<iframe data-aa="2059298" src="//ad.a-ads.com/2059298?size=300x250" style="width:300px; height:250px; border:0px; padding:0; overflow:hidden; background-color: transparent;"></iframe>`,
  },
  adcash: {
    cap: 'adcash',
    html: UPSELL,
    load() {
      if (scriptsInjected.has('adcash')) return;
      scriptsInjected.add('adcash');
      const lib = injectScript({ id: 'aclib', type: 'text/javascript', src: '//acscdn.com/script/aclib.js' });
      lib.onload = () => {
        const run = document.createElement('script');
        run.type = 'text/javascript';
        run.textContent = "aclib.runPop({ zoneId: '10002398' });";
        document.head.appendChild(run);
      };
    },
  },
  galaksion: {
    html: UPSELL,
    load(el) {
      if (scriptsInjected.has('galaksion')) return;
      scriptsInjected.add('galaksion');
      injectScript({ 'data-cfasync': 'false', src: '//sv.mobablestorm.com/tyDvXf8HwC3C/125755' }, el);
    },
  },
  clickadu: {
    html: UPSELL,
    load(el) {
      if (scriptsInjected.has('clickadu')) return;
      scriptsInjected.add('clickadu');
      injectScript({ 'data-cfasync': 'false', class: '__clb-2035294', src: '//brittlesturdyunlovable.com/lv/esnk/2035294/code.js' }, el);
    },
  },
};

async function pickProvider() {
  if (forceAd && PROVIDERS[forceAd]) return PROVIDERS[forceAd];
  // Independent draw preserves the existing provider split for the remaining traffic.
  if (Math.random() < 0.10 && (await getCountry()) === 'JP') return PROVIDERS.nordvpn;
  if (random > 0.90 && isNSFWReferer() && capExpired('adltbeta')) return PROVIDERS.adltbeta;
  if (random > 0 && (await getCountry()) !== 'JP' && capExpired('aads')) return PROVIDERS.aads;
  if (random > 0 && capExpired('adcash')) return PROVIDERS.adcash;
  if (random > 0.45) return PROVIDERS.galaksion;
  return PROVIDERS.clickadu;
}

export function hideAds() {
  const el = slot();
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

export async function maybeShowAds({ folder, account }) {
  const el = slot();
  if (!el) return;
  if (!forceAd) {
    if (account?.tier === 'premium') return;
    if (folder?.noAds === true) return;
    const downloads = folder?.type === 'file' ? folder.downloadCount : folder?.totalDownloadCount;
    if ((downloads ?? 0) < 20 || folder?.isOwner) return;
  }
  if (selected) {
    el.classList.remove('hidden');
    el.classList.add('flex');
    return;
  }
  selected = true;
  const provider = await pickProvider();
  if (!location.pathname.startsWith('/d/')) {
    selected = false; // navigated away mid-pick
    return;
  }
  el.innerHTML = provider.html;
  el.classList.remove('hidden');
  el.classList.add('flex');
  if (!forceAd && provider.cap) stampCap(provider.cap);
  provider.load?.(el);
}

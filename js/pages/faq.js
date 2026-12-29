/**
 * FAQ page (/faq): static, data-driven SECTIONS. Questions are native
 * <details> accordions with stable ids, so support can deep-link a single
 * answer (/faq#file-sizes): onMount opens that details and scrolls to it.
 * The router strips hashes from SPA navigations, so this only fires on full
 * page loads / pasted links. (Chromium also auto-opens them for find-in-
 * page.) Category chips scroll + history.replaceState so Back never triggers
 * a router re-render that would reset the accordion state. Everything lives
 * inside the outlet — no onUnmount needed. Answer bodies are trusted static
 * markup.
 */
import { $, $$, icon } from '../core/dom.js';

const LINK_CLASS =
  'font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300 hover:decoration-brand-300';

function faqLink(href, label) {
  const external = href.startsWith('http');
  return `<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''} class="${LINK_CLASS}">${label}</a>`;
}

/** `tint` is a full literal class list at the call site so Tailwind's static scan picks it up. */
function faqNote(html, tint = 'bg-white/[0.04] ring-white/10') {
  return `<div class="rounded-xl p-4 ring-1 ${tint}"><p class="text-sm leading-relaxed text-slate-300">${html}</p></div>`;
}

function faqList(items) {
  return `<ul class="list-disc space-y-1 pl-5 marker:text-slate-500">${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
}

const SECTIONS = [
  {
    id: 'getting-started',
    icon: 'rocket',
    title: 'Getting started',
    short: 'Getting started',
    items: [
      {
        id: 'what-is-gofile',
        q: 'What is HariFile?',
        a: `
          <p>HariFile is a cloud storage and content distribution platform. You can upload files, organize them in a full-featured file manager, share them publicly or privately, and — with Premium — generate direct links for embedding and integrations.</p>
        `,
      },
      {
        id: 'fastest-share',
        q: 'What’s the fastest way to share a file?',
        a: `
          <p>Drop your files on the ${faqLink('/', 'home page')} — no sign-up needed. A share link is created before the first byte is even uploaded, and you receive it (with a QR code) as soon as the upload completes.</p>
          <p>For advanced options — folder structure, permissions, tags, imports, bulk actions — use the ${faqLink('/myfiles', 'File Manager')}.</p>
        `,
      },
    ],
  },
  {
    id: 'accounts',
    icon: 'user-round',
    title: 'Accounts & login',
    short: 'Accounts',
    items: [
      {
        id: 'need-account',
        q: 'Do I need an account?',
        a: `
          <p>No. A free guest account is created automatically on your first visit, so you can upload and share right away.</p>
          <p>Adding an account with your email address (also free) lets you recover access from any device and keeps everything in one place. Premium accounts unlock permanent storage and advanced features.</p>
        `,
      },
      {
        id: 'login',
        q: 'How does login work?',
        a: `
          <p>HariFile is passwordless: enter your email address and we send you a secure login link. Clicking it signs you in — there is no password to remember or to leak.</p>
          <p>You can attach several accounts to the same device and switch between them instantly from the sidebar.</p>
          ${faqNote('<strong class="font-semibold text-white">Tip:</strong> if the login email doesn’t arrive, check your spam folder and make sure your mailbox accepts automated emails.')}
        `,
      },
      {
        id: 'token',
        q: 'What is my account token / API token?',
        a: `
          <p>Your ${faqLink('/myprofile', 'profile page')} shows your account token (masked by default). It authenticates API calls and some advanced tools — treat it like a password.</p>
          <p>For guest accounts this token is the <strong class="font-semibold text-slate-200">only</strong> way to recover the account, so keep it somewhere safe. If you reset it, the old token is invalidated immediately and any app or script using it must be updated.</p>
        `,
      },
    ],
  },
  {
    id: 'storage',
    icon: 'hard-drive',
    title: 'Storage & retention',
    short: 'Storage',
    items: [
      {
        id: 'ephemeral',
        q: 'What does “ephemeral storage” mean?',
        a: `
          <p>Free accounts (guest and standard) use temporary storage designed for quick sharing.</p>
          <p>Content is kept for <strong class="font-semibold text-slate-200">10 days</strong> of inactivity, and stays longer as long as it keeps being downloaded. Premium provides long-term storage designed for permanent access.</p>
        `,
      },
      {
        id: 'cold-storage',
        q: 'What is “cold storage”?',
        a: `
          <p>Instead of being deleted, content past its storage period may be moved to cold storage for preservation. Cold storage items aren’t directly downloadable until they are imported back into an account space.</p>
          <p>Importing requires a Premium account.</p>
        `,
      },
      {
        id: 'expiration',
        q: 'Can I set an expiration date on my shared content?',
        a: `
          <p>Yes. A folder’s <strong class="font-semibold text-slate-200">Access &amp; permissions</strong> settings include an expiration date — once reached, the content is no longer accessible to visitors.</p>
        `,
      },
      {
        id: 'file-sizes',
        q: 'Why do file sizes on HariFile differ from what Windows shows?',
        a: `
          <p>Short answer: HariFile uses SI (decimal) units everywhere — 1 KB is exactly 1,000 bytes and 1 GB is exactly 1,000,000,000 bytes — while Windows divides by 1,024 and shows slightly smaller numbers for the same bytes.</p>
          <p>Windows’ “1 GB” is actually 1,073,741,824 bytes; the correct label for that 1,024-based unit is <strong class="font-semibold text-slate-200">GiB (gibibyte)</strong>, as defined by the IEC standard. We use the SI gigabyte — the same unit as hard drive manufacturers, macOS and most cloud services — and, crucially, the same unit our plans, quotas and billing already use: a 3 TB plan is exactly 3,000,000,000,000 bytes, everywhere on HariFile.</p>
          <p>So if a file looks bigger on HariFile than in Windows Explorer, nothing grew — it’s the same bytes measured with a decimal ruler instead of a binary one.</p>
          ${faqNote('<strong class="font-semibold text-white">Practical example:</strong> a file of exactly 1,000,000,000 bytes shows as <strong class="font-semibold text-white">1.0 GB</strong> on HariFile, macOS and other SI-based services, and as <strong class="font-semibold text-white">0.93 GB</strong> in Windows. Same bytes — different ruler.')}
        `,
      },
    ],
  },
  {
    id: 'traffic',
    icon: 'network',
    title: 'Traffic & limits',
    short: 'Traffic',
    items: [
      {
        id: 'bandwidth',
        q: 'Do you have bandwidth or traffic limits?',
        a: `
          <p>We never throttle bandwidth: uploads and downloads run at maximum speed for all users.</p>
          <p>Accounts do have a monthly <strong class="font-semibold text-slate-200">traffic allowance</strong> (see the ${faqLink('/premium', 'Premium page')} for current numbers), and you can check your usage at any time on your ${faqLink('/myprofile', 'profile page')}.</p>
          ${faqNote('<strong class="font-semibold text-white">Important note for free accounts:</strong> free traffic may be counted by IP address. On a shared IP (school, office, VPN), other people’s downloads on the same IP can count toward the usage you see.')}
        `,
      },
      {
        id: 'traffic-exceeded',
        q: 'What happens when I exceed my traffic limit?',
        a: `
          <p>Some download functionality can be temporarily restricted until your traffic usage falls back under the limit. Upgrading to ${faqLink('/premium', 'Premium')} raises the allowance.</p>
        `,
      },
      {
        id: 'rate-limits',
        q: 'Why do I see “Too many requests” (429)?',
        a: `
          <p>For security and platform stability, some endpoints are rate-limited. If limits are repeatedly exceeded, the originating IP address may be temporarily blocked.</p>
          <p>If you have a legitimate high-volume use case, ${faqLink('/contact', 'contact support')} to discuss options.</p>
        `,
      },
    ],
  },
  {
    id: 'sharing',
    icon: 'share-2',
    title: 'Sharing & direct links',
    short: 'Sharing',
    items: [
      {
        id: 'page-vs-direct',
        q: 'What’s the difference between a download page link and a direct link?',
        a: `
          <p>A <strong class="font-semibold text-slate-200">download page link</strong> opens a HariFile page where visitors can browse the folder, read its description, preview media and download what they need.</p>
          <p>A <strong class="font-semibold text-slate-200">direct link</strong> (Premium) serves the content immediately, without the page UI — useful for embedding and integrations — and supports extra restrictions.</p>
        `,
      },
      {
        id: 'secure-sharing',
        q: 'How can I secure a shared folder or direct link?',
        a: faqList([
          'Public/private visibility per folder',
          'Password protection',
          'Expiration dates',
          'IP allow-lists and domain allow/block rules on direct links',
          'Optional basic authentication on direct links',
        ]),
      },
      {
        id: 'folder-direct-link',
        q: 'What happens when I create a direct link to a folder?',
        a: `
          <p>For folders, direct links serve a ZIP archive containing all the files.</p>
        `,
      },
    ],
  },
  {
    id: 'security',
    icon: 'shield-check',
    title: 'Security & privacy',
    short: 'Security',
    items: [
      {
        id: 'data-collection',
        q: 'What data do you collect?',
        a: `
          <p>We aim to collect only what is needed to operate the service. When you add an account, we store your email address; when you purchase Premium, billing-related information is collected to process payments and generate invoices.</p>
          <p>For full details, see our ${faqLink('/privacy', 'Privacy Policy')}.</p>
        `,
      },
      {
        id: 'encryption',
        q: 'Is my content encrypted?',
        a: `
          <p>Yes — your content is encrypted on our servers.</p>
          <p>HariFile is <strong class="font-semibold text-slate-200">not end-to-end encrypted</strong>, though: that would make server-side features like previews, ZIP downloads and search impossible.</p>
          ${faqNote('If you need maximum confidentiality, encrypt your files locally before uploading — for example with 7-Zip.', 'bg-brand-500/10 ring-brand-500/20')}
        `,
      },
      {
        id: 'terms-violation',
        q: 'What happens if content violates the Terms?',
        a: `
          <p>Content that violates our ${faqLink('/terms', 'Terms of Service')} may be removed, and accounts may be restricted.</p>
          <p>To report abusive content, use the <strong class="font-semibold text-slate-200">Report abuse</strong> button on the content’s own page — it attaches the content automatically — or see our ${faqLink('/abusepolicy', 'Abuse Policy')}.</p>
        `,
      },
      {
        id: 'hosting',
        q: 'Where is HariFile hosted?',
        a: `
          <p>Our two main storage datacenters are located in <strong class="font-semibold text-slate-200">Paris</strong> and <strong class="font-semibold text-slate-200">Phoenix</strong>.</p>
          <p>To keep transfers fast worldwide, we also operate upload/download proxy locations: Paris, Phoenix, New York City, Singapore, Hong Kong, Tokyo, Sydney and São Paulo.</p>
          <p>You can pick your upload proxy in your profile preferences — running the ${faqLink('/speedtest', 'speed test')} helps you choose the best one.</p>
        `,
      },
    ],
  },
  {
    id: 'api',
    icon: 'code-xml',
    title: 'API & developers',
    short: 'API',
    items: [
      {
        id: 'api-docs',
        q: 'Where is the API documentation?',
        a: `
          <p>You’ll find it on the ${faqLink('/api', 'API page')}. The API is in BETA and can evolve.</p>
        `,
      },
      {
        id: 'api-premium',
        q: 'Does the API require Premium?',
        a: `
          <p>Most endpoints require a Premium account. Basic operations — uploading and basic content management — are available to free accounts.</p>
        `,
      },
      {
        id: 'api-rate-limits',
        q: 'Are there API rate limits?',
        a: `
          <p>Yes, per endpoint — exceeding them returns HTTP 429 responses. For large integrations or higher limits, ${faqLink('/contact', 'contact support')}.</p>
        `,
      },
    ],
  },
  {
    id: 'billing',
    icon: 'credit-card',
    title: 'Premium & billing',
    short: 'Premium',
    items: [
      {
        id: 'is-free',
        q: 'Is HariFile free?',
        a: `
          <p>Yes. The free tier is designed for quick sharing, and Premium covers permanent storage, higher limits and advanced features.</p>
          <p>See the ${faqLink('/premium', 'Premium page')} for current plans, pricing and allowances.</p>
        `,
      },
      {
        id: 'subscription-vs-payg',
        q: 'What’s the difference between Subscription and Pay-as-you-go?',
        a: `
          <p>A <strong class="font-semibold text-slate-200">subscription</strong> is a fixed monthly plan with defined storage and traffic allowances. <strong class="font-semibold text-slate-200">Pay-as-you-go</strong> is credit-based and designed for flexible or high-volume usage.</p>
          <p>Pay-as-you-go includes a minimum monthly usage — check the ${faqLink('/premium', 'Premium page')} for details.</p>
        `,
      },
      {
        id: 'invoices',
        q: 'Can I get invoices or billing help?',
        a: `
          <p>Yes — for billing questions or invoice support, reach us via the ${faqLink('/contact', 'contact page')}. Payments are processed by our Merchant of Record (Number X Europe OÜ), which may appear on your bank statement.</p>
        `,
      },
    ],
  },
  {
    id: 'desktop',
    icon: 'monitor-smartphone',
    title: 'Desktop app',
    short: 'Desktop app',
    items: [
      {
        id: 'desktop-app',
        q: 'Do you have a desktop app?',
        a: `
          <p>Yes — an alpha desktop app exists, currently intended for Premium accounts. It is still experimental, so we don’t officially advertise it yet; availability and distribution may evolve as it matures.</p>
          <p>For synchronization today, ${faqLink('https://rclone.org', 'rclone')} has an official HariFile implementation.</p>
        `,
      },
    ],
  },
  {
    id: 'troubleshooting',
    icon: 'wrench',
    title: 'Troubleshooting',
    short: 'Troubleshooting',
    items: [
      {
        id: 'slow',
        q: 'My uploads or downloads are slow — what can I do?',
        a: `
          <p>Downloads should generally be fast. If they aren’t, the cause is usually your network (ISP, VPN, corporate firewall) or temporary server load.</p>
          <p>Upload speed depends heavily on your distance to the selected upload proxy — pick the closest one in your profile preferences; the ${faqLink('/speedtest', 'speed test')} can help you choose.</p>
          <p>If uploads are slow, we recommend Chrome or Edge: in some setups Firefox can have major upload speed issues. For very large uploads, prefer a stable wired connection — and if possible, try another network (some VPNs and corporate networks throttle uploads).</p>
        `,
      },
      {
        id: 'dead-link',
        q: 'A link doesn’t work (not found, removed or asking for a password).',
        a: `
          ${faqList([
            'The content may have expired — free storage is temporary.',
            'The folder may be private or password-protected.',
            'The content may have been removed following Terms of Service violations or abuse reports.',
          ])}
          <p>If you believe this is an error, ${faqLink('/contact', 'contact support')} and include the link.</p>
        `,
      },
    ],
  },
];

function chipHtml(section) {
  return `
    <a href="#faq-${section.id}" data-faq-chip
       class="inline-flex shrink-0 items-center rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-brand-500/40 hover:bg-brand-500/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">${section.short}</a>`;
}

function itemHtml(item) {
  return `
    <details id="${item.id}" data-faq-item class="group scroll-mt-24">
      <summary class="flex cursor-pointer select-none items-center gap-3 px-5 py-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.03] hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400 group-open:bg-white/[0.02] sm:px-6">
        <span class="flex-1">${item.q}</span>
        ${icon('chevron-right', 'size-4 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-90')}
      </summary>
      <div class="space-y-3 px-5 pb-5 text-sm leading-relaxed text-slate-400 sm:px-6">
        ${item.a}
      </div>
    </details>`;
}

function sectionHtml(section) {
  return `
    <section id="faq-${section.id}" data-faq-section class="panel scroll-mt-24 overflow-hidden">
      <h2 class="flex items-center gap-2.5 border-b border-white/[0.06] px-5 py-4 text-base font-semibold text-white sm:px-6">
        ${icon(section.icon, 'size-5 shrink-0 text-brand-400')}
        ${section.title}
      </h2>
      <div class="divide-y divide-white/[0.06]">
        ${section.items.map(itemHtml).join('')}
      </div>
    </section>`;
}

/** Case/diacritics/whitespace-insensitive normalization for search matching. */
function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const faqPage = {
  title: 'FAQ',
  description:
    'Answers to common questions about HariFile: accounts, storage, sharing, security, API and billing.',

  render() {
    return `
      <div class="mx-auto max-w-4xl">
        <header class="mb-8 text-center sm:mb-10">
          <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
            ${icon('circle-help', 'size-7')}
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">Frequently asked questions</h1>
          <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">
            Answers to common questions about HariFile: accounts, storage, sharing, security, API and billing.
          </p>
        </header>

        <div role="search" class="relative mb-3">
          ${icon('search', 'pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-slate-500')}
          <label for="faq-search" class="sr-only">Search the FAQ</label>
          <input id="faq-search" type="search" autocomplete="off" spellcheck="false"
                 placeholder="Search the FAQ…" class="input pl-10 pr-10" />
          <button type="button" id="faq-search-clear" aria-label="Clear search"
                  class="icon-btn absolute right-1.5 top-1/2 hidden size-8 -translate-y-1/2">
            ${icon('x', 'size-4')}
          </button>
        </div>
        <p id="faq-status" role="status" aria-live="polite" class="mb-3 hidden text-xs text-slate-400"></p>

        <nav id="faq-nav" aria-label="FAQ categories" class="mb-8 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
          ${SECTIONS.map(chipHtml).join('')}
        </nav>

        <div id="faq-empty" class="panel mb-8 hidden p-8 text-center">
          <span class="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-white/5 text-slate-400 ring-1 ring-white/10">
            ${icon('circle-help', 'size-6')}
          </span>
          <p class="text-sm font-medium text-white">No answer matches “<span id="faq-empty-query"></span>”</p>
          <p class="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-400">
            Try different keywords — or ask us directly, we read every message.
          </p>
          <a href="/contact" class="btn-secondary mt-5">${icon('mail', 'size-4')} Contact us</a>
        </div>

        <div class="space-y-5">
          ${SECTIONS.map(sectionHtml).join('')}
        </div>

        <section class="panel relative mt-8 overflow-hidden p-6 text-center sm:p-8">
          <div class="relative">
            <span class="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
              ${icon('mail', 'size-6')}
            </span>
            <h2 class="text-lg font-semibold text-white">Still need help?</h2>
            <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
              If your question isn’t answered here, send us a message — we read everything and reply by email as soon as possible.
            </p>
            <a href="/contact" class="btn-primary mt-5">${icon('mail', 'size-4')} Contact us</a>
            <p class="mt-4 text-xs leading-relaxed text-slate-500">
              Reporting illegal or abusive content? Use the <strong class="font-semibold text-slate-300">Report abuse</strong> button on the content’s own page, or see our ${faqLink('/abusepolicy', 'Abuse Policy')}.
            </p>
          </div>
        </section>
      </div>
    `;
  },

  onMount(outlet) {
    const input = $('#faq-search', outlet);
    const clearButton = $('#faq-search-clear', outlet);
    const statusEl = $('#faq-status', outlet);
    const navEl = $('#faq-nav', outlet);
    const emptyEl = $('#faq-empty', outlet);
    const emptyQueryEl = $('#faq-empty-query', outlet);
    if (!input || !clearButton || !statusEl || !navEl || !emptyEl || !emptyQueryEl) return;

    const groups = $$('[data-faq-section]', outlet).map((sectionEl) => {
      const category = sectionEl.querySelector('h2')?.textContent ?? '';
      return {
        el: sectionEl,
        items: $$('[data-faq-item]', sectionEl).map((itemEl) => ({
          el: itemEl,
          haystack: normalize(`${category} ${itemEl.textContent}`),
        })),
      };
    });

    function applyFilter() {
      const raw = input.value.trim();
      const words = normalize(raw).split(' ').filter(Boolean);
      const searching = words.length > 0;
      clearButton.classList.toggle('hidden', !searching);

      let total = 0;
      for (const group of groups) {
        let count = 0;
        for (const item of group.items) {
          const hit = !searching || words.every((word) => item.haystack.includes(word));
          item.el.classList.toggle('hidden', !hit);
          // Matches open while searching; clearing restores the all-collapsed default.
          item.el.open = searching && hit;
          if (hit) count++;
        }
        group.el.classList.toggle('hidden', count === 0);
        total += count;
      }

      navEl.classList.toggle('hidden', searching);
      emptyEl.classList.toggle('hidden', !searching || total > 0);
      statusEl.classList.toggle('hidden', !searching || total === 0);
      if (searching && total > 0) statusEl.textContent = `${total} answer${total > 1 ? 's' : ''} for “${raw}”`;
      if (searching && total === 0) emptyQueryEl.textContent = raw;
    }

    input.addEventListener('input', applyFilter);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && input.value) {
        input.value = '';
        applyFilter();
      }
    });
    clearButton.addEventListener('click', () => {
      input.value = '';
      applyFilter();
      input.focus();
    });

    // Category chips: scroll in place + replaceState, so no history entry is
    // pushed (Back would otherwise re-render the page and reset the accordion).
    navEl.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-faq-chip]');
      if (!chip) return;
      event.preventDefault();
      const hash = chip.getAttribute('href');
      const target = outlet.querySelector(hash);
      if (!target) return;
      history.replaceState(null, '', hash);
      target.scrollIntoView({ block: 'start' });
    });

    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash) {
      const target = outlet.querySelector(`#${CSS.escape(hash)}`);
      if (target) {
        if (target.matches('details')) target.open = true;
        // After the entrance animation frame, so the scroll position is final.
        requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
      }
    }
  },
};

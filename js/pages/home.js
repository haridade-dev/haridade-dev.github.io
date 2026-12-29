import { $, icon } from '../core/dom.js';
import { toast } from '../ui/toast.js';
import { enqueueUpload, filesFromDrop } from '../uploads/uploadService.js';
import { getActiveAccount } from '../accounts/accountStore.js';
import { accountsReady } from '../accounts/accountService.js';

// The highlight swaps classes instead of just adding them: the drag border
// color must win over the resting one regardless of CSS rule order.
const REST_CLASSES = ['border-brand-500/40', 'bg-brand-500/[0.05]'];
const DRAG_CLASSES = ['border-brand-400', 'bg-brand-500/10'];

/**
 * Only file drags are intercepted (links/text keep their native behavior); the
 * browser default is suppressed so a drop that misses the zone can never
 * navigate away from the app. The raw DataTransfer is passed on because
 * dataTransfer.files alone cannot tell a folder from a 0-byte file. Returns a
 * teardown function: window listeners must not outlive the page.
 */
function attachWindowDnD(dropzone, onDropFiles) {
  const hasFiles = (event) => event.dataTransfer?.types?.includes('Files');
  let dragDepth = 0;

  function setHighlight(active) {
    dropzone.classList.remove(...(active ? REST_CLASSES : DRAG_CLASSES));
    dropzone.classList.add(...(active ? DRAG_CLASSES : REST_CLASSES));
  }

  function onDragEnterOrOver(event) {
    if (!hasFiles(event)) return;
    event.preventDefault(); // required on dragover for the drop to be accepted
    if (event.type === 'dragenter') dragDepth++;
    setHighlight(true);
  }

  function onDragLeave(event) {
    if (!hasFiles(event)) return;
    if (--dragDepth <= 0) {
      dragDepth = 0;
      setHighlight(false);
    }
  }

  function onDrop(event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    setHighlight(false);
    onDropFiles(event.dataTransfer);
  }

  window.addEventListener('dragenter', onDragEnterOrOver);
  window.addEventListener('dragover', onDragEnterOrOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  return () => {
    window.removeEventListener('dragenter', onDragEnterOrOver);
    window.removeEventListener('dragover', onDragEnterOrOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
  };
}

let teardownWindowDnD = null;

// Keep free-tier copy general — specifics change often.
const HERO_FEATURES = [
  {
    icon: 'gift',
    title: 'Free',
    chip: 'bg-brand-500/10 text-brand-400 ring-brand-500/20',
    priceClass: 'text-brand-300',
    price: '$0',
    unit: 'no account required',
    text: 'HariFile is free to use — upload and share files instantly, no account required. Files are kept temporarily, perfect for quick shares. When you need permanent storage or global distribution, <a class="font-medium text-brand-300 underline decoration-brand-300/30 underline-offset-2 transition-colors hover:text-brand-200" href="/premium">Premium</a> takes it from there.',
    span: 'sm:col-span-2 lg:col-span-2',
  },
  {
    icon: 'hard-drive',
    title: 'Storage',
    chip: 'bg-orange-500/10 text-orange-400 ring-orange-500/20',
    priceClass: 'text-orange-300',
    price: '$3',
    unit: 'per TB / month',
    text: 'Keep your files for the long haul with reliable multi-region storage — one of the most competitive rates around, with your files always accessible.',
    span: 'lg:col-span-2',
  },
  {
    icon: 'share-2',
    title: 'Distribution',
    chip: 'bg-rose-500/10 text-rose-400 ring-rose-500/20',
    priceClass: 'text-rose-300',
    price: '$2',
    unit: 'per TB of traffic',
    text: 'Reach a global audience. Our high-performance CDN keeps downloads fast anywhere in the world, with straightforward per-TB pricing.',
    span: 'lg:col-span-2',
  },
];

const COMPACT_FEATURES = [
  {
    icon: 'zap',
    title: 'Instant Sharing',
    chip: 'bg-violet-500/10 text-violet-400 ring-violet-500/20',
    text: 'No registration, no setup. Upload and share from the homepage in one click — your share link is ready before the upload even finishes.',
  },
  {
    icon: 'folder-cog',
    title: 'Powerful File Manager',
    chip: 'bg-sky-500/10 text-sky-400 ring-sky-500/20',
    text: 'A complete cloud storage interface: content imports, recycle bin management, granular access permissions and advanced upload options — plus search, tags and descriptions.',
  },
  {
    icon: 'users',
    title: 'Multiple Accounts',
    chip: 'bg-cyan-500/10 text-cyan-400 ring-cyan-500/20',
    text: 'Attach several accounts and switch between them instantly — uploads keep running, no matter which account is active. A capability most services do not offer.',
  },
  {
    icon: 'eye-off',
    title: 'Privacy by Design',
    chip: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/20',
    text: 'No tracking, no third-party tools. Every component of the platform is designed, built and operated in-house.',
  },
  {
    icon: 'gauge',
    title: 'No Throttling',
    chip: 'bg-amber-500/10 text-amber-400 ring-amber-500/20',
    text: 'Uploads and downloads run at full speed — we never throttle bandwidth. This is separate from traffic allowances, which may apply per account.',
  },
  {
    icon: 'shield-check',
    title: 'Security & Reliability',
    chip: 'bg-rose-500/10 text-rose-400 ring-rose-500/20',
    text: 'Over a decade of operation with zero data loss and no security incidents. Your data is replicated across multiple datacenters for resilience.',
  },
  {
    icon: 'code-xml',
    title: 'API & Automation',
    chip: 'bg-indigo-500/10 text-indigo-400 ring-indigo-500/20',
    span: 'lg:col-span-3',
    text: 'A REST API for automation, custom integrations and AI agents — upload, organize and distribute content programmatically.',
  },
  {
    icon: 'sparkles',
    title: 'Growing Together',
    chip: 'bg-pink-500/10 text-pink-400 ring-pink-500/20',
    span: 'lg:col-span-3',
    text: 'HariFile is in beta and actively evolving — <a class="font-medium text-pink-300 underline decoration-pink-300/30 underline-offset-2 transition-colors hover:text-pink-200" href="/contact">tell us what to build next</a>.',
  },
];

function heroFeatureCard({ icon: iconName, title, chip, priceClass, price, unit, text, span }) {
  return `
    <article class="panel group relative overflow-hidden p-6 transition-colors duration-200 hover:border-white/10 ${span}">
      <div class="relative">
        <div class="mb-5 flex items-center gap-3.5">
          <span class="flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ${chip}">
            ${icon(iconName, 'size-5.5')}
          </span>
          <h3 class="text-lg font-semibold text-white">${title}</h3>
        </div>
        <p class="mb-4 flex items-baseline gap-2">
          <span class="text-4xl font-bold tracking-tight ${priceClass}">${price}</span>
          <span class="text-sm font-medium text-slate-400">${unit}</span>
        </p>
        <p class="text-sm leading-relaxed text-slate-400">${text}</p>
      </div>
    </article>
  `;
}

function compactFeatureCard({ icon: iconName, title, chip, text, span = 'lg:col-span-2' }) {
  return `
    <article class="panel group flex items-start gap-4 p-5 transition-colors duration-200 hover:border-white/10 sm:flex-col ${span}">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ${chip}">
        ${icon(iconName, 'size-5')}
      </span>
      <div class="min-w-0">
        <h3 class="mb-1 font-semibold text-white">${title}</h3>
        <p class="text-sm leading-relaxed text-slate-400">${text}</p>
      </div>
    </article>
  `;
}

export const homePage = {
  title: 'Home', // chrome (header/sidebar) label only
  // The document title for the homepage is the brand + tagline, verbatim
  // (SEO: "HariFile — Cloud Storage Made Simple", not "Home · HariFile").
  absoluteTitle: 'HariFile — Cloud Storage Made Simple',
  description: 'Secure, fast and free cloud storage solution. Upload and share files instantly with HariFile.',

  render() {
    return `
      <div class="mx-auto max-w-6xl">

        <section class="mb-12 text-center sm:mb-16">
          <img src="/assets/img/logo-big.png" alt="HariFile" width="725" height="191"
               class="mx-auto mb-6 w-full max-w-[280px] sm:max-w-[360px]" />
          <h1 class="mx-auto max-w-2xl bg-gradient-to-br from-white via-white to-slate-400 bg-clip-text text-3xl font-bold tracking-tight text-transparent sm:text-4xl lg:text-5xl">
            Cloud Storage Made Simple
          </h1>
          <p class="mx-auto mt-4 max-w-2xl leading-relaxed text-slate-400">
            HariFile provides reliable, secure cloud storage for all your content needs. Store your files
            securely using our high-performance infrastructure, organize them easily, and share when needed.
          </p>
        </section>

        <section class="mx-auto mb-12 grid max-w-2xl gap-4 sm:grid-cols-2">
          <a href="/myfiles"
             class="group flex items-center gap-4 rounded-2xl border border-brand-500/30 bg-gradient-to-br from-brand-500/15 to-brand-500/[0.03] p-5 shadow-lg shadow-brand-950/20 transition-colors duration-150 hover:border-brand-400/50 hover:from-brand-500/20">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/30">
              ${icon('folder-open', 'size-5.5')}
            </span>
            <span class="min-w-0 flex-1">
              <span class="block font-semibold text-white">File Manager</span>
              <span class="block text-sm text-slate-400">Organize and manage your content</span>
            </span>
            <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-md shadow-brand-950/40 transition-colors duration-150 group-hover:bg-brand-500">
              ${icon('arrow-right', 'size-4.5')}
            </span>
          </a>

          <div class="flex cursor-not-allowed items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 opacity-70" aria-disabled="true">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-500/10 text-slate-400 ring-1 ring-white/10">
              ${icon('monitor-smartphone', 'size-5.5')}
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-2 font-semibold text-white">
                Desktop App
                <span class="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">SOON</span>
              </span>
              <span class="block text-sm text-slate-400">Synchronize files locally</span>
            </span>
            <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/5 text-slate-500 ring-1 ring-white/10">
              ${icon('clock', 'size-4.5')}
            </span>
          </div>
        </section>

        <section class="mx-auto mb-12 max-w-2xl sm:mb-16">
          <div id="home-dropzone" role="button" tabindex="0" aria-label="Upload files"
               class="group cursor-pointer rounded-2xl border-2 border-dashed border-brand-500/40 bg-brand-500/[0.05] p-8 text-center transition-colors duration-200 hover:border-brand-400/70 hover:bg-brand-500/[0.09] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400 sm:p-10">
            <input type="file" id="home-file-input" multiple class="hidden" />
            <div class="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/25">
              ${icon('cloud-upload', 'size-8')}
            </div>
            <p class="text-lg font-semibold text-white">Drag &amp; drop your files here</p>
            <p class="mt-1 text-sm text-slate-500">or</p>
            <!-- Visual button: the whole zone stays the real control (clicks on
                 the span bubble up to the zone handler; a span adds no tab stop),
                 but it keeps pointer events so its own hover state reads as a
                 button. select-none: rapid clicks must not select the label. -->
            <span class="btn-primary mt-4 select-none">
              ${icon('file-up', 'size-4.5')}
              Select files
            </span>
            <p class="mt-4 text-xs text-slate-500">For advanced features and content management, use the file manager.</p>
          </div>
        </section>

        <section aria-labelledby="features-heading">
          <header class="mx-auto mb-8 max-w-2xl text-center sm:mb-10">
            <p class="mb-2 text-xs font-semibold uppercase tracking-widest text-brand-400">Why HariFile</p>
            <h2 id="features-heading" class="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Everything you need to store and share
            </h2>
            <p class="mt-3 text-sm leading-relaxed text-slate-400">
              Free for quick shares — with fair and predictable pricing
              when you need permanence or scale.
            </p>
          </header>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-6">
            ${HERO_FEATURES.map(heroFeatureCard).join('')}
            ${COMPACT_FEATURES.map(compactFeatureCard).join('')}
          </div>
        </section>
      </div>
    `;
  },

  onMount() {
    const dropzone = $('#home-dropzone');
    const input = $('#home-file-input');
    if (!dropzone || !input) return;

    /**
     * Wait for the boot to settle — a first-second visitor may drop files
     * while the guest account is still being minted.
     */
    async function startQuickShare(files) {
      if (files.length === 0) return;
      await accountsReady;
      const account = getActiveAccount();
      if (!account) {
        toast.error('No account available yet — try again in a moment.');
        return;
      }
      enqueueUpload({ kind: 'quickshare', account, files });
    }

    function onFiles(fileList) {
      const files = [...(fileList ?? [])];
      if (files.length > 0) startQuickShare(files);
    }

    function onDropFiles(dataTransfer) {
      const { files, skippedFolders } = filesFromDrop(dataTransfer);
      if (skippedFolders > 0) {
        toast({
          title: `${skippedFolders} folder${skippedFolders > 1 ? 's' : ''} skipped`,
          message: 'Folder uploads are not supported yet — select the files inside instead.',
          type: 'warning',
        });
      }
      if (files.length > 0) startQuickShare(files);
    }

    dropzone.addEventListener('click', () => input.click());
    dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => {
      onFiles(input.files);
      input.value = '';
    });

    teardownWindowDnD = attachWindowDnD(dropzone, onDropFiles);
  },

  onUnmount() {
    teardownWindowDnD?.();
    teardownWindowDnD = null;
  },
};

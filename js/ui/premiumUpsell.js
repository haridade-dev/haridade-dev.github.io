/** Premium upsell popup, shared so every gated surface phrases and styles it identically. */
import { escapeHtml, icon } from '../core/dom.js';
import { navigate } from '../core/navigation.js';
import { popup } from './popup.js';

export function showPremiumUpsell(feature) {
  popup.open({
    title: 'Premium feature',
    content: `
      <div class="flex items-start gap-3">
        <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/25">${icon('crown', 'size-5')}</span>
        <p class="text-sm leading-relaxed text-slate-300"><strong class="text-white">${escapeHtml(feature)}</strong> requires a Premium account. Upgrade to unlock it, along with many other features.</p>
      </div>`,
    actions: [
      { label: 'Maybe later', variant: 'ghost' },
      { label: 'See Premium', variant: 'primary', onClick: (h) => { h.close(); navigate('/premium'); } },
    ],
  });
}

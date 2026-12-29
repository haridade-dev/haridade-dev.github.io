/**
 * Contact page (/contact): one focused form, relayed by POST. The email is
 * prefilled from the ACTIVE account (email-backed only; guests get nothing)
 * and read once at render — deliberately NO account-store subscription, so
 * an account switch mid-edit can never clobber a draft. All events are
 * delegated on #contact-panel, which persists across the form ⇄ success
 * swaps — no window listeners, so no onUnmount is needed.
 */
import { $, escapeHtml, formatCount, icon, refreshIcons } from '../core/dom.js';
import { getActiveAccount } from '../accounts/accountStore.js';
import { isGuestAccount } from '../accounts/identity.js';
import { sendContactMessage } from '../services/contact.js';
import { unreachableText } from '../services/api.js';

/** The server's name rule, mirrored. */
const NAME_RE = /^[\p{L}\p{M}0-9 .'-]{2,50}$/u;
/** The server's email rule, mirrored. */
const EMAIL_RE = /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
/** Length cap, mirrored (long pasted notices must fit). */
const MAX_MESSAGE_LENGTH = 100_000;

const LINK_CLASS =
  'font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300 hover:decoration-brand-300';

/**
 * Subjects relayed verbatim by the server as "[HariFile] <subject>". Hints are
 * deliberately GENERAL — encouraging detail without prescribing which ones —
 * except the abuse entry, which is channel guidance (the in-page report flow
 * is faster), not message content.
 */
const SUBJECTS = [
  { value: 'General question', hint: null },
  {
    value: 'Technical support',
    hint: 'The more detail you include about the problem, the faster we can help.',
  },
  {
    value: 'Billing & Premium',
    hint: 'The more detail you include about the situation, the faster we can sort it out.',
  },
  {
    value: 'Feature request',
    hint: 'HariFile is in beta and actively evolving — tell us what to build next.',
  },
  {
    value: 'Report abuse',
    hint: `The fastest way to report content hosted on HariFile is the <strong class="font-semibold text-white">Report abuse</strong> button on the content's own page — it attaches the content automatically. Reports by email are welcome too; see our <a href="/abusepolicy" class="${LINK_CLASS}">Abuse Policy</a>.`,
  },
  { value: 'Other', hint: null },
];

function fieldError(input, errorEl, message) {
  if (message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
    input.classList.add('border-red-500/60', 'ring-2', 'ring-red-500/20');
  } else {
    errorEl.classList.add('hidden');
    input.classList.remove('border-red-500/60', 'ring-2', 'ring-red-500/20');
  }
}

function describeSendError(error) {
  if (error?.kind === 'rateLimit') {
    return 'Too many messages in a short time — please wait a minute and try again.';
  }
  if (error?.apiStatus === 'sendMailError') {
    return 'Our mail server could not send the message — please try again in a moment.';
  }
  if (error?.kind === 'transient') {
    return unreachableText().short;
  }
  return 'The message was rejected — please check the fields and try again.';
}

function formHtml({ name = '', email = '' } = {}) {
  return `
    <form id="contact-form" class="space-y-5" novalidate>
      <div class="grid gap-5 sm:grid-cols-2">
        <div class="space-y-1.5">
          <label for="contact-name" class="text-xs font-semibold text-slate-300">Your name</label>
          <input id="contact-name" name="name" type="text" required maxlength="50" autocomplete="name" spellcheck="false"
                 placeholder="Jane Doe" value="${escapeHtml(name)}" class="input" />
          <p id="contact-name-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
        </div>
        <div class="space-y-1.5">
          <label for="contact-email" class="text-xs font-semibold text-slate-300">Email address</label>
          <input id="contact-email" name="email" type="email" required maxlength="254" autocomplete="email" spellcheck="false"
                 placeholder="you@example.com" value="${escapeHtml(email)}" class="input" />
          <p id="contact-email-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
          <p class="text-[11px] text-slate-500">We reply to this address — double-check it.</p>
        </div>
      </div>

      <div class="space-y-1.5">
        <label for="contact-subject" class="text-xs font-semibold text-slate-300">Subject</label>
        <select id="contact-subject" name="subject" required class="input">
          <option value="" disabled selected>Select a subject…</option>
          ${SUBJECTS.map((s) => `<option value="${escapeHtml(s.value)}">${escapeHtml(s.value)}</option>`).join('')}
        </select>
        <p id="contact-subject-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
        <div id="contact-subject-hint" class="hidden"></div>
      </div>

      <div class="space-y-1.5">
        <label for="contact-message" class="text-xs font-semibold text-slate-300">Message</label>
        <textarea id="contact-message" name="message" required rows="8" maxlength="${MAX_MESSAGE_LENGTH}"
                  placeholder="How can we help?" class="input resize-y"></textarea>
        <div class="flex items-center justify-between gap-2">
          <p id="contact-message-error" class="hidden text-xs font-medium text-red-400" role="alert"></p>
          <span id="contact-message-count" class="ml-auto shrink-0 text-[11px] text-slate-500">0 / ${formatCount(MAX_MESSAGE_LENGTH)}</span>
        </div>
      </div>

      <p id="contact-error" class="hidden rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-xs font-medium text-red-300" role="alert"></p>

      <button type="submit" class="btn-primary w-full" data-contact-submit>
        ${icon('send', 'size-4')} Send message
      </button>
    </form>
  `;
}

function successHtml({ name, email }) {
  return `
    <div class="flex flex-col items-center gap-4 py-4 text-center">
      <span class="flex size-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/25">
        ${icon('mail-check', 'size-7')}
      </span>
      <h2 class="text-lg font-semibold text-white outline-none" tabindex="-1" data-contact-success>Message received</h2>
      <p class="max-w-md text-sm leading-relaxed text-slate-400">
        Thanks${name ? `, ${escapeHtml(name)}` : ''} — your message is on its way.
        We will reply to <span class="font-medium text-slate-200">${escapeHtml(email)}</span> as soon as possible.
      </p>
      <div class="mt-2 flex flex-wrap items-center justify-center gap-3">
        <button type="button" class="btn-secondary" data-contact-again>
          ${icon('pen-line', 'size-4')} Send another message
        </button>
        <a href="/" class="btn-ghost">${icon('house', 'size-4')} Back to home</a>
      </div>
    </div>
  `;
}

export const contactPage = {
  title: 'Contact',
  description:
    'Contact the HariFile team — general questions, technical support, billing, feature requests and abuse reports.',

  render() {
    const account = getActiveAccount();
    const prefillEmail = account && !isGuestAccount(account) ? (account.email ?? '') : '';

    return `
      <div class="mx-auto max-w-2xl">
        <header class="mb-8 text-center sm:mb-10">
          <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
            ${icon('mail', 'size-7')}
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">Contact us</h1>
          <p class="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-slate-400">
            A question, a suggestion, a problem? Send us a message — we read
            everything and reply by email as soon as possible.
          </p>
        </header>

        <div id="contact-panel" class="panel p-5 sm:p-8">
          ${formHtml({ email: prefillEmail })}
        </div>

        <p class="mt-6 text-center text-xs text-slate-500">
          For content takedowns and copyright notices, use the
          <a href="/abusepolicy" class="${LINK_CLASS}">Abuse Policy</a> procedure
          or select “Report abuse” above.
        </p>
      </div>
    `;
  },

  onMount(outlet) {
    const panel = $('#contact-panel', outlet);
    if (!panel) return;

    let sending = false;

    const form = () => panel.querySelector('#contact-form');
    const showGlobalError = (message) => {
      const errorEl = panel.querySelector('#contact-error');
      if (!errorEl) return;
      errorEl.textContent = message ?? '';
      errorEl.classList.toggle('hidden', !message);
    };

    /** Never submit a rejectable payload. */
    function validate() {
      const name = panel.querySelector('#contact-name');
      const email = panel.querySelector('#contact-email');
      const subject = panel.querySelector('#contact-subject');
      const message = panel.querySelector('#contact-message');
      let firstBad = null;
      const check = (input, ok, text) => {
        fieldError(input, panel.querySelector(`#${input.id}-error`), ok ? null : text);
        if (!ok && !firstBad) firstBad = input;
      };
      check(name, NAME_RE.test(name.value.trim()), 'Your name must be 2–50 characters (letters, digits, spaces and \' - .).');
      check(email, email.value.trim().length <= 254 && EMAIL_RE.test(email.value.trim()), 'Enter a valid email address — this is where we reply.');
      check(subject, SUBJECTS.some((s) => s.value === subject.value), 'Choose a subject.');
      check(message, message.value.trim().length > 0, 'Write your message.');
      firstBad?.focus();
      return !firstBad;
    }

    function setBusy(busy) {
      for (const el of form().querySelectorAll('input, select, textarea, button')) el.disabled = busy;
    }

    async function submit() {
      if (sending) return;
      showGlobalError(null);
      if (!validate()) return;

      const name = panel.querySelector('#contact-name').value.trim();
      const email = panel.querySelector('#contact-email').value.trim();
      const subject = panel.querySelector('#contact-subject').value;
      const message = panel.querySelector('#contact-message').value;

      const submitButton = panel.querySelector('[data-contact-submit]');
      const submitLabel = submitButton.innerHTML;
      sending = true;
      setBusy(true);
      submitButton.innerHTML = `${icon('loader-circle', 'size-4 animate-spin')} Sending…`;
      refreshIcons();
      try {
        await sendContactMessage({ name, email, subject, message });
        // Kept for the "Send another message" reset (name/email carry over).
        panel.dataset.name = name;
        panel.dataset.email = email;
        panel.innerHTML = successHtml({ name, email });
        refreshIcons();
        panel.querySelector('[data-contact-success]')?.focus({ preventScroll: true });
      } catch (error) {
        showGlobalError(describeSendError(error));
        setBusy(false);
        submitButton.innerHTML = submitLabel;
        refreshIcons();
      } finally {
        sending = false;
      }
    }

    panel.addEventListener('submit', (event) => {
      if (!event.target.closest('#contact-form')) return;
      event.preventDefault();
      submit();
    });

    panel.addEventListener('input', (event) => {
      const input = event.target.closest('input, textarea, select');
      if (!input) return;
      fieldError(input, panel.querySelector(`#${input.id}-error`), null);
      showGlobalError(null);
      if (input.id === 'contact-message') {
        const counter = panel.querySelector('#contact-message-count');
        counter.textContent = `${formatCount(input.value.length)} / ${formatCount(MAX_MESSAGE_LENGTH)}`;
      }
    });

    panel.addEventListener('change', (event) => {
      if (event.target.id !== 'contact-subject') return;
      const hintEl = panel.querySelector('#contact-subject-hint');
      const hint = SUBJECTS.find((s) => s.value === event.target.value)?.hint;
      if (hint) {
        // Hints are static, trusted markup (links, <strong>) — innerHTML is safe here.
        hintEl.innerHTML = `
          <div class="flex items-start gap-2.5 rounded-xl border border-brand-500/20 bg-brand-500/10 px-3 py-2.5">
            ${icon('info', 'mt-0.5 size-4 shrink-0 text-brand-300')}
            <p class="text-xs leading-relaxed text-slate-300">${hint}</p>
          </div>`;
        hintEl.classList.remove('hidden');
        refreshIcons();
      } else {
        hintEl.classList.add('hidden');
        hintEl.textContent = '';
      }
    });

    panel.addEventListener('click', (event) => {
      if (!event.target.closest('[data-contact-again]')) return;
      // Reset to a fresh form, keeping the identity fields (delegation on
      // the persistent panel means nothing has to be rebound).
      panel.innerHTML = formHtml({ name: panel.dataset.name ?? '', email: panel.dataset.email ?? '' });
      refreshIcons();
      panel.querySelector('#contact-subject')?.focus();
    });
  },
};

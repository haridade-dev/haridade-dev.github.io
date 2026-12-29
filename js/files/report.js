/**
 * Abuse report popup for folder pages and the single-file view on foreign
 * content (capabilities.js `canReportAbuse`).
 *
 * Sends { type, email, description, contentId } to POST /sendReport
 * (services/reports.js), plus `folderCode` when already known — the server
 * derives the authoritative folder code from contentId, so the file view
 * needs no parent-folder lookup.
 *
 * One report per content per session: submitted contentIds are remembered in
 * sessionStorage and re-reporting shows an info state.
 */
import { escapeHtml, icon, formatCount } from '../core/dom.js';
import { popup } from '../ui/popup.js';
import { toast } from '../ui/toast.js';
import { sendReport } from '../services/reports.js';
import { isGuestAccount } from '../accounts/identity.js';

// The server's exact category allowlist — anything else is rejected.
const CATEGORIES = [
  ['copyright', 'Copyright infringement'],
  ['child_abuse', 'Child abuse'],
  ['terrorism', 'Terrorism'],
  ['malware_phishing', 'Malware / phishing'],
  ['harassment', 'Harassment'],
  ['other', 'Other'],
];

// Mirrors the server's email check so the form never submits a value the API would reject.
const EMAIL_RE = /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;

// Generous cap — rights holders paste full DMCA notices here.
const MAX_DESCRIPTION_LENGTH = 100_000;

const REPORTED_KEY = 'gofile.abuseReports';

function readReported() {
  try {
    const list = JSON.parse(sessionStorage.getItem(REPORTED_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function markReported(contentId) {
  try {
    const list = readReported();
    if (!list.includes(contentId)) {
      list.push(contentId);
      sessionStorage.setItem(REPORTED_KEY, JSON.stringify(list));
    }
  } catch { /* storage unavailable */ }
}

function setButtonBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  button.classList.toggle('opacity-60', busy);
  button.classList.toggle('pointer-events-none', busy);
}

export function openReportPopup(ctx) {
  const target = ctx.state.folder; // the open folder — or the file itself on the single-file view
  if (!target?.id) return;
  const isFile = ctx.state.fileView === true;

  if (readReported().includes(target.id)) {
    popup.open({
      title: 'Report content',
      size: 'sm',
      content: `
        <div class="flex flex-col items-center gap-3 py-2 text-center">
          <span class="flex size-12 items-center justify-center rounded-full bg-amber-500/10 ring-1 ring-amber-500/25">
            ${icon('flag', 'size-6 text-amber-300')}
          </span>
          <p class="text-sm font-semibold text-white">Report already submitted</p>
          <p class="text-xs leading-relaxed text-slate-400">
            You have already reported this ${isFile ? 'file' : 'folder'} during this session.
            Our team reviews every report — there is no need to submit it again.
          </p>
        </div>`,
      actions: [{ label: 'Close', variant: 'secondary' }],
    });
    return;
  }

  const account = ctx.state.account ?? {};
  // Guests have a synthetic address that reaches no inbox — prefill only
  // email-backed accounts.
  const prefillEmail = isGuestAccount(account) ? '' : (account.email ?? '');

  const folderCode = isFile ? null : target.code ?? null;

  const handle = popup.open({
    title: `Report ${isFile ? 'file' : 'folder'}`,
    content: `
      <div class="space-y-4">
        <div class="flex items-start gap-2.5 rounded-xl border border-brand-500/20 bg-brand-500/10 px-3 py-2.5">
          ${icon('info', 'mt-0.5 size-4 shrink-0 text-brand-300')}
          <p class="text-xs leading-relaxed text-slate-300">
            You are reporting <strong class="font-semibold text-white">${escapeHtml(target.name)}</strong>.
            Reports are reviewed by our moderation team and handled confidentially.
          </p>
        </div>

        <form data-report-form class="space-y-3.5" novalidate>
          <div class="space-y-1.5">
            <label for="report-reason" class="text-xs font-semibold text-slate-300">Reason</label>
            <select id="report-reason" name="type" required class="input" data-report-type>
              <option value="" disabled selected>Select a reason…</option>
              ${CATEGORIES.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>
          </div>

          <div class="space-y-1.5">
            <label for="report-email" class="text-xs font-semibold text-slate-300">Your email</label>
            <input id="report-email" type="email" name="email" required autocomplete="email" spellcheck="false"
                   placeholder="you@example.com" value="${escapeHtml(prefillEmail)}" class="input" data-report-email />
            <p class="text-[11px] text-slate-500">Only used if we need to follow up on this report.</p>
          </div>

          <div class="space-y-1.5">
            <label for="report-description" class="text-xs font-semibold text-slate-300">Description</label>
            <textarea id="report-description" name="description" required rows="5" maxlength="${MAX_DESCRIPTION_LENGTH}"
                      placeholder="Describe the content and why it should be reviewed…"
                      class="input resize-y" data-report-description></textarea>
            <div class="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>${isFile ? 'Moderators review this exact file, with its parent folder shown for context.' : ''}</span>
              <span class="ml-auto shrink-0" data-report-count>0 / ${formatCount(MAX_DESCRIPTION_LENGTH)}</span>
            </div>
          </div>

          <p data-report-error class="hidden text-xs font-medium text-red-400" role="alert"></p>
        </form>
      </div>`,
    actions: [
      { label: 'Cancel', variant: 'ghost' },
      { label: 'Submit report', variant: 'primary', icon: 'send', closeOnClick: false, onClick: () => submit() },
    ],
    onOpen: (body, h) => {
      const form = body.querySelector('[data-report-form]');
      const description = body.querySelector('[data-report-description]');
      const count = body.querySelector('[data-report-count]');
      const errorEl = body.querySelector('[data-report-error]');

      const showError = (message) => {
        errorEl.textContent = message ?? '';
        errorEl.classList.toggle('hidden', !message);
      };
      form.addEventListener('input', () => showError(null));
      description.addEventListener('input', () => {
        count.textContent = `${formatCount(description.value.length)} / ${formatCount(MAX_DESCRIPTION_LENGTH)}`;
      });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        submit();
      });
    },
  });

  async function submit() {
    const body = handle.body;
    const type = body.querySelector('[data-report-type]').value;
    const email = body.querySelector('[data-report-email]').value.trim();
    const description = body.querySelector('[data-report-description]').value.trim();
    const errorEl = body.querySelector('[data-report-error]');
    const showError = (message) => {
      errorEl.textContent = message ?? '';
      errorEl.classList.toggle('hidden', !message);
    };

    if (!CATEGORIES.some(([value]) => value === type)) return showError('Select the reason for your report.');
    if (!EMAIL_RE.test(email)) return showError('Enter a valid email address.');
    if (!description) return showError('Describe what should be reviewed.');
    // Should not happen once access is granted — say so instead of failing silently.
    if (!isFile && !folderCode) {
      return showError('Could not verify this content — please reload the page and try again.');
    }

    const submitButton = handle.root.querySelector('[data-action="1"]');
    setButtonBusy(submitButton, true);
    showError(null);
    try {
      await sendReport({ type, email, description, ...(folderCode ? { folderCode } : {}), contentId: target.id });
      markReported(target.id);
      handle.close();
      toast.success('Report submitted — our team will review it as soon as possible.');
    } catch (error) {
      setButtonBusy(submitButton, false);
      toast.error(ctx.errorMessage(error, 'Could not submit the report'));
    }
  }

  return handle;
}

import { $, escapeHtml, icon, refreshIcons } from '../core/dom.js';
import { UPLOAD_REGIONS } from '../uploads/uploadRegions.js';
import { store, getActiveAccount } from '../accounts/accountStore.js';
import { accountsReady } from '../accounts/accountService.js';
import { accountDisplayName, isGuestAccount } from '../accounts/identity.js';
import { toast } from '../ui/toast.js';

/** Prose link; hash links get data-api-anchor — the delegated handler scrolls them with replaceState (no history spam). */
const LINK_CLASS =
  'font-medium text-brand-400 underline decoration-brand-400/40 underline-offset-2 transition-colors hover:text-brand-300 hover:decoration-brand-300';

function apiLink(href, label) {
  return `<a href="${href}"${href.startsWith('#') ? ' data-api-anchor' : ''} class="${LINK_CLASS}">${label}</a>`;
}

/** Full literal class sets so Tailwind's static scan keeps them. */
const CALLOUT_TONES = {
  info: { box: 'border-sky-500/20 bg-sky-500/10', icon: 'text-sky-400' },
  tip: { box: 'border-brand-500/20 bg-brand-500/10', icon: 'text-brand-400' },
  warning: { box: 'border-amber-500/20 bg-amber-500/10', icon: 'text-amber-400' },
  danger: { box: 'border-red-500/20 bg-red-500/10', icon: 'text-red-400' },
};

function callout(tone, iconName, html) {
  const classes = CALLOUT_TONES[tone];
  return `
    <div class="flex items-start gap-2.5 rounded-xl border p-3.5 ${classes.box}">
      ${icon(iconName, `mt-0.5 size-4 shrink-0 ${classes.icon}`)}
      <div class="text-sm leading-relaxed text-slate-300">${html}</div>
    </div>`;
}

const METHOD_STYLES = {
  GET: 'bg-sky-500/10 text-sky-400 ring-1 ring-sky-500/30',
  POST: 'bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/30',
  PUT: 'bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/30',
  DELETE: 'bg-red-500/10 text-red-400 ring-1 ring-red-500/30',
};

function methodBadge(method) {
  return `<span class="shrink-0 rounded-md px-2 py-1 font-mono text-xs font-bold tracking-wide ${METHOD_STYLES[method]}">${method}</span>`;
}

function premiumBadge() {
  return `<span class="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/30">${icon('crown', 'size-3')} Premium</span>`;
}

function code(text) {
  return `<code class="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[0.85em] text-brand-300">${text}</code>`;
}

function paramsTable(rows) {
  return `
    <div class="overflow-x-auto rounded-xl ring-1 ring-white/10">
      <table class="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr class="bg-white/[0.06]">
            <th class="p-3 font-medium text-white">Parameter</th>
            <th class="p-3 font-medium text-white">Type</th>
            <th class="p-3 font-medium text-white">&nbsp;</th>
            <th class="p-3 font-medium text-white">Description</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-white/[0.06]">
          ${rows
            .map(
              ([name, type, required, description, isPath]) => `
                <tr>
                  <td class="p-3 align-top">
                    <code class="font-mono text-[13px] font-medium text-brand-300">${name}</code>
                    ${isPath ? '<span class="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">path</span>' : ''}
                  </td>
                  <td class="p-3 align-top text-slate-400">${type}</td>
                  <td class="p-3 align-top">
                    ${required
                      ? '<span class="text-xs font-semibold text-red-400">required</span>'
                      : '<span class="text-xs text-slate-500">optional</span>'}
                  </td>
                  <td class="p-3 align-top leading-relaxed text-slate-400">${description}</td>
                </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function tripleTable(headers, rows) {
  return `
    <div class="overflow-x-auto rounded-xl ring-1 ring-white/10">
      <table class="w-full min-w-[32rem] text-left text-sm">
        <thead>
          <tr class="bg-white/[0.06]">
            ${headers.map((header) => `<th class="p-3 font-medium text-white">${header}</th>`).join('')}
          </tr>
        </thead>
        <tbody class="divide-y divide-white/[0.06]">
          ${rows
            .map(
              ([label, second, third]) => `
                <tr>
                  <td class="p-3 align-top"><code class="font-mono text-[13px] font-medium text-brand-300">${label}</code></td>
                  <td class="p-3 align-top leading-relaxed text-slate-400">${second}</td>
                  <td class="p-3 align-top leading-relaxed text-slate-400">${third}</td>
                </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}

/** Snippet lives only in the <code> element (HTML-escaped); copy reads textContent — never round-trips through an attribute. */
function codeBlock(source, label) {
  return `
    <div class="rounded-xl bg-surface-base/80 ring-1 ring-white/10" data-codeblock>
      <div class="flex items-center justify-between gap-2 border-b border-white/[0.06] py-1 pl-3.5 pr-1.5">
        <span class="text-[10px] font-semibold uppercase tracking-wider text-slate-500">${label}</span>
        <button type="button" data-copy-code title="Copy" aria-label="Copy code" class="icon-btn size-7 rounded-lg">
          ${icon('copy', 'size-3.5')}
        </button>
      </div>
      <pre class="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-slate-300"><code>${escapeHtml(source)}</code></pre>
    </div>`;
}

/** Native <details> — Chromium auto-opens them for find-in-page. */
function exampleDetails(ep) {
  if (!ep.request && !ep.response) return '';
  return `
    <details class="group mt-4 rounded-xl ring-1 ring-white/10" ${ep.exampleOpen ? 'open' : ''}>
      <summary class="flex cursor-pointer select-none items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/[0.03] hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400 group-open:bg-white/[0.02]">
        ${icon('chevron-right', 'size-4 shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-90')}
        Example request &amp; response
      </summary>
      <div class="space-y-3 border-t border-white/[0.06] p-3.5 sm:p-4">
        ${ep.request ? codeBlock(ep.request, 'Request') : ''}
        ${ep.response ? codeBlock(ep.response, 'Response — trimmed') : ''}
      </div>
    </details>`;
}

function endpointCard(ep) {
  return `
    <section id="api-ep-${ep.id}" class="panel scroll-mt-24 p-5 sm:p-6">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        ${methodBadge(ep.method)}
        <code class="min-w-0 break-all font-mono text-[13px] font-semibold text-white sm:text-sm">${ep.url}</code>
        ${ep.premium ? premiumBadge() : ''}
        <a href="#api-ep-${ep.id}" data-api-anchor title="Link to this section" aria-label="Link to this section"
           class="icon-btn ml-auto size-7 rounded-lg">${icon('link', 'size-3.5')}</a>
      </div>
      <p class="mt-3 text-sm leading-relaxed text-slate-300">${ep.description}</p>
      ${ep.callouts?.length ? `<div class="mt-3 space-y-2.5">${ep.callouts.map((c) => callout(c.tone, c.icon, c.html)).join('')}</div>` : ''}
      ${ep.params ? `
        <h4 class="mt-5 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-white">
          Parameters <span class="text-xs font-normal text-slate-500">${ep.paramsNote ?? ''}</span>
        </h4>
        <div class="mt-2">${paramsTable(ep.params)}</div>` : ''}
      ${ep.attributes ? `
        <h4 class="mt-5 text-sm font-semibold text-white">Attributes</h4>
        <div class="mt-2">${ep.attributes}</div>` : ''}
      ${ep.extraHtml ?? ''}
      ${exampleDetails(ep)}
    </section>`;
}

const CATEGORIES = [
  { id: 'getting-started', short: 'Getting started', icon: 'rocket', title: 'Getting started' },
  { id: 'uploading', short: 'Uploading', icon: 'cloud-upload', title: 'Uploading' },
  { id: 'contents', short: 'Files & folders', icon: 'folder', title: 'Files & folders' },
  { id: 'direct-links', short: 'Direct links', icon: 'link', title: 'Direct links' },
  { id: 'accounts', short: 'Accounts', icon: 'user-round', title: 'Accounts' },
];

const ENDPOINT_SECTIONS = [
  {
    id: 'uploading',
    intro: `Uploads do not go to ${code('api.gofile.io')}: they are handled by the upload fleet, which routes each file to the best storage server.`,
    endpoints: [
      {
        id: 'upload-file',
        method: 'POST',
        url: 'https://upload.gofile.io/uploadfile',
        description:
          'Upload a file. With no parameters at all, a guest account is created on the fly, a new public folder is generated at its root, and the file lands in it — the response carries everything needed to keep using both.',
        callouts: [
          {
            tone: 'info',
            icon: 'info',
            html: `Uploading without a token creates a <strong class="font-semibold text-white">guest account</strong>: the response then includes a ${code('guestToken')}. Reuse it (and the returned ${code('parentFolder')}) in subsequent requests to keep uploading into the same account and folder.`,
          },
          {
            tone: 'warning',
            icon: 'triangle-alert',
            html: `Free accounts are capped at 10,000 stored contents — uploads past the cap fail with ${code('error-limits')}. Premium limits scale with the plan.`,
          },
        ],
        paramsNote: 'Content-Type: multipart/form-data',
        params: [
          ['file', 'file', true, 'The file to upload.'],
          ['folderId', 'string', false, `UUID of the destination folder. Omit to create a new public folder at the account root.`],
          ['token', 'string', false, `Account token. May also be sent as an ${code('Authorization: Bearer')} header instead — without either, a guest account is created.`],
        ],
        extraHtml: `
          <h4 class="mt-5 text-sm font-semibold text-white">Regional endpoints</h4>
          <p class="mt-1.5 text-sm leading-relaxed text-slate-400">The closest region is picked automatically. To pin a region, use its hostname instead (on the website, the same pinning lives in the profile preferences):</p>
          <div class="mt-2.5 grid gap-2 sm:grid-cols-2">
            ${[
              ['upload.gofile.io', 'Automatic (closest region)'],
              ...UPLOAD_REGIONS.map((region) => [region.host, region.label]),
            ]
              .map(
                ([host, region]) => `
                  <div class="flex items-baseline gap-2 rounded-lg bg-white/[0.04] px-3 py-2 ring-1 ring-white/10">
                    <code class="font-mono text-xs text-sky-400">${host}</code>
                    <span class="text-xs text-slate-400">${region}</span>
                  </div>`
              )
              .join('')}
          </div>`,
        exampleOpen: true,
        request: `curl -X POST https://upload.gofile.io/uploadfile \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -F "file=@report.pdf" \\
  -F "folderId=9f8e7d6c-5b4a-3928-1716-151413121110"`,
        response: `{
  "status": "ok",
  "data": {
    "id": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f",
    "type": "file",
    "name": "report.pdf",
    "parentFolder": "9f8e7d6c-5b4a-3928-1716-151413121110",
    "parentFolderCode": "x7k2p9Qm",
    "downloadPage": "https://gofile.io/d/x7k2p9Qm",
    "code": "Qp9w8eR7",
    "size": 2481621,
    "md5": "0f8adc1149b1a2c3d4e5f60718293a4b",
    "mimetype": "application/pdf",
    "createTime": 1754512800,
    "modTime": 1754512800,
    "servers": ["store-1"]
  }
}`,
      },
    ],
  },
  {
    id: 'contents',
    intro: `Every file and folder lives under the account's root folder. Mutations take UUIDs only; the read endpoint also resolves share codes.`,
    endpoints: [
      {
        id: 'create-folder',
        method: 'POST',
        url: 'https://api.gofile.io/contents/createFolder',
        description: 'Create a folder inside a parent folder. The new folder inherits access (public, password, expiry) from its parent; change it afterwards with the update endpoint.',
        paramsNote: 'Content-Type: application/json',
        params: [
          ['parentFolderId', 'string', true, `UUID of the parent folder — the account's root folder UUID for a top-level folder.`],
          ['folderName', 'string', false, 'Display name. Omit to auto-generate a unique name.'],
          ['public', 'boolean', false, `Shareable by link. Omit to inherit the parent's setting. Every folder gets an 8-character share code at creation, returned as ${code('code')} — the short link is reachable while the folder is public.`],
        ],
        request: `curl -X POST https://api.gofile.io/contents/createFolder \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"parentFolderId": "9f8e7d6c-5b4a-3928-1716-151413121110", "folderName": "Invoices", "public": true}'`,
        response: `{
  "status": "ok",
  "data": {
    "id": "1a2b3c4d-5e6f-4a5b-8c9d-0e1f2a3b4c5d",
    "type": "folder",
    "name": "Invoices",
    "parentFolder": "9f8e7d6c-5b4a-3928-1716-151413121110",
    "code": "k41xz7Qm",
    "createTime": 1754512800,
    "modTime": 1754512800
  }
}`,
      },
      {
        id: 'get-content',
        method: 'GET',
        url: 'https://api.gofile.io/contents/{contentId}',
        premium: true,
        description: `Read a folder — its metadata plus its children — or a single file's metadata. ${code('contentId')} accepts a content UUID or its share code — 8 characters on newly created folders and files, 6 on legacy public folders. A file returns its own payload, without children.`,
        callouts: [
          {
            tone: 'info',
            icon: 'crown',
            html: `Direct API access to listings is Premium-only: other tiers receive ${code('error-notPremium')}.`,
          },
        ],
        paramsNote: 'Query parameters',
        params: [
          ['contentId', 'string', true, `Folder or file UUID, or its share code (8 characters on new content; 6-character legacy codes keep working).`, true],
          ['password', 'string', false, 'SHA-256 hash of the folder password — only for password-protected folders.'],
          ['page', 'integer', false, `Page number, starting at 1. Combine with ${code('pageSize')}.`],
          ['pageSize', 'integer', false, `Items per page. Pagination info is returned next to ${code('data')} in a ${code('metadata')} object.`],
          ['sortField', 'string', false, `${code('createTime')} (default), ${code('name')}, ${code('size')}, ${code('downloads')} or ${code('mimetype')}.`],
          ['sortDirection', 'integer', false, `${code('1')} ascending, ${code('-1')} descending (default).`],
          ['contentFilter', 'string', false, 'Case-insensitive substring filter on child names and tags.'],
          ['maxdepth', 'integer', false, 'Nested children depth, 1–16 (default 1).'],
        ],
        request: `curl "https://api.gofile.io/contents/x7k2p9Qm?page=1&pageSize=100" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{
  "status": "ok",
  "data": {
    "id": "9f8e7d6c-5b4a-3928-1716-151413121110",
    "type": "folder",
    "name": "Invoices",
    "code": "x7k2p9",
    "public": true,
    "isOwner": true,
    "childrenCount": 1,
    "children": {
      "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f": {
        "id": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f",
        "type": "file",
        "name": "report.pdf",
        "size": 2481621,
        "md5": "0f8adc1149b1a2c3d4e5f60718293a4b",
        "mimetype": "application/pdf",
        "createTime": 1754512800,
        "servers": ["store-1"],
        "serverSelected": "store-1",
        "link": "https://store-1.gofile.io/download/web/d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f/report.pdf"
      }
    }
  },
  "metadata": { "page": 1, "pageSize": 100, "totalCount": 1, "totalPages": 1, "hasNextPage": false }
}`,
      },
      {
        id: 'update-content',
        method: 'PUT',
        url: 'https://api.gofile.io/contents/{contentId}/update',
        description: 'Update one attribute of a file or folder per call.',
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentId', 'string', true, 'Content UUID (share codes are not accepted by mutations).', true],
          ['attribute', 'string', true, 'The attribute to modify — see the table below.'],
          ['attributeValue', 'mixed', true, `The new value; the expected format depends on the attribute. For removable attributes, an empty value deletes them.`],
          ['deleteAfterExpiry', 'boolean', false, 'Only with expiry: Premium folder owners may explicitly opt into permanent recursive deletion. Defaults to false when omitted. Guest/standard content is deleted at expiration regardless.'],
        ],
        attributes: tripleTable(
          ['Attribute', 'Applies to', 'Value format'],
          [
            ['name', 'files & folders', 'New content name (max 255 characters).'],
            ['description', 'folders', 'Text shown on the download page (markdown supported), max 2,000 characters. Empty removes it.'],
            ['tags', 'files & folders', `Comma-separated tags — letters, digits, ${code('-')} and ${code('_')}, 25 characters each. Empty removes all tags.`],
            ['public', 'folders', `${code('true')} / ${code('false')}. Making a folder public returns its share code (assigning one first if the folder predates universal share codes).`],
            ['password', 'folders', `4–100 characters; empty removes it. Clients conventionally store the SHA-256 hex of the plaintext, which is what readers then send as the ${code('password')} parameter.`],
            ['expiry', 'folders', `Expiration date as a Unix timestamp; empty removes it and clears deletion consent. Premium: visitor access expires, content is kept unless deleteAfterExpiry is true. Guest/standard: permanently deletes the folder and all descendants, without the recycle bin. Membership is checked at cleanup time. Rejected on the root folder (${code('error-rootFolder')}).`],
            ['modTime', 'files & folders', 'Modification time as a Unix timestamp.'],
          ]
        ),
        request: `curl -X PUT https://api.gofile.io/contents/1a2b3c4d-5e6f-4a5b-8c9d-0e1f2a3b4c5d/update \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"attribute": "tags", "attributeValue": "invoices,2026"}'`,
        response: `{
  "status": "ok",
  "data": {
    "id": "1a2b3c4d-5e6f-4a5b-8c9d-0e1f2a3b4c5d",
    "type": "folder",
    "name": "Invoices",
    "createTime": 1754512800,
    "modTime": 1754599200
  }
}`,
      },
      {
        id: 'delete-contents',
        method: 'DELETE',
        url: 'https://api.gofile.io/contents',
        description: 'Delete files and/or folders. Deleting a folder removes everything inside it, recursively.',
        callouts: [
          {
            tone: 'info',
            icon: 'recycle',
            html: `If the account has its <strong class="font-semibold text-white">recycle bin</strong> enabled, deletions land there first (recoverable) instead of being erased immediately.`,
          },
          {
            tone: 'danger',
            icon: 'octagon-alert',
            html: `Otherwise deletion is <strong class="font-semibold text-white">permanent and cannot be undone</strong>. Only your own content can be deleted (${code('error-owner')} otherwise); the root folder and the recycle bin are protected (${code('error-protectedFolder')}).`,
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentsId', 'string', true, 'Comma-separated list of content UUIDs to delete.'],
        ],
        request: `curl -X DELETE https://api.gofile.io/contents \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"contentsId": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f,1a2b3c4d-5e6f-4a5b-8c9d-0e1f2a3b4c5d"}'`,
        response: `{ "status": "ok", "data": {} }`,
      },
      {
        id: 'copy-contents',
        method: 'POST',
        url: 'https://api.gofile.io/contents/copy',
        premium: true,
        description: 'Copy files and/or folders into a destination folder of your account. The copies are independent new content with their own UUIDs; the originals are untouched.',
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentsId', 'string', true, 'Comma-separated list of content UUIDs to copy.'],
          ['folderId', 'string', true, 'UUID of the destination folder.'],
          ['password', 'string', false, 'SHA-256 hash of the password, when copying password-protected content.'],
        ],
        request: `curl -X POST https://api.gofile.io/contents/copy \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"contentsId": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f", "folderId": "9f8e7d6c-5b4a-3928-1716-151413121110"}'`,
        response: `{ "status": "ok", "data": {} }`,
      },
      {
        id: 'move-contents',
        method: 'PUT',
        url: 'https://api.gofile.io/contents/move',
        premium: true,
        description: 'Move files and/or folders into another folder of your account. All attributes and permissions are preserved — only the location changes.',
        callouts: [
          {
            tone: 'warning',
            icon: 'triangle-alert',
            html: 'Moving a folder moves its <strong class="font-semibold text-white">whole tree</strong> with it. Both the moved content and the destination must belong to your account.',
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentsId', 'string', true, 'Comma-separated list of content UUIDs to move.'],
          ['folderId', 'string', true, 'UUID of the destination folder.'],
        ],
        request: `curl -X PUT https://api.gofile.io/contents/move \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"contentsId": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f", "folderId": "9f8e7d6c-5b4a-3928-1716-151413121110"}'`,
        response: `{ "status": "ok", "data": {} }`,
      },
      {
        id: 'import-contents',
        method: 'POST',
        url: 'https://api.gofile.io/contents/import',
        premium: true,
        description: `Save content shared with you into your own account: the items are copied into your <strong class="font-semibold text-white">root folder</strong>. The UUIDs come from the shared folder's listing.`,
        callouts: [
          {
            tone: 'warning',
            icon: 'triangle-alert',
            html: `Password-protected content requires its ${code('password')}. When importing a folder, children you are not allowed to read may be skipped instead of failing the whole import.`,
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentsId', 'string', true, 'Comma-separated list of content UUIDs to import.'],
          ['password', 'string', false, 'SHA-256 hash of the password protecting the source content.'],
        ],
        request: `curl -X POST https://api.gofile.io/contents/import \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"contentsId": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f"}'`,
        response: `{
  "status": "ok",
  "data": {
    "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f": { "status": "ok", "data": { "id": "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b" } }
  }
}`,
      },
      {
        id: 'search-contents',
        method: 'GET',
        url: 'https://api.gofile.io/contents/search',
        premium: true,
        description: `Search a folder <strong class="font-semibold text-white">recursively</strong> by name or tags. Matches are case-insensitive substrings (${code('doc')} matches ${code('document.pdf')}). The response is an object keyed by content UUID.`,
        paramsNote: 'Query parameters',
        params: [
          ['contentId', 'string', true, `UUID or share code of the folder to search in.`],
          ['searchedString', 'string', true, 'Text to match against content names and tags.'],
          ['password', 'string', false, 'SHA-256 hash of the folder password, when protected.'],
          ['createTimeFrom', 'integer', false, 'Only content created at or after this Unix timestamp.'],
          ['createTimeTo', 'integer', false, 'Only content created at or before this Unix timestamp.'],
        ],
        request: `curl "https://api.gofile.io/contents/search?contentId=x7k2p9&searchedString=invoice" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{
  "status": "ok",
  "data": {
    "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f": {
      "id": "d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f",
      "type": "file",
      "name": "invoice-2026-07.pdf",
      "size": 2481621,
      "createTime": 1754512800
    }
  }
}`,
      },
    ],
  },
  {
    id: 'direct-links',
    intro: `Direct links download content straight from the storage servers, bypassing the download page — for files the raw file, for folders a ZIP archive generated on the fly. A Premium feature.`,
    endpoints: [
      {
        id: 'create-direct-link',
        method: 'POST',
        url: 'https://api.gofile.io/contents/{contentId}/directlinks',
        premium: true,
        description: 'Create a direct link for a file or folder. Access can be restricted with an expiry, an IP allowlist, domain rules, or HTTP basic auth — combined freely.',
        callouts: [
          {
            tone: 'info',
            icon: 'info',
            html: 'A content can carry up to <strong class="font-semibold text-white">100 direct links</strong>, each with its own restrictions.',
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentId', 'string', true, 'Content UUID (file or folder).', true],
          ['expireTime', 'integer', false, 'Expiry as a Unix timestamp. Omit for a link that never expires.'],
          ['sourceIpsAllowed', 'array', false, `IPv4 addresses allowed to use the link, e.g. ${code('["203.0.113.10", "198.51.100.2"]')}. Omit to allow any IP.`],
          ['domainsAllowed', 'array', false, `Only these referring domains may use the link, e.g. ${code('["example.com"]')}. Omit to allow any origin.`],
          ['domainsBlocked', 'array', false, 'Referring domains that are explicitly blocked.'],
          ['auth', 'array', false, `${code('"user:password"')} pairs, e.g. ${code('["jane:s3cret"]')} — the link then requires HTTP basic authentication.`],
        ],
        request: `curl -X POST https://api.gofile.io/contents/d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f/directlinks \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"expireTime": 1786051200, "sourceIpsAllowed": ["203.0.113.10"]}'`,
        response: `{
  "status": "ok",
  "data": {
    "id": "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d",
    "directLink": "https://store.gofile.io/download/direct/7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d/report.pdf",
    "expireTime": 1786051200,
    "sourceIpsAllowed": ["203.0.113.10"],
    "domainsAllowed": [],
    "domainsBlocked": [],
    "auth": []
  }
}`,
      },
      {
        id: 'update-direct-link',
        method: 'PUT',
        url: 'https://api.gofile.io/contents/{contentId}/directlinks/{directLinkId}',
        premium: true,
        description: 'Update the restrictions of an existing direct link.',
        callouts: [
          {
            tone: 'warning',
            icon: 'triangle-alert',
            html: `<strong class="font-semibold text-white">PATCH semantics:</strong> a field you omit keeps its current value. To remove a restriction, send an empty array ${code('[]')} — or the never-expires sentinel ${code('4102444800')} for ${code('expireTime')}.`,
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['contentId', 'string', true, 'Content UUID the link belongs to.', true],
          ['directLinkId', 'string', true, 'UUID of the direct link, returned at creation.', true],
          ['expireTime', 'integer', false, `New expiry as a Unix timestamp; ${code('4102444800')} means "never".`],
          ['sourceIpsAllowed', 'array', false, 'Replacement IPv4 allowlist.'],
          ['domainsAllowed', 'array', false, 'Replacement list of allowed referring domains.'],
          ['domainsBlocked', 'array', false, 'Replacement list of blocked referring domains.'],
          ['auth', 'array', false, `Replacement ${code('"user:password"')} pairs.`],
        ],
        request: `curl -X PUT https://api.gofile.io/contents/d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f/directlinks/7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"sourceIpsAllowed": [], "expireTime": 4102444800}'`,
        response: `{
  "status": "ok",
  "data": {
    "id": "7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d",
    "directLink": "https://store.gofile.io/download/direct/7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d/report.pdf",
    "expireTime": 4102444800,
    "sourceIpsAllowed": []
  }
}`,
      },
      {
        id: 'delete-direct-link',
        method: 'DELETE',
        url: 'https://api.gofile.io/contents/{contentId}/directlinks/{directLinkId}',
        premium: true,
        description: 'Permanently remove a direct link. Only the link is deleted — the content itself and its other direct links are unaffected.',
        paramsNote: 'No body',
        params: [
          ['contentId', 'string', true, 'Content UUID the link belongs to.', true],
          ['directLinkId', 'string', true, 'UUID of the direct link to delete.', true],
        ],
        request: `curl -X DELETE "https://api.gofile.io/contents/d4c5e6f7-a8b9-4c0d-9e1f-2a3b4c5d6e7f/directlinks/7a8b9c0d-1e2f-4a3b-9c4d-5e6f7a8b9c0d" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{ "status": "ok", "data": {} }`,
      },
    ],
  },
  {
    id: 'accounts',
    intro: 'One account is enough for most integrations: create it once, store its token, and reuse it for every call.',
    endpoints: [
      {
        id: 'create-account',
        method: 'POST',
        url: 'https://api.gofile.io/accounts',
        description: `Create an account — <strong class="font-semibold text-white">no token needed</strong>, this is the entry point. With an empty body a guest account is created and its token returned immediately. With an ${code('email')}, a standard account is created and a sign-in link (carrying the token) is sent to that address.`,
        callouts: [
          {
            tone: 'tip',
            icon: 'lightbulb',
            html: 'Create <strong class="font-semibold text-white">one</strong> account and reuse its token — do not mint an account per upload. (Uploading without a token also auto-creates a guest account; see Uploading.)',
          },
        ],
        paramsNote: 'Content-Type: application/json',
        params: [
          ['email', 'string', false, 'Email address for a standard, recoverable account. Omit for an anonymous guest account.'],
        ],
        request: `curl -X POST https://api.gofile.io/accounts \\
  -H "Content-Type: application/json" \\
  -d '{}'`,
        response: `{
  "status": "ok",
  "data": {
    "id": "8b9c0d1e-2f3a-4b4c-ad5e-6f7a8b9c0d1e",
    "rootFolder": "9f8e7d6c-5b4a-3928-1716-151413121110",
    "tier": "guest",
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…"
  }
}`,
      },
      {
        id: 'get-account-id',
        method: 'GET',
        url: 'https://api.gofile.io/accounts/getid',
        description: 'Resolve the account behind the current token: its id, email and tier. Useful to check which account a token belongs to.',
        request: `curl https://api.gofile.io/accounts/getid \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{
  "status": "ok",
  "data": {
    "id": "8b9c0d1e-2f3a-4b4c-ad5e-6f7a8b9c0d1e",
    "email": "jane@example.com",
    "tier": "premium"
  }
}`,
      },
      {
        id: 'get-account',
        method: 'GET',
        url: 'https://api.gofile.io/accounts/{accountId}',
        description: `Full account details: tier, root folder, plan limits and usage statistics. The requested id must belong to the token's account (${code('error-accountId')} otherwise).`,
        paramsNote: 'Path parameter',
        params: [
          ['accountId', 'string', true, `Account UUID, as returned by ${code('/accounts/getid')}.`, true],
        ],
        request: `curl https://api.gofile.io/accounts/8b9c0d1e-2f3a-4b4c-ad5e-6f7a8b9c0d1e \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{
  "status": "ok",
  "data": {
    "id": "8b9c0d1e-2f3a-4b4c-ad5e-6f7a8b9c0d1e",
    "email": "jane@example.com",
    "tier": "premium",
    "premiumType": "subscription",
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…",
    "rootFolder": "9f8e7d6c-5b4a-3928-1716-151413121110",
    "createTime": 1719856800,
    "statsCurrent": { "storage": 2481621, "fileCount": 1, "folderCount": 2 }
  }
}`,
      },
      {
        id: 'reset-token',
        method: 'POST',
        url: 'https://api.gofile.io/accounts/{accountId}/resettoken',
        description: 'Invalidate the current token and generate a new one. A sign-in link carrying the new token is emailed to the account\'s address.',
        callouts: [
          {
            tone: 'danger',
            icon: 'octagon-alert',
            html: `The old token stops working <strong class="font-semibold text-white">immediately</strong> — every app and device using it must be updated. Never reset a <strong class="font-semibold text-white">guest</strong> account's token: its synthetic address reaches no inbox, so the new token is lost and the account becomes unrecoverable.`,
          },
        ],
        paramsNote: 'Path parameter',
        params: [
          ['accountId', 'string', true, `Account UUID, as returned by ${code('/accounts/getid')}.`, true],
        ],
        request: `curl -X POST https://api.gofile.io/accounts/8b9c0d1e-2f3a-4b4c-ad5e-6f7a8b9c0d1e/resettoken \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`,
        response: `{ "status": "ok", "data": {} }`,
      },
    ],
  },
];

function tokenChipHtml(account, revealToken) {
  if (!account) {
    // Boot skeleton (first-ever visit, guest still minting).
    return `
      <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4" aria-hidden="true">
        <div class="h-4 w-40 animate-pulse rounded-full bg-white/10"></div>
        <div class="mt-2.5 h-[38px] animate-pulse rounded-lg bg-white/5"></div>
      </div>`;
  }
  const guest = isGuestAccount(account);
  const masked = '•'.repeat(24);
  return `
    <div class="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div class="flex items-center justify-between gap-2">
        <span class="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-300">
          ${icon('key-round', 'size-4 shrink-0 text-amber-400')}
          <span class="truncate">Your API token <span class="font-normal text-slate-500">· ${escapeHtml(accountDisplayName(account))}</span></span>
        </span>
        <div class="flex shrink-0 items-center gap-1">
          <button type="button" data-reveal-token title="${revealToken ? 'Hide token' : 'Reveal token'}"
                  aria-label="${revealToken ? 'Hide token' : 'Reveal token'}" aria-pressed="${revealToken}"
                  class="icon-btn size-8">
            ${icon(revealToken ? 'eye-off' : 'eye', 'size-4')}
          </button>
          <button type="button" data-copy-value="${escapeHtml(account.token)}" data-copy-label="API token"
                  title="Copy token" aria-label="Copy API token" class="icon-btn size-8">
            ${icon('copy', 'size-4')}
          </button>
        </div>
      </div>
      <code class="mt-2 block break-all rounded-lg bg-surface-base/70 px-3 py-2.5 font-mono text-xs ${revealToken ? 'text-slate-200' : 'select-none text-slate-500'}">${escapeHtml(revealToken ? account.token : masked)}</code>
      <p class="mt-2 text-[11px] leading-relaxed text-slate-500">
        ${guest
          ? 'This is a <span class="font-semibold text-slate-300">guest account</span>: its token is the only way back in — save it somewhere safe, or add an account with your email address from the sidebar.'
          : 'Token of the account currently active on this device — switch accounts from the sidebar to use a different one.'}
      </p>
    </div>`;
}

function authSectionHtml() {
  return `
    <section class="panel scroll-mt-24 p-5 sm:p-6">
      <h3 class="flex items-center gap-2.5 text-base font-semibold text-white">
        ${icon('key-round', 'size-5 shrink-0 text-brand-400')} Authentication
      </h3>
      <div class="mt-4 space-y-4">
        <p class="text-sm leading-relaxed text-slate-300">
          Every API request is authenticated with an <strong class="font-semibold text-white">account token</strong> — yours is below, and on your ${apiLink('/myprofile', 'profile page')}. Three equivalent ways to send it:
        </p>
        ${tripleTable(
          ['Where', 'How', 'Applies to'],
          [
            ['Authorization', `${code('Authorization: Bearer YOUR_API_TOKEN')}`, 'Every request — recommended.'],
            ['token', `${code('?token=YOUR_API_TOKEN')}`, 'GET requests only.'],
            ['token', `${code('"token": "YOUR_API_TOKEN"')} in the JSON body`, 'Non-GET requests only.'],
          ]
        )}
        <div id="api-token-slot" class="min-h-[92px]"></div>
        ${callout(
          'danger',
          'shield-alert',
          `The token authenticates <strong class="font-semibold text-white">as the account itself</strong> — anyone holding it has full access. Keep it server-side: never embed it in public client-side code or commit it to a repository.`
        )}
        ${callout(
          'info',
          'crown',
          `Endpoints badged ${premiumBadge()} require a Premium account. Everything else — uploading, creating folders, updating and deleting content — works with any account, including guests.`
        )}
      </div>
    </section>`;
}

function conventionsSectionHtml() {
  return `
    <section class="panel scroll-mt-24 p-5 sm:p-6">
      <h3 class="flex items-center gap-2.5 text-base font-semibold text-white">
        ${icon('braces', 'size-5 shrink-0 text-brand-400')} Requests &amp; responses
      </h3>
      <div class="mt-4 space-y-4">
        <p class="text-sm leading-relaxed text-slate-300">
          All endpoints live under ${code('https://api.gofile.io')} (uploads excepted — see ${apiLink('#api-cat-uploading', 'Uploading')}), speak JSON in and out, and are CORS-enabled, so browser-based integrations work too.
        </p>
        <p class="text-sm leading-relaxed text-slate-300">Every response is wrapped in the same envelope:</p>
        <div class="grid gap-3 sm:grid-cols-2">
          ${codeBlock(`{
  "status": "ok",
  "data": { }
}`, 'Success')}
          ${codeBlock(`{
  "status": "error-notPremium"
}`, 'Error')}
        </div>
        ${callout(
          'warning',
          'triangle-alert',
          `Always branch on the ${code('status')} field, not the HTTP code alone — a few endpoints historically answer <strong class="font-semibold text-white">HTTP 200 with an error status</strong>.`
        )}
        <h4 class="text-sm font-semibold text-white">Common error statuses</h4>
        ${tripleTable(
          ['Status', 'HTTP', 'Meaning'],
          [
            ['error-token', '401', 'No token provided, or the token was rejected.'],
            ['error-accountId', '403', `The requested account id does not match the token's account.`],
            ['error-notPremium', '401', 'The endpoint requires a Premium account.'],
            ['error-rateLimit', '429', 'Rate limit exceeded — back off and retry later.'],
            ['error-limits', '403', 'Account quota exceeded (storage or content count).'],
            ['error-notFound', '404', 'Unknown content — also returned to non-owners for recycled content.'],
            ['error-owner / error-notOwner', '401', 'The content belongs to another account.'],
            ['error-field', '400', `A parameter failed validation — the status names it (${code('error-contentsId')}, ${code('error-tags')}, …).`],
          ]
        )}
        <h4 class="text-sm font-semibold text-white">Conventions</h4>
        <ul class="space-y-3 text-sm">
          ${[
            ['clock', `All timestamps are <strong class="font-semibold text-white">Unix seconds</strong> (e.g. ${code('1754512800')}).`],
            ['fingerprint', `Content ids are UUIDs. Folders and files additionally carry a <strong class="font-semibold text-white">share code</strong> — 8 characters on newly created content, 6 on legacy public folders, both accepted indefinitely. ${code('GET /contents/{contentId}')} accepts either form; mutations require the UUID. A code grants no extra access: private content stays owner-only.`],
            ['list', `Folder listings paginate with ${code('page')} / ${code('pageSize')}; totals come back in a ${code('metadata')} object next to ${code('data')}.`],
            ['recycle', `On accounts with the recycle bin enabled, deletions are recoverable. The bin endpoints are deliberately left out of this reference while the feature is in beta.`],
          ]
            .map(
              ([iconName, html]) => `
                <li class="flex items-start gap-2.5">
                  ${icon(iconName, 'mt-0.5 size-4 shrink-0 text-slate-500')}
                  <span class="leading-relaxed text-slate-300">${html}</span>
                </li>`
            )
            .join('')}
        </ul>
      </div>
    </section>`;
}

function rateLimitsSectionHtml() {
  return `
    <section class="panel scroll-mt-24 p-5 sm:p-6">
      <h3 class="flex items-center gap-2.5 text-base font-semibold text-white">
        ${icon('gauge', 'size-5 shrink-0 text-brand-400')} Rate limits
      </h3>
      <div class="mt-4 space-y-4">
        <p class="text-sm leading-relaxed text-slate-300">
          Rate limits are enforced <strong class="font-semibold text-white">per endpoint</strong>, both per IP address and per account. Exceeded limits answer ${code('429')} with ${code('error-rateLimit')} — back off and retry.
        </p>
        <div class="rounded-xl bg-white/[0.04] p-4 ring-1 ring-white/10">
          <p class="text-sm leading-relaxed text-slate-300">For security reasons, the exact values are not publicly disclosed. Normal API usage never comes close to them.</p>
        </div>
        ${callout(
          'warning',
          'triangle-alert',
          'Repeatedly exceeding rate limits may result in <strong class="font-semibold text-white">automatic IP bans</strong>.'
        )}
        <p class="text-sm leading-relaxed text-slate-400">
          Need higher limits for a real use case? ${apiLink('/contact', 'Contact us')} to discuss custom solutions.
        </p>
      </div>
    </section>`;
}

function structureSectionHtml() {
  return `
    <section class="panel scroll-mt-24 p-5 sm:p-6">
      <h3 class="flex items-center gap-2.5 text-base font-semibold text-white">
        ${icon('folder-tree', 'size-5 shrink-0 text-brand-400')} Account structure
      </h3>
      <div class="mt-4 space-y-4">
        <p class="text-sm leading-relaxed text-slate-300">
          Every account owns a permanent <strong class="font-semibold text-white">root folder</strong>; all files and folders live somewhere under it:
        </p>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-white/[0.04] p-4 font-mono text-xs ring-1 ring-white/10">
          <span class="rounded-md bg-brand-500/15 px-2 py-1 font-semibold text-brand-300">Account</span>
          ${icon('arrow-right', 'size-3.5 shrink-0 text-slate-600')}
          <span class="rounded-md bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-300">Root folder</span>
          ${icon('arrow-right', 'size-3.5 shrink-0 text-slate-600')}
          <span class="rounded-md bg-white/[0.07] px-2 py-1 text-slate-300">Files &amp; subfolders</span>
        </div>
        <p class="text-sm leading-relaxed text-slate-400">
          The root folder cannot be deleted, moved or expired. Its UUID is the ${code('rootFolder')} field of the ${apiLink('#api-ep-get-account', 'account details')} endpoint — start there to walk the tree.
        </p>
      </div>
    </section>`;
}

/** execCommand fallback — the async clipboard API needs a secure context/permission. */
async function copyText(text, label = 'Copied to clipboard') {
  let ok;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
  }
  if (ok) toast.success(label);
  else toast.error('Clipboard unavailable — copy it manually');
}

let view = null;

/** Repaint ONLY the token chip (scroll/focus/details state survive account switches). */
function paintTokenChip() {
  if (!view) return;
  const slot = $('#api-token-slot', view.outlet);
  if (!slot) return;
  slot.innerHTML = tokenChipHtml(getActiveAccount(), view.revealToken);
  refreshIcons();
}

/** replaceState only — no history entry, so Back never re-renders the page. */
function scrollToHash(outlet, hash) {
  const target = outlet.querySelector(hash);
  if (!target) return;
  history.replaceState(null, '', hash);
  target.scrollIntoView({ block: 'start' });
}

function onOutletClick(event) {
  if (!view) return;

  const anchor = event.target.closest('[data-api-anchor], [data-api-chip]');
  if (anchor) {
    event.preventDefault();
    scrollToHash(view.outlet, anchor.getAttribute('href'));
    return;
  }

  const codeButton = event.target.closest('[data-copy-code]');
  if (codeButton) {
    const source = codeButton.closest('[data-codeblock]')?.querySelector('code')?.textContent ?? '';
    if (source) copyText(source);
    return;
  }

  const valueButton = event.target.closest('[data-copy-value]');
  if (valueButton) {
    copyText(valueButton.dataset.copyValue, valueButton.dataset.copyLabel ?? 'Copied to clipboard');
    return;
  }

  if (event.target.closest('[data-reveal-token]')) {
    view.revealToken = !view.revealToken;
    paintTokenChip();
    // The repaint swaps the button's DOM node — return focus to it.
    $('[data-reveal-token]', view.outlet)?.focus({ preventScroll: true });
  }
}

export const apiPage = {
  title: 'API',
  description:
    'HariFile REST API documentation: authentication, rate limits and every endpoint — uploads, files & folders, direct links and accounts — with copyable examples.',

  render() {
    return `
      <div class="mx-auto max-w-4xl">
        <header class="mb-8 text-center sm:mb-10">
          <span class="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
            ${icon('braces', 'size-7')}
          </span>
          <h1 class="text-2xl font-bold tracking-tight text-white sm:text-3xl">API Documentation</h1>
          <p class="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">
            Integrate HariFile's storage and content delivery into your applications with the REST API.
          </p>
          <p class="mx-auto mt-5 inline-flex items-center gap-1.5 rounded-full border border-brand-500/25 bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-300">
            ${icon('flask-conical', 'size-3.5')} The API is in beta — endpoints may evolve, check this page regularly.
          </p>
        </header>

        <nav aria-label="API documentation sections" class="mb-8 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
          ${CATEGORIES.map(
            (category) => `
              <a href="#api-cat-${category.id}" data-api-chip
                 class="inline-flex shrink-0 items-center rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-brand-500/40 hover:bg-brand-500/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400">${category.short}</a>`
          ).join('')}
        </nav>

        <div class="space-y-10">
          <section id="api-cat-getting-started" class="scroll-mt-24 space-y-5">
            <h2 class="flex items-center gap-2.5 px-1 text-lg font-semibold text-white">
              ${icon('rocket', 'size-5 shrink-0 text-brand-400')} Getting started
            </h2>
            ${authSectionHtml()}
            ${conventionsSectionHtml()}
            ${rateLimitsSectionHtml()}
            ${structureSectionHtml()}
          </section>

          ${ENDPOINT_SECTIONS.map(
            (section) => `
              <section id="api-cat-${section.id}" class="scroll-mt-24 space-y-5">
                <h2 class="flex items-center gap-2.5 px-1 text-lg font-semibold text-white">
                  ${icon(CATEGORIES.find((c) => c.id === section.id)?.icon ?? 'braces', 'size-5 shrink-0 text-brand-400')} ${CATEGORIES.find((c) => c.id === section.id)?.title ?? section.id}
                </h2>
                ${section.intro ? `<p class="px-1 text-sm leading-relaxed text-slate-400">${section.intro}</p>` : ''}
                ${section.endpoints.map(endpointCard).join('')}
              </section>`
          ).join('')}
        </div>

        <section class="panel relative mt-10 overflow-hidden p-6 text-center sm:p-8">
          <div class="relative">
            <span class="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-400 ring-1 ring-brand-500/25">
              ${icon('mail', 'size-6')}
            </span>
            <h2 class="text-lg font-semibold text-white">Need help with integration?</h2>
            <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
              Something unclear, missing, or not working as documented? Send us a message — we read everything.
            </p>
            <a href="/contact" class="btn-primary mt-5">${icon('mail', 'size-4')} Contact us</a>
          </div>
        </section>
      </div>
    `;
  },

  async onMount(outlet) {
    view = { outlet, revealToken: false, unsubs: [] };
    outlet.addEventListener('click', onOutletClick);

    // Paint from cache, refine after boot (a first visit mints the guest), then follow account switches.
    paintTokenChip();
    await accountsReady;
    if (!view) return; // navigated away while booting
    paintTokenChip();
    view.unsubs = ['accounts', 'activeId'].map((key) => store.subscribe(key, paintTokenChip));

    // Deep links land on the section; a hash aimed at an example <details> opens
    // it. The router strips hashes from SPA navigations — this only fires on full
    // page loads.
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash) {
      const target = outlet.querySelector(`#${CSS.escape(hash)}`);
      if (target) {
        if (target.matches('details')) target.open = true;
        requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
      }
    }
  },

  onUnmount() {
    if (!view) return;
    view.outlet.removeEventListener('click', onOutletClick);
    for (const unsub of view.unsubs) unsub();
    view = null;
  },
};

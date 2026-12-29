import { apiFetch } from './api.js';

export function getAdminInfo(token, query) {
  return apiFetch(`/adminInfo?query=${encodeURIComponent(query)}`, { token });
}

export function generateGovReport(token, query) {
  return apiFetch(`/generateReportForGov?query=${encodeURIComponent(query)}`, {
    token,
    timeout: 610_000, // rare unindexed IP scans; slightly above nginx's 600s ceiling
  }).then((data) => String(data ?? ''));
}

export function generateVisitorsReport(token, id) {
  return apiFetch(`/generateVisitorsReport?id=${encodeURIComponent(id)}`, {
    token,
    timeout: 180_000, // the server scans 24h of authDownload records on the production DB
  }).then((data) => String(data ?? ''));
}

export function addPremium(token, accountId, days) {
  return apiFetch('/adminAddPremium', { method: 'POST', token, body: { accountId, days } });
}

export function addCredit(token, accountId, amount) {
  return apiFetch('/adminAddCredit', { method: 'POST', token, body: { accountId, amount } });
}

export function downgradeToStandard(token, accountId) {
  return apiFetch('/adminDowngradeToStandard', { method: 'POST', token, body: { accountId } });
}

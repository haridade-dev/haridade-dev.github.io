import { apiFetch } from './api.js';

export function sendReport({ type, email, description, folderCode, contentId }) {
  return apiFetch('/sendReport', {
    method: 'POST',
    body: { type, email, description, folderCode, contentId },
  });
}

export function getReports(token) {
  return apiFetch('/getReports', { token }).then((data) => data.reports ?? []);
}

export function moderateReport(token, reportId, action) {
  return apiFetch('/moderateReport', { method: 'POST', token, body: { reportId, action } });
}

export function autoModerateReports(token) {
  return apiFetch('/autoModerateReports', { method: 'POST', token, timeout: 180_000 });
}

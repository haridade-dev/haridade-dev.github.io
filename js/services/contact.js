import { apiFetch } from './api.js';

export function sendContactMessage({ name, email, subject, message }) {
  return apiFetch('/email', {
    method: 'POST',
    body: { name, email, subject, message },
  });
}

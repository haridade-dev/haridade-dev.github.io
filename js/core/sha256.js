/**
 * The API expects the sha256 of the plaintext password (folder password gate,
 * files/manager.js). crypto.subtle requires a secure context (https or localhost).
 */
export async function sha256Hex(message) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(message)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

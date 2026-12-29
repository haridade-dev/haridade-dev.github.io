export function initAnalytics() {
  const script = document.createElement('script');
  script.setAttribute('data-domain', 'gofile.io');
  script.src = 'https://s.gofile.io/js/script.js';
  document.head.appendChild(script);
}

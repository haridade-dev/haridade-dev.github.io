/**
 * Set at boot by app.js. Injected (not imported) to avoid the
 * app.js -> pages -> app.js import cycle.
 */
let router = null;

export function setRouter(instance) {
  router = instance;
}

export function navigate(to, options) {
  router?.navigate(to, options);
}

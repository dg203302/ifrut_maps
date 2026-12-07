(function () {
  'use strict';

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  // Phones: hide the status (notification) bar. Browsers only allow full screen
  // after a tap, so every tap re-enters it if it was left (e.g. with "back").
  // The installed app already opens full screen (manifest "display": "fullscreen").
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const root = document.documentElement;
  const canFull = root.requestFullscreen || root.webkitRequestFullscreen;
  const isFull = () => document.fullscreenElement || document.webkitFullscreenElement ||
    window.matchMedia('(display-mode: fullscreen)').matches;
  if (touch && canFull) {
    document.addEventListener('pointerup', (e) => {
      if (isFull() || e.target.closest('input, textarea')) return;
      const req = root.requestFullscreen
        ? root.requestFullscreen({ navigationUI: 'hide' })
        : root.webkitRequestFullscreen();
      if (req && req.catch) req.catch(() => {});
    });
  }

  // Popup to install the app (Android / Chrome): shows up when the browser allows it
  const DISMISS_KEY = 'ifrut.gps.installDismissed';
  const SNOOZE_DAYS = 7;
  const pop = document.getElementById('install');
  let deferred = null;

  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const snoozed = () => Date.now() - (+localStorage.getItem(DISMISS_KEY) || 0) < SNOOZE_DAYS * 864e5;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    if (standalone() || snoozed()) return;
    setTimeout(() => { if (deferred) pop.hidden = false; }, 1500);
  });

  // Closes with the same fade as the pause menu
  function hide() {
    if (pop.hidden) return;
    pop.classList.add('closing');
    setTimeout(() => { pop.hidden = true; pop.classList.remove('closing'); }, 170);
  }
  function dismiss() {
    hide();
    localStorage.setItem(DISMISS_KEY, Date.now());
  }

  document.getElementById('install-yes').addEventListener('click', async () => {
    hide();
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome !== 'accepted') localStorage.setItem(DISMISS_KEY, Date.now());
    deferred = null;
  });
  document.getElementById('install-no').addEventListener('click', dismiss);
  // Tapping the blurred background or pressing Esc also means "not now"
  pop.addEventListener('click', (e) => { if (e.target === pop) dismiss(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) dismiss(); });
  window.addEventListener('appinstalled', () => { hide(); deferred = null; });
})();

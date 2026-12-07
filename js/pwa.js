(function () {
  'use strict';

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  // Ventana para instalar la app (Android / Chrome): aparece cuando el navegador lo permite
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

  document.getElementById('install-yes').addEventListener('click', async () => {
    pop.hidden = true;
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome !== 'accepted') localStorage.setItem(DISMISS_KEY, Date.now());
    deferred = null;
  });
  document.getElementById('install-no').addEventListener('click', () => {
    pop.hidden = true;
    localStorage.setItem(DISMISS_KEY, Date.now());
  });
  window.addEventListener('appinstalled', () => { pop.hidden = true; deferred = null; });
})();

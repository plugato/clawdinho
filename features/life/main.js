const cosmic = require('../../core/cosmic');

// Quando o usuário saiu da mesa: o balão fala disso ('life:idle', true/false) e o boneco cochila.
// No Wayland quem sabe é o compositor (powerMonitor do Electron devolve sempre 0 lá); no resto, o Electron.
const IDLE_MS = 3 * 60 * 1000;

module.exports = ({ app, send }) => {
  const emit = idle => send('life:idle', idle);
  app.whenReady().then(() => cosmic(null, { idleMs: IDLE_MS, onIdle: emit }).idle.then(ok => {
    if (ok) return;
    const { powerMonitor } = require('electron');
    let idle = false;
    setInterval(() => {
      const now = powerMonitor.getSystemIdleTime() * 1000 >= IDLE_MS;
      if (now !== idle) emit(idle = now);
    }, 5000).unref();
  }));
};

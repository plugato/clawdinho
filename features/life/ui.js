// vida própria: cumprimenta, cochila quando você sai da mesa, acorda cumprimentando e se mexe de vez em quando
export default ui => {
  const hour = () => new Date().getHours();
  const greet = () => hour() < 5 ? 'Ainda acordado a essa hora? 🌙' : hour() < 12 ? 'Bom dia! ☀️' : hour() < 18 ? 'Boa tarde! 🌤️' : 'Boa noite! 🌙';
  const away = min => min < 90 ? `${Math.round(min)} min` : `${Math.round(min / 60)} h`;
  const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch {} };
  const today = () => new Date().toDateString();

  // --- soneca ---
  let idle = false, sleptAt = 0;
  ui.on('life:idle', v => {
    idle = v;
    if (v) {
      sleptAt = Date.now();
      ui.react('yawn');
      setTimeout(() => idle && ui.sleep(true), 2400); // boceja e dorme
      return;
    }
    const min = (Date.now() - sleptAt) / 60000;
    ui.sleep(false);
    if (min < 30) return void ui.react('stretch');
    ui.announce(`${greet()} Que bom que voltou, ficou fora por ${away(min)}.`, { act: 'wave' });
  });

  // --- ao abrir: cumprimenta, mas não a cada reinício (ex.: depois de atualizar) ---
  const seen = () => store('life:seen', Date.now());
  const last = +store('life:seen') || 0;
  seen(); setInterval(seen, 60000);
  if (Date.now() - last > 30 * 60000) setTimeout(() => ui.announce(`${greet()} Estou por aqui se precisar.`, { act: 'wave' }), 4000);

  // --- se mexe de vez em quando, e comenta a madrugada (uma vez por noite) ---
  const IDLE_ANIMS = ['yawn', 'stretch', 'look', 'look', 'spin'];
  (function tick() {
    setTimeout(() => {
      const s = ui.state;
      if (!s.sleeping && !s.thinking && !s.anim && performance.now() > s.talkUntil) {
        if (hour() < 5 && store('life:late') !== today()) {
          store('life:late', today());
          ui.announce('Já é tarde, hein? Que tal descansar um pouco? 😴', { act: 'yawn' });
        } else ui.react(IDLE_ANIMS[Math.floor(Math.random() * IDLE_ANIMS.length)]);
      }
      tick();
    }, 25000 + Math.random() * 45000);
  })();
};

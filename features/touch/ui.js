// carinho e cutucão no tronco do boneco (a conversa abre no clique, isso é por cima)
const pick = a => a[Math.floor(Math.random() * a.length)];
const ANGRY = ['Ei! Para de me cutucar! 😠', 'Já chega, hein! 😤', 'Eu sou um assistente, não um botão! 😠', 'Cutuca de novo pra ver o que acontece! 😡'];
const HAPPY = ['Hihi, que gostoso! 💕', 'Ahh, isso! Pode continuar! 😊', 'Ronc ronc... 🥰', 'Adoro carinho! ✨'];

export default ui => {
  const z = ui.zone;

  // clique: pula; muitos seguidos irritam
  let clicks = [], angryUntil = 0;
  z.addEventListener('click', () => {
    if (ui.state.sleeping) return; // quem acorda é o núcleo
    const now = Date.now();
    clicks = clicks.filter(t => now - t < 2500).concat(now);
    if (clicks.length >= 5 && now > angryUntil) {
      angryUntil = now + 9000; clicks = [];
      ui.react('angry'); return ui.toast(pick(ANGRY));
    }
    ui.react('jump');
  });

  // carinho: passar o mouse de um lado para o outro, sem parar, por um tempo
  let last = null, path = 0, petUntil = 0;
  z.addEventListener('pointermove', e => {
    const now = performance.now();
    if (last && now - last.t < 250) path += Math.hypot(e.clientX - last.x, e.clientY - last.y);
    else path = 0;
    last = { x: e.clientX, y: e.clientY, t: now };
    if (path > 700 && now > petUntil && !ui.state.sleeping) {
      petUntil = now + 12000; path = 0;
      ui.react('happy'); ui.toast(pick(HAPPY));
    }
  });
  z.addEventListener('pointerleave', () => { last = null; path = 0; });
};

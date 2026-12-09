import { state, react } from './avatar.js';

const bridge = window.clawdinho;
const $ = id => document.getElementById(id);
const stage = $('stage'), zone = $('zone'), bubble = $('bubble'), text = $('text'), actions = $('actions'), pic = $('pic'), q = $('q');

bridge.on('cursor', c => state.cursor = c);
if (window.matchMedia('(pointer: fine)').matches) {
  document.addEventListener('pointermove', e => { state.cursor = { x: e.clientX, y: e.clientY }; bridge.send('cursor:sync', e.clientX, e.clientY); });
}

// --- voz ---
const voiceBtn = $('voice');
let voiceOn = true, typing;
try { voiceOn = localStorage.getItem('voice') !== 'off'; } catch {}
const paintVoice = () => voiceBtn.textContent = voiceOn ? '🔊' : '🔇';
paintVoice();
voiceBtn.onclick = () => {
  voiceOn = !voiceOn; paintVoice(); speechSynthesis.cancel();
  try { localStorage.setItem('voice', voiceOn ? 'on' : 'off'); } catch {}
};

const ptVoice = () => {
  const vs = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('pt'));
  return vs.find(v => /natural|online/i.test(v.name)) || vs.find(v => /br/i.test(v.lang)) || vs[0];
};
function speak(t) {
  speechSynthesis.cancel();
  if (!voiceOn) return;
  t = t.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/\s+/g, ' ').trim(); // a voz lia o nome dos emojis
  const u = new SpeechSynthesisUtterance(t);
  u.voice = ptVoice() || null; u.lang = 'pt-BR'; u.rate = 1.05; u.pitch = 1.15;
  u.onstart = () => state.talkUntil = Infinity;
  u.onend = u.onerror = () => state.talkUntil = 0;
  speechSynthesis.speak(u);
}

// --- balão ---
const queue = [];
let current = null, choice = null, lastSay = 0, lastText = '', pumping = false; // fila de avisos, ver announce()
// No Wayland a janela fica do tamanho do boneco e cresce quando o balão abre (ver main.js): o main
// escolhe o lado (embaixo ou à direita) e a janela acompanha a altura do balão.
const compact = await bridge.invoke('win:compact');
document.body.classList.toggle('compact', compact);
let opening = null;
function open() {
  if (!compact) return bubble.classList.add('open');
  if (bubble.classList.contains('open') || opening) return;
  opening = bridge.invoke('win:open').then(({ side, maxH }) => {
    document.body.classList.toggle('right', side === 'right');
    bubble.style.setProperty('--max-h', maxH + 'px');
    bridge.send('win:fit', bubble.offsetHeight);
    bubble.classList.add('open');
  }).finally(() => { opening = null; });
}
function close() {
  bubble.classList.remove('open');
  if (compact) setTimeout(() => !bubble.classList.contains('open') && !opening && bridge.send('win:close'), 200); // depois do fade
}
if (compact) new ResizeObserver(() => bubble.classList.contains('open') && bridge.send('win:fit', bubble.offsetHeight)).observe(bubble);
// para de digitar/falar e limpa o texto
function clear() { clearInterval(typing); speechSynthesis.cancel(); settle(null); open(); text.textContent = ''; }
function think() {
  clearInterval(typing); settle(null); open();
  text.innerHTML = '<span class="dots"><span></span><span></span><span></span></span>';
}
const hidePic = () => { pic.hidden = true; pic.removeAttribute('src'); }; // sem src o stream para de baixar
const showPic = src => { open(); pic.src = src; pic.hidden = false; };
function say(t, keepPic) {
  if (!pumping) lastSay = performance.now(); // a fila espera uma conversa terminar de ser lida
  settle(null); // uma fala nova derruba a pergunta que estava com botões
  if (!keepPic) hidePic();
  t = lastText = t.replace(/[*_#`]/g, '').trim(); // Gemini às vezes manda markdown
  clearInterval(typing); open(); text.textContent = '';
  state.talkUntil = performance.now() + Math.min(6000, t.length * 40);
  let i = 0;
  typing = setInterval(() => { text.textContent = t.slice(0, ++i * 2); if (i * 2 >= t.length) clearInterval(typing); }, 20);
  speak(t);
}
bridge.on('say', t => say(t, true)); // resposta mantém a imagem que estava aberta
bridge.on('thinking', v => { state.thinking = v; if (v) think(); });

// --- soneca: o boneco dorme quando você sai da mesa (ver features/life) ---
function sleep(v) { state.sleeping = v; stage.classList.toggle('sleeping', v); }

// --- fila de avisos: lembretes, notificações, atualização... nada atropela uma conversa nem outra pergunta ---
// announce(texto, { act, hold, buttons, expire, now }) -> Promise: sem botões resolve quando o aviso sai da vez;
// com botões ("ask") resolve com o índice clicado, ou null se foi ignorada, fechada ou expirou (expire, em ms).
// now = ação sua (ex.: soltou um arquivo): passa na frente e não espera a conversa.
function settle(v) { const c = choice; choice = null; actions.replaceChildren(); c?.(v); }
function announce(t, { act, hold = 0, buttons, expire = 0, now = false } = {}) {
  return new Promise(done => {
    const it = { t, act, hold, buttons, expire, now, done };
    if (!now) queue.push(it);
    else {
      queue.unshift(it);
      if (current) { const c = current; current = null; choice ? settle(null) : c.done(); } // o que estava na vez cede
    }
    pump();
  });
}
function pump() {
  if (current || !queue.length) return;
  // espera a conversa: Gemini pensando, você digitando ou uma resposta recém-aberta
  const busy = state.thinking || (document.activeElement === q && q.value) || performance.now() - lastSay < 8000;
  if (busy && !queue[0].now) return void setTimeout(pump, 1500);
  const it = current = queue.shift();
  const end = v => { current = null; it.done(v); setTimeout(pump, 400); };
  sleep(false);
  pumping = true; say(it.t, true); pumping = false;
  react(it.act || 'jump');
  const typed = Math.ceil(it.t.length / 2) * 20 + 150;
  if (!it.buttons) return void setTimeout(() => current === it && end(), Math.max(typed + 2500, it.hold));
  setTimeout(() => {
    if (current !== it) return; // uma conversa tomou a vez
    it.buttons.forEach((b, i) => actions.append(Object.assign(document.createElement('button'),
      { type: 'button', textContent: b, className: i ? '' : 'primary', onclick: () => settle(i) })));
    choice = end;
    if (it.expire) setTimeout(() => { if (current === it && choice === end) { settle(null); close(); } }, it.expire);
  }, typed);
}
// reação rápida: abre o balão, fala e fecha sozinho se você não foi conversar
function toast(t, ms = 4500) {
  const wasOpen = bubble.classList.contains('open');
  say(t, true);
  if (wasOpen) return;
  const mine = lastText;
  setTimeout(() => { if (lastText === mine && document.activeElement !== q && !choice) close(); }, ms + t.length * 12);
}

// janela só captura o mouse quando ele está sobre o avatar/balão
document.querySelectorAll('.ui').forEach(el => {
  el.addEventListener('mouseenter', () => bridge.send('mouse', true));
  el.addEventListener('mouseleave', () => bridge.send('mouse', false));
});

// o boneco é arrastável pelo que está em volta; o tronco (#zone) não arrasta: clique abre a conversa
zone.addEventListener('click', () => {
  if (state.sleeping) { sleep(false); react('jump'); return toast('Ahn?! Eu só estava descansando os olhos! 😅'); }
  if (!bubble.classList.contains('open')) say('Oi! Em que posso ajudar?');
  q.focus();
});
stage.addEventListener('contextmenu', () => bridge.send('quit')); // confirm() bloqueava a janela
$('close').onclick = () => { settle(null); close(); hidePic(); speechSynthesis.cancel(); };

// --- features: cada features/<nome>/ui.js exporta default (ui) => {} ---
const interceptors = [];
const ui = {
  send: bridge.send, invoke: bridge.invoke, on: bridge.on, say, think, clear, open, showPic, hidePic,
  announce, toast,                           // aviso na fila e reação rápida (ver acima)
  ask: (t, buttons, opts) => announce(t, { ...opts, buttons }), // pergunta com botões -> índice | null
  react, sleep, state, zone,                 // animação do boneco, soneca, estado e a área do tronco
  intercept: fn => interceptors.push(fn),    // fn(texto) -> true se tratou a pergunta (ex.: lembretes)
  intercepted: async t => { for (const fn of interceptors) if (await fn(t)) return true; return false; },
  pic: () => pic.hidden ? '' : pic.src, // imagem aberta no balão, '' se nenhuma
  form: $('ask'), input: q,
  button(icon, title, onclick) { // botão no cabeçalho, antes do 🔊
    const b = Object.assign(document.createElement('button'), { textContent: icon, title, onclick });
    voiceBtn.before(b); return b;
  },
};
for (const f of await bridge.invoke('features')) {
  import(`../features/${f}/ui.js`).then(m => m.default(ui)).catch(e => console.error(`feature ${f}:`, e));
}

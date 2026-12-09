const { spawn } = require('child_process');
const fs = require('fs');

// Posição do mouse na tela, para os olhos do boneco seguirem o cursor no Wayland, onde o Electron
// devolve sempre 0,0 (e a janela só enxerga o mouse quando ele passa por cima dela).
//
// O compositor não diz onde o mouse está, então a posição é ESTIMADA: soma o movimento relativo que o
// kernel entrega em /dev/input e se corrige sempre que o mouse passa pela janela, onde o valor é exato
// (sync). Também aprende o fator entre o movimento bruto e o da tela (aceleração/DPI) nesses momentos.
//
// Privacidade: só abre dispositivos que reportam movimento relativo (REL_X e REL_Y: mouses) e só lê
// deslocamentos; teclados não têm esses eixos e nunca são abertos. Nada é gravado nem sai do PC.
// Precisa de leitura em /dev/input (grupo "input"); sem isso não faz nada e os olhos só seguem o mouse
// em cima da janela. FOLLOW_MOUSE=0 desliga.
const EV_REL = 2, REL_X = 0, REL_Y = 1;
const SIZE = process.arch === 'arm' || process.arch === 'ia32' ? 16 : 24; // struct input_event

// pointer({ bounds: () => { w, h } | null }) -> { get(): {x, y}, sync(x, y), onMove(fn), stop() }
module.exports = ({ bounds = () => null } = {}) => {
  let x = 0, y = 0, known = false;
  let gain = 1, rawSum = 0, screenSum = 0, lastSync = null, rawX = 0, rawY = 0; // calibração
  const listeners = new Set();
  const readers = new Map(); // /dev/input/eventN -> processo cat
  let stopped = false;

  const clamp = () => {
    const b = bounds();
    if (b) { x = Math.max(0, Math.min(b.w - 1, x)); y = Math.max(0, Math.min(b.h - 1, y)); }
  };

  const onEvents = (dx, dy) => {
    if (!known) { const b = bounds(); if (!b) return; x = b.w / 2; y = b.h / 2; known = true; }
    rawX += dx; rawY += dy;
    x += dx * gain; y += dy * gain; clamp();
    listeners.forEach(f => f(x, y));
  };

  // posição exata (o mouse está sobre a janela): corrige e aprende o fator
  const sync = (sx, sy) => {
    // compara o deslocamento bruto com o da tela desde o último ponto de referência
    // (só deslocamentos grandes: os pequenos são ruído e arredondamento)
    const raw = Math.hypot(rawX, rawY);
    if (!lastSync) { lastSync = { x: sx, y: sy }; rawX = rawY = 0; }
    else if (raw >= 40) {
      const screen = Math.hypot(sx - lastSync.x, sy - lastSync.y);
      if (screen >= 40) { rawSum += raw; screenSum += screen; }
      lastSync = { x: sx, y: sy }; rawX = rawY = 0;
      if (rawSum > 1500) { gain = Math.max(0.3, Math.min(4, 0.7 * gain + 0.3 * (screenSum / rawSum))); rawSum = screenSum = 0; }
    }
    x = sx; y = sy; known = true;
  };

  // só mouses: dispositivos com REL_X e REL_Y
  const mice = () => {
    let txt = '';
    try { txt = fs.readFileSync('/proc/bus/input/devices', 'utf8'); } catch { return []; }
    return txt.split(/\n\s*\n/).map(b => {
      const ev = /Handlers=.*\b(event\d+)/.exec(b)?.[1];
      const rel = /^B: REL=(.+)$/m.exec(b)?.[1].trim().split(/\s+/).pop();
      return ev && rel && (parseInt(rel, 16) & 0b11) === 0b11 ? `/dev/input/${ev}` : null;
    }).filter(Boolean);
  };

  const open = dev => {
    const p = spawn('cat', [dev], { stdio: ['ignore', 'pipe', 'ignore'] });
    readers.set(dev, p);
    let buf = Buffer.alloc(0), dx = 0, dy = 0;
    p.stdout.on('data', d => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      let n = 0;
      for (; n + SIZE <= buf.length; n += SIZE) {
        const type = buf.readUInt16LE(n + SIZE - 8), code = buf.readUInt16LE(n + SIZE - 6), value = buf.readInt32LE(n + SIZE - 4);
        if (type !== EV_REL) continue;
        if (code === REL_X) dx += value; else if (code === REL_Y) dy += value;
      }
      buf = buf.subarray(n);
      if (dx || dy) { onEvents(dx, dy); dx = dy = 0; }
    });
    p.on('close', () => readers.delete(dev)); // some do sistema (mouse desligado): a varredura reabre se voltar
  };

  const scan = () => { if (!stopped) for (const dev of mice()) if (!readers.has(dev)) open(dev); };
  const timer = setInterval(scan, 30000); timer.unref();
  scan();

  return {
    get: () => ({ x, y, known }),
    sync, onMove: f => listeners.add(f),
    stop() { stopped = true; clearInterval(timer); readers.forEach(p => p.kill()); },
    active: () => readers.size > 0,
  };
};

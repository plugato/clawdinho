const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const conf = require('./core/config');
const { gemini, image, auth } = require('./core/gemini');
const cosmic = require('./core/cosmic');
const pointer = require('./core/pointer');

if (process.platform === 'linux') {
  // A área de trabalho do VNC também roda o ~/.config/autostart. Se o Clawdinho abrisse lá,
  // pegaria a trava de instância única e a cópia da sua tela de verdade fecharia na hora.
  // (VNCDESKTOP vaza para as outras sessões, então só vale quando o DISPLAY é o do próprio VNC.)
  const { VNCDESKTOP = '', DISPLAY = '', WAYLAND_DISPLAY } = process.env;
  const inVnc = !WAYLAND_DISPLAY && /:\d+/.exec(VNCDESKTOP)?.[0] === DISPLAY.replace(/\.\d+$/, '');
  if (inVnc && process.argv.includes('--autostart')) process.exit(0);
  // Renderiza pela placa de vídeo. SOFTWARE_GL=1 no .env força a CPU (SwiftShader), para máquinas sem GPU.
  if (process.env.SOFTWARE_GL === '1' || inVnc) {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'swiftshader');
    app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  }
  app.commandLine.appendSwitch('disable-features', 'Vulkan');
}

const W = 340, H = 460;
let win;

// No Wayland o COSMIC desenha uma moldura em volta da janela inteira. Para ela ficar justa, a janela
// fica do tamanho do boneco e só cresce quando o balão abre. O app não consegue mudar a própria
// posição no Wayland e o COSMIC mantém o canto de cima à esquerda: por isso o balão abre embaixo do
// boneco, ou à direita quando não cabe embaixo, e o boneco não sai do lugar.
const compact = process.platform === 'linux' && !!process.env.WAYLAND_DISPLAY;
const AVATAR = 200, GAP = 8, BUBBLE_W = 300, BOTTOM_PANEL = 60;
let wm = { sticky: Promise.resolve(false), where: () => null };
let side = null; // null = fechado; 'below' | 'right' = balão aberto
const setSize = (w, h) => {
  if (win.isDestroyed()) return;
  w = Math.round(w); h = Math.round(h);
  win.setMinimumSize(w, h); win.setMaximumSize(w, h); win.setSize(w, h);
};
// escolhe o lado do balão pelo espaço livre em volta do boneco
ipcMain.handle('win:open', () => {
  const g = wm.where();
  const below = g ? g.outH - BOTTOM_PANEL - (g.y + AVATAR + GAP) : Infinity;
  const right = g ? g.outW - (g.x + AVATAR + GAP) : 0;
  side = below >= 200 || right < BUBBLE_W && below >= right ? 'below' : 'right';
  const maxH = side === 'below' ? below : (g ? g.outH - BOTTOM_PANEL - g.y : AVATAR);
  return { side, maxH: Math.max(120, Math.min(320, maxH)) };
});
// o balão avisa o próprio tamanho; a janela acompanha
ipcMain.on('win:fit', (_, bubbleH) => {
  if (side === 'below') setSize(Math.max(AVATAR, BUBBLE_W), AVATAR + GAP + bubbleH);
  else if (side === 'right') setSize(AVATAR + GAP + BUBBLE_W, Math.max(AVATAR, bubbleH));
});
ipcMain.on('win:close', () => { side = null; setSize(AVATAR, AVATAR); });
ipcMain.handle('win:compact', () => compact);

// clica "através" da janela fora do avatar/balão
const setClickThrough = ignore => {
  // no Linux o { forward: true } não existe: a janela pararia de receber o mouse e ficaria inclicável
  if (process.platform === 'linux') return;
  win.setIgnoreMouseEvents(ignore, { forward: true });
};

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const [w, h] = compact ? [AVATAR, AVATAR] : [W, H];
  win = new BrowserWindow({
    width: w, height: h,
    x: workArea.x + workArea.width - w - 10,
    y: workArea.y + workArea.height - h - 10,
    transparent: true, frame: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile('index.html').then(() => {
    if (win.isDestroyed()) return;
    win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true);
    setClickThrough(true);
    // no COSMIC (Wayland) o alwaysOnTop não vale; quem fixa a janela na frente é o compositor
    wm = cosmic(app.getName());
    wm.sticky.then(ok => ok && console.log('COSMIC: janela fixada na frente'));
  }).catch(error => console.error('Falha ao abrir a interface:', error));

  if (!(process.platform === 'linux' && process.env.WAYLAND_DISPLAY)) {
    setInterval(() => {
      if (win.isDestroyed()) return;
      const p = screen.getCursorScreenPoint();
      const b = win.getBounds();
      win.webContents.send('cursor', { x: p.x - b.x, y: p.y - b.y });
    }, 33);
  } else if (conf('FOLLOW_MOUSE') !== '0') followMouse();
}

// Wayland não diz onde o mouse está (getCursorScreenPoint devolve 0,0): estima pelo movimento dos mouses
// (core/pointer.js) e manda para os olhos em coordenadas da janela. Sobre a janela vale o valor exato.
let ptr = null;
function followMouse() {
  const out = () => { const g = wm.where(); return g && { w: g.outW, h: g.outH }; };
  ptr = pointer({ bounds: out });
  let queued = false;
  ptr.onMove(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { // no máximo ~30 por segundo
      queued = false;
      const g = wm.where(), p = ptr.get();
      if (g && p.known && win && !win.isDestroyed()) win.webContents.send('cursor', { x: p.x - g.x, y: p.y - g.y });
    }, 33);
  });
  app.on('before-quit', () => ptr.stop());
}
ipcMain.on('cursor:sync', (_, x, y) => { // o mouse está sobre a janela: posição exata
  const g = wm.where();
  if (ptr && g) ptr.sync(g.x + x, g.y + y);
});

ipcMain.on('mouse', (_, overUi) => setClickThrough(!overUi));
ipcMain.on('quit', () => app.quit());

// features/<nome>/main.js recebe o ctx; features/<nome>/ui.js é carregado no balão (ver README)
const dir = path.join(__dirname, 'features');
const features = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isDirectory());
const ctx = {
  app, ipc: ipcMain, conf, gemini, image, auth,
  send: (ch, ...a) => win && !win.isDestroyed() && win.webContents.send(ch, ...a),
  say: t => ctx.send('say', t),
  thinking: v => ctx.send('thinking', v),
};
for (const f of features) {
  const m = path.join(dir, f, 'main.js');
  if (fs.existsSync(m)) require(m)(ctx);
}
ipcMain.handle('features', () => features.filter(f => fs.existsSync(path.join(dir, f, 'ui.js'))));

// só um Clawdinho por vez
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(createWindow);

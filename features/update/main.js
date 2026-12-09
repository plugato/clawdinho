const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Abre junto com o login e se atualiza pelo git (o app roda de um clone do GitHub), mas conversando:
// a cada hora, se a main do GitHub andou, o Clawdinho conta o que mudou e pergunta se pode atualizar.
// Ao aceitar: fast-forward, npm install quando as dependências mudaram e reinicia; na volta ele diz o que
// há de novo. Alterações locais em arquivos versionados, ou commits ainda não publicados = não oferece.
const ROOT = path.join(__dirname, '..', '..');
const HOUR = 60 * 60 * 1000;

const run = (cmd, ...args) => new Promise((ok, fail) => execFile(cmd, args,
  { cwd: ROOT, shell: true, windowsHide: true, timeout: 10 * 60 * 1000 },
  (e, out, err) => e ? fail(new Error(`${cmd} ${args.join(' ')}: ${err || e.message}`)) : ok(out.trim())));

// Há versão nova no GitHub? -> { sha, items: [título dos commits] } ou null
async function pending() {
  // o npm install reescreve o package-lock.json; isso não conta como alteração local
  if (await run('git', 'status', '--porcelain', '--untracked-files=no', '--', '.', '":!package-lock.json"'))
    return console.log('update: alterações locais, pulando');
  await run('git', 'fetch', '--quiet', 'origin');
  const [head, remote] = [await run('git', 'rev-parse', 'HEAD'), await run('git', 'rev-parse', '@{u}')];
  if (head === remote) return null;
  if (await run('git', 'merge-base', '--is-ancestor', 'HEAD', '@{u}').then(() => false, () => true))
    return console.log('update: há commits locais que não estão no GitHub, pulando');
  const items = (await run('git', 'log', '--no-merges', '--oneline', 'HEAD..@{u}')).split(/\r?\n/).filter(Boolean)
    .map(l => l.replace(/^\w+\s+/, '')); // só o título, sem o hash
  return { sha: remote.slice(0, 7), items };
}

module.exports = ctx => {
  const { app, ipc, send, gemini } = ctx;
  const mark = () => path.join(app.getPath('userData'), 'just-updated.json');
  let offer = null;      // { sha, items, summary } da versão que está esperando resposta
  let asking = false, askedAt = 0; // já há uma pergunta aberta
  let declined = { sha: '', at: 0 };
  let applying = false;

  // o que mudou, em duas frases e na primeira pessoa; sem o Gemini, os títulos dos commits
  async function summarize(items) {
    const list = items.slice(0, 12).map(i => `- ${i}`).join('\n');
    try {
      const t = await Promise.race([
        gemini([{ role: 'user', parts: [{ text: `Estes são os títulos dos commits de uma nova versão do Clawdinho (você mesmo, o assistente de mesa):\n${list}\nResuma em até 2 frases curtas, em português, na primeira pessoa ("Agora eu consigo..."), o que muda para o usuário. Sem listas, sem markdown e sem termos técnicos.` }] }]),
        new Promise((_, no) => setTimeout(() => no(new Error('demorou')), 15000)),
      ]);
      if (t) return t.trim();
    } catch {}
    return items.slice(0, 4).map(i => `• ${i.length > 90 ? i.slice(0, 89) + '…' : i}`).join('\n');
  }

  async function check() {
    if (applying || (asking && Date.now() - askedAt < 15 * 60 * 1000)) return; // 15 min: se a janela sumiu, não trava
    const p = await pending();
    if (!p) return;
    if (p.sha === declined.sha && Date.now() - declined.at < 3 * HOUR) return; // disse "depois": não insiste toda hora
    asking = true; askedAt = Date.now();
    offer = { ...p, summary: await summarize(p.items) };
    send('update:available', { sha: offer.sha, count: offer.items.length, summary: offer.summary });
  }

  ipc.on('update:later', () => { asking = false; if (offer) declined = { sha: offer.sha, at: Date.now() }; });

  ipc.handle('update:apply', async () => {
    if (applying || !offer) return { ok: false, error: 'nada para atualizar' };
    applying = true;
    try {
      const changed = (await run('git', 'diff', '--name-only', 'HEAD', '@{u}')).split(/\r?\n/);
      await run('git', 'checkout', '--', 'package-lock.json').catch(() => {}); // se não houver, tudo bem
      await run('git', 'merge', '--ff-only', '--quiet', '@{u}');
      if (changed.some(f => /^package(-lock)?\.json$/.test(f))) await run('npm', 'install', '--no-audit', '--no-fund');
      fs.writeFileSync(mark(), JSON.stringify({ summary: offer.summary, sha: offer.sha }));
      setTimeout(() => { app.relaunch(); app.exit(0); }, 3000);
      return { ok: true };
    } catch (e) {
      applying = false; asking = false;
      return { ok: false, error: e.message.split('\n')[0] };
    }
  });

  autostart(app);
  app.whenReady().then(() => {
    // acabou de atualizar: depois que a interface subir, conta a novidade
    try {
      const done = JSON.parse(fs.readFileSync(mark(), 'utf8'));
      fs.unlinkSync(mark());
      setTimeout(() => send('update:done', done), 6000);
    } catch {}
    const tick = () => check().catch(e => console.error('update:', e.message));
    setTimeout(tick, 30 * 1000); setInterval(tick, HOUR);
  });
};

// electron <pasta do projeto>, igual ao start.bat / npm start
function autostart(app) {
  if (process.platform !== 'linux')
    return app.setLoginItemSettings({ openAtLogin: true, name: 'Clawdinho', path: process.execPath, args: [ROOT] });
  // Linux: entrada XDG em ~/.config/autostart (GNOME, KDE, COSMIC…)
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
  const file = path.join(dir, 'clawdinho.desktop');
  const entry = `[Desktop Entry]
Type=Application
Name=Clawdinho
Comment=Assistente de mesa
Exec="${process.execPath}" "${ROOT}" --autostart
Path=${ROOT}
Terminal=false
X-GNOME-Autostart-enabled=true
`;
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === entry) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, entry);
  } catch (e) { console.error('autostart:', e.message); }
}

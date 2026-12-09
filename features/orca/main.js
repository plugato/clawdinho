const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// Notificações do Orca no balão. O Orca (como todo app) manda as notificações pelo D-Bus
// (org.freedesktop.Notifications.Notify). O Clawdinho não vira servidor de notificações: só escuta a
// conversa (busctl monitor) e repassa as do Orca; o aviso normal do sistema continua aparecendo.
// Nada disso sai do PC: o texto vai só para o balão. Linux; NOTIFY_APPS = regex do app (padrão "orca").
module.exports = ({ conf, send }) => {
  if (process.platform !== 'linux') return;
  const match = new RegExp(conf('NOTIFY_APPS') || 'orca', 'i');

  const owners = new Map(); // conexão D-Bus (:1.123) -> nomes do processo dela (promessa)
  const ownerOf = conn => {
    if (!/^:\d+\.\d+$/.test(conn)) return Promise.resolve(''); // só nome de conexão de verdade
    if (!owners.has(conn)) owners.set(conn, new Promise(ok => execFile('busctl',
      ['--user', 'call', 'org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'GetConnectionUnixProcessID', 's', conn],
      (e, out) => {
        const pid = /\d+/.exec(out || '')?.[0];
        if (e || !pid) return ok('');
        const exe = (() => { try { return path.basename(fs.readlinkSync(`/proc/${pid}/exe`)); } catch { return ''; } })();
        const comm = (() => { try { return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim(); } catch { return ''; } })();
        ok(`${comm} ${exe}`);
      })));
    return owners.get(conn);
  };

  // o corpo pode vir com marcação (<b>, &amp;...) pela especificação
  const clean = t => String(t || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();

  const recent = new Map(); // título+corpo -> quando, para ignorar repetição imediata
  async function onNotify(msg) {
    const [app, , , title, body, , hints = {}] = msg.payload?.data || [];
    const key = `${title}\n${body}`;
    if (Date.now() - (recent.get(key) || 0) < 2000) return;
    // quem mandou? primeiro pelo que a própria notificação diz; senão pelo processo dono da conexão
    const said = `${app} ${hints['desktop-entry']?.data ?? ''}`;
    if (!match.test(said) && !match.test(await ownerOf(msg.sender))) return;
    recent.set(key, Date.now());
    send('orca:notify', { title: clean(title), body: clean(body) });
  }

  let backoff = 1000, p;
  process.on('exit', () => p?.kill());
  (function listen() {
    p = spawn('busctl', ['--user', 'monitor', '--json=short', '--match',
      "type='method_call',interface='org.freedesktop.Notifications',member='Notify'"], { stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    p.stdout.on('data', d => {
      backoff = 1000;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const m = JSON.parse(line); if (m.member === 'Notify') onNotify(m).catch(() => {}); } catch {}
      }
    });
    p.on('error', e => console.error('orca: sem busctl:', e.message)); // sem busctl a feature só não faz nada
    p.on('close', () => setTimeout(listen, backoff = Math.min(backoff * 2, 60000)));
  })();
};

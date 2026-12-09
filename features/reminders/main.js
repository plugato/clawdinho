const fs = require('fs');
const path = require('path');

// Lembretes e pomodoro. Ficam em ~/.config/clawdinho/reminders.json e sobrevivem a reinício;
// os que venceram com o app fechado avisam assim que ele volta. O texto é entendido em ui.js.
const MAX = 7 * 24 * 3600 * 1000; // até 7 dias (o setTimeout do Node tem teto de ~24 dias)

module.exports = ({ app, ipc, send }) => {
  const file = () => path.join(app.getPath('userData'), 'reminders.json');
  let items = []; // { id, at, text, kind: 'reminder' | 'focus' | 'break' }
  try { items = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {}
  const save = () => { try { fs.writeFileSync(file(), JSON.stringify(items)); } catch (e) { console.error('reminders:', e.message); } };
  const timers = new Map();

  const fire = r => {
    timers.delete(r.id);
    items = items.filter(x => x.id !== r.id); save();
    send('reminders:fire', { ...r, late: Date.now() - r.at > 60000 });
  };
  const arm = r => { clearTimeout(timers.get(r.id)); timers.set(r.id, setTimeout(() => fire(r), Math.max(0, r.at - Date.now()))); };
  const sorted = () => [...items].sort((a, b) => a.at - b.at);

  // espera a interface subir para os vencidos não se perderem
  app.whenReady().then(() => setTimeout(() => items.forEach(arm), 8000));

  ipc.handle('reminders:add', (_, { text, at, kind = 'reminder' }) => {
    at = Math.min(at, Date.now() + MAX);
    const r = { id: Date.now() + Math.random(), at, text, kind };
    items.push(r); save(); arm(r);
    return r;
  });
  ipc.handle('reminders:list', () => sorted());
  // { all } | { index } (posição na lista) | { kind }
  ipc.handle('reminders:cancel', (_, { all, index, kind }) => {
    const gone = all ? items : kind ? items.filter(r => r.kind === kind) : [sorted()[index - 1]].filter(Boolean);
    gone.forEach(r => clearTimeout(timers.get(r.id)));
    items = items.filter(r => !gone.includes(r)); save();
    return gone.length;
  });
};

// lembretes e pomodoro pelo chat: "me lembra de beber água em 30 min", "timer de 10 minutos",
// "me lembra de ligar para o João às 18:30", "pomodoro", "meus lembretes", "cancela lembrete 2"
const NUM = { meia: 0.5, um: 1, uma: 1, dois: 2, duas: 2 };
const UNIT = '(segundos?|segs?|s|minutos?|mins?|m|horas?|hrs?|h)';
const AMOUNT = '(\\d+(?:[.,]\\d+)?|meia|uma?|dois|duas)';
const WHEN = `(?:em|daqui\\s+a|daqui|dentro\\s+de)\\s+${AMOUNT}\\s*${UNIT}(?![a-zà-ú])`;
const REM = '(?:me\\s+)?(?:lembr\\w+|avis\\w+)(?:\\s+(?:de|que|para|pra))?';

const ms = (n, u) => {
  const v = NUM[n] ?? parseFloat(String(n).replace(',', '.'));
  return v * (/^h/i.test(u) ? 3600000 : /^m/i.test(u) ? 60000 : 1000);
};
const fmt = d => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const cap = t => t.replace(/[\s,.;:!?]+$/, '').replace(/^./, c => c.toUpperCase());
const left = at => { const m = Math.round((at - Date.now()) / 60000); return m < 1 ? 'menos de 1 min' : m < 90 ? `${m} min` : `${Math.round(m / 60)} h`; };

// texto -> { act: 'add', text, at } | { act: 'list' } | { act: 'cancel', ... } | { act: 'pomodoro', min } | { act: 'ask' } | null
export function parse(q) {
  let m;
  if (/pomodoro/i.test(q)) {
    if (/cancel|par[ae]r?\b|chega|desist/i.test(q)) return { act: 'cancel', kind: 'pomodoro' };
    return { act: 'pomodoro', min: +/(\d+)/.exec(q)?.[1] || 25 };
  }
  if (m = new RegExp(`^\\s*(?:cancel\\w*|apag\\w*|limp\\w*|remov\\w*|esquec\\w*)\\s+(?:(?:todos?\\s+)?(?:os\\s+|meus\\s+)?lembretes?(?!\\s*\\d)|(?:o\\s+)?lembrete\\s+(?:n[º°o]?\\s*)?(\\d+))`, 'i').exec(q))
    return m[1] ? { act: 'cancel', index: +m[1] } : { act: 'cancel', all: true };
  if (/^\s*(?:meus\s+)?lembretes\s*\??\s*$/i.test(q) || /(?:quais(?:\s+s[aã]o)?|lista\w*|ver|mostr\w+)\s+(?:os\s+|meus\s+|de\s+)*lembretes/i.test(q)) return { act: 'list' };

  const at = n => Date.now() + n;
  if (m = new RegExp(`^\\s*(?:timer|cron[oô]metro|temporizador)\\s+(?:de\\s+|para\\s+)?${AMOUNT}\\s*${UNIT}`, 'i').exec(q))
    return { act: 'add', text: 'O tempo acabou!', at: at(ms(m[1], m[2])) };
  if (m = new RegExp(`${REM}\\s+(.+?)\\s+${WHEN}`, 'i').exec(q)) return { act: 'add', text: cap(m[1]), at: at(ms(m[2], m[3])) };
  if (m = new RegExp(`${WHEN}\\s*,?\\s*${REM}\\s+(.+)`, 'i').exec(q)) return { act: 'add', text: cap(m[3]), at: at(ms(m[1], m[2])) };
  if (m = new RegExp(`${REM}\\s+(.+?)\\s+(?:[àa]s|as)\\s+(\\d{1,2})(?:\\s*(?::|h)\\s*(\\d{2})?)?\\s*(?:h|horas?)?\\s*$`, 'i').exec(q)) {
    const d = new Date(); d.setHours(+m[2], +(m[3] || 0), 0, 0);
    if (d <= Date.now()) d.setDate(d.getDate() + 1); // já passou hoje: amanhã
    if (+m[2] < 24) return { act: 'add', text: cap(m[1]), at: +d };
  }
  if (new RegExp(`^\\s*${REM}\\s+.{3,}`, 'i').test(q)) return { act: 'ask' }; // pediu lembrete sem dizer quando
  return null;
}

export default ui => {
  let streak = 0; // pomodoros seguidos: a cada 4 a pausa é longa

  ui.intercept(async q => {
    const c = parse(q);
    if (!c) return false;
    if (c.act === 'ask') { ui.say('Quando você quer que eu avise? Diga, por exemplo: "em 20 minutos" ou "às 18:30". ⏰'); return true; }

    if (c.act === 'add') {
      if (!(c.at > Date.now())) { ui.say('Hmm, esse horário já passou. Pode repetir?'); return true; }
      if (c.at - Date.now() > 7 * 24 * 3600000) { ui.say('Só consigo lembrar de coisas dentro de 7 dias. 😅'); return true; }
      await ui.invoke('reminders:add', { text: c.text, at: c.at });
      ui.say(`Combinado! Te aviso às ${fmt(new Date(c.at))} (em ${left(c.at)}): ${c.text}. ⏰`); ui.react('happy');
    } else if (c.act === 'pomodoro') {
      await ui.invoke('reminders:add', { text: 'foco', kind: 'focus', at: Date.now() + c.min * 60000 });
      ui.say(`Pomodoro de ${c.min} min começando! Foco total, eu aviso quando acabar. 🍅`); ui.react('jump');
    } else if (c.act === 'list') {
      const l = await ui.invoke('reminders:list');
      ui.say(l.length ? 'Seus lembretes:\n' + l.map((r, i) => `${i + 1}. ${fmt(new Date(r.at))} (em ${left(r.at)}) — ${r.kind === 'reminder' ? r.text : r.kind === 'focus' ? 'fim do foco 🍅' : 'fim da pausa ☕'}`).join('\n') : 'Você não tem lembretes. 🙂');
    } else {
      const n = await ui.invoke('reminders:cancel', c.kind === 'pomodoro' ? { kind: 'focus' } : c);
      const b = c.kind === 'pomodoro' ? await ui.invoke('reminders:cancel', { kind: 'break' }) : 0;
      if (c.kind === 'pomodoro') streak = 0;
      ui.say(n + b ? `Cancelei ${n + b === 1 ? 'o lembrete' : `${n + b} lembretes`}. 👍` : 'Não achei nada para cancelar.');
    }
    return true;
  });

  ui.on('reminders:fire', async r => {
    const hora = fmt(new Date(r.at)), late = r.late ? ` (era para ${hora})` : '';
    if (r.kind === 'focus') {
      streak++;
      const long = streak % 4 === 0, min = long ? 15 : 5;
      const a = await ui.ask(`🍅 Pomodoro concluído! Que tal uma pausa de ${min} min?`, ['Começar pausa', 'Pular'], { act: 'happy', expire: 10 * 60000 });
      if (a === 0) { await ui.invoke('reminders:add', { text: 'pausa', kind: 'break', at: Date.now() + min * 60000 }); ui.toast(`Pausa de ${min} min! Estica as pernas. ☕`); }
    } else if (r.kind === 'break') {
      const a = await ui.ask('☕ A pausa acabou. Vamos de outro pomodoro?', ['Bora!', 'Chega por hoje'], { act: 'jump', expire: 10 * 60000 });
      if (a === 0) { await ui.invoke('reminders:add', { text: 'foco', kind: 'focus', at: Date.now() + 25 * 60000 }); ui.toast('Pomodoro de 25 min! Foco! 🍅'); }
      else streak = 0;
    } else ui.announce(`⏰ Lembrete: ${r.text}${late}`, { act: 'alert', hold: 6000 });
  });
};

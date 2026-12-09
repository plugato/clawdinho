// atualização conversada: conta o que mudou, pergunta com botões, avisa que vai reiniciar e comenta a novidade na volta
export default ui => {
  ui.on('update:available', async ({ count, summary }) => {
    const a = await ui.ask(
      `Chegou versão nova de mim${count > 1 ? ` (${count} mudanças)` : ''}! 🎁\n${summary}\n\nAtualizo agora? Eu reinicio rapidinho.`,
      ['Atualizar agora', 'Depois'], { act: 'happy', expire: 10 * 60000 });
    if (a !== 0) return void ui.send('update:later'); // "depois", fechou ou ignorou: pergunta de novo mais tarde
    ui.think();
    const r = await ui.invoke('update:apply');
    if (!r.ok) { ui.send('update:later'); return ui.say(`Ih, não consegui me atualizar: ${r.error} 😕`); }
    ui.say('Pronto, já baixei tudo! Já volto! 👋'); ui.react('wave');
  });

  ui.on('update:done', ({ summary }) => ui.announce(`Voltei, já atualizado! ✨\n${summary}`, { act: 'happy', hold: 7000 }));
};

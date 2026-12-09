// notificações do Orca viram aviso do boneco: balão, reação e voz
export default ui => {
  let waiting = 0, skipped = 0;
  ui.on('orca:notify', ({ title, body }) => {
    if (waiting >= 4) return void skipped++; // rajada: não enche a fila, só conta
    const text = [title, body].filter(Boolean).join(': ').slice(0, 240) || 'notificação';
    const more = skipped ? ` (+${skipped} sem mostrar)` : '';
    skipped = 0; waiting++;
    const good = /conclu|termin|finaliz|pront|sucesso|done|finish|complete|success|passed/i.test(text);
    ui.announce(`🔔 Orca: ${text}${more}`, { act: good ? 'happy' : 'alert' }).then(() => waiting--);
  });
};

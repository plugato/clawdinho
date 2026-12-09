// solte um arquivo, print ou texto no boneco: ele pergunta o que fazer e manda para o Gemini
export default ui => {
  const hasStuff = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/plain');
  // sem isso o Electron abre o arquivo solto dentro da própria janela
  document.addEventListener('dragover', e => { e.preventDefault(); if (hasStuff(e)) ui.zone.classList.add('drop'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) ui.zone.classList.remove('drop'); });
  document.addEventListener('drop', async e => {
    e.preventDefault(); ui.zone.classList.remove('drop');
    if (!hasStuff(e)) return;
    const file = e.dataTransfer.files[0];
    const item = file ? { name: file.name, mime: file.type, data: await file.arrayBuffer() } : { text: e.dataTransfer.getData('text/plain') };
    if (item.text != null && !item.text.trim()) return;
    ui.react('jump');
    const what = file ? `"${file.name}"` : 'esse texto';
    const a = await ui.ask(`Recebi ${what}! O que eu faço com isso?`, ['Explicar', 'Resumir', 'Traduzir', 'Comentar'], { now: true, expire: 5 * 60000 });
    if (a == null) return;
    ui.think();
    ui.say(await ui.invoke('drop:ask', item, a));
  });
};

export default ui => {
  ui.form.onsubmit = async e => {
    e.preventDefault();
    const q = ui.input.value.trim();
    if (!q) return;
    ui.input.value = '';
    if (await ui.intercepted(q)) return; // comandos locais (ex.: lembretes) não vão para o Gemini
    ui.think(); ui.send('chat:ask', q, ui.pic());
  };
};

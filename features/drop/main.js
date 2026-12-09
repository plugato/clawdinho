// Solte um arquivo, print ou texto no boneco e ele manda para o Gemini explicar, resumir, traduzir ou comentar.
// Só vai para o Google o que você solta, e só depois de você escolher o que fazer.
const MAX = 10 * 1024 * 1024; // o Gemini aceita até ~20 MB por pedido, em base64 isso estoura antes
const TEXT = /\.(txt|md|markdown|json|ya?ml|toml|ini|csv|tsv|log|xml|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|c|h|cc|cpp|hpp|cs|php|sh|bash|zsh|sql|lua|swift|dart|vue|svelte|diff|patch|conf|cfg|properties|gradle)$/i;
const SECRET = /(^|[\\/])(\.env.*|id_(rsa|dsa|ecdsa|ed25519).*|.*\.(pem|key|p12|pfx|keystore|jks|kdbx))$/i; // parece segredo: não manda
const ACTIONS = [
  'Explique o que é isso, de forma simples.',
  'Resuma o conteúdo.',
  'Traduza para português do Brasil (se já estiver em português, traduza para inglês).',
  'Comente o que achou: pontos bons, problemas e sugestões.',
];

module.exports = ({ ipc, gemini }) => {
  // f: { name, mime, data: ArrayBuffer } ou { name, text }; action: índice de ACTIONS
  ipc.handle('drop:ask', async (_, f, action) => {
    try {
      if (SECRET.test(f.name || '')) return 'Esse arquivo parece guardar segredo (chave ou senha), então prefiro não mandar para o Gemini. 🔒';
      const buf = f.data && Buffer.from(f.data);
      if (buf && buf.length > MAX) return 'Esse arquivo é grande demais para mim (limite de 10 MB). 😅';
      const parts = [];
      if (f.text != null || (buf && (/^text\//.test(f.mime) || TEXT.test(f.name || '') || /json|xml|javascript/.test(f.mime)))) {
        const text = (f.text ?? buf.toString('utf8')).slice(0, 40000);
        if (!text.trim()) return 'Esse arquivo está vazio. 🤷';
        parts.push({ text: `${f.name ? `Arquivo "${f.name}"` : 'Texto'}:\n\`\`\`\n${text}\n\`\`\`` });
      } else if (buf && (/^image\//.test(f.mime) || f.mime === 'application/pdf')) {
        parts.push({ inline_data: { mime_type: f.mime, data: buf.toString('base64') } });
      } else return `Ainda não sei ler esse tipo de arquivo${f.mime ? ` (${f.mime})` : ''}. Aceito imagens, PDF, texto e código.`;
      parts.push({ text: `${ACTIONS[action] ?? ACTIONS[0]} Responda em até 4 frases curtas.` });
      return await gemini([{ role: 'user', parts }]) || 'Hmm, fiquei sem palavras.';
    } catch (e) { return `Ops, deu erro: ${e.message}`; }
  });
};

# Clawdinho

Assistente de mesa (Electron) que vive no canto da tela: conversa pelo Gemini, mostra a câmera do
[camera-monitor](https://github.com/plugato/camera-monitor) e fala os alertas dela.

```
start.bat            abre o app à mão no Windows
main.js              janela, mouse, carregador de features
preload.js           ponte genérica send/invoke/on entre balão e main
index.html           markup e CSS do balão
core/config.js       conf(ENV, 'arquivo.txt')
core/gemini.js       gemini(contents), image(url), auth
core/cosmic.js       fala Wayland/COSMIC: janela sempre na frente, posição e ociosidade
ui/app.js            balão, voz, fila de avisos, perguntas com botões, carregador de features
ui/avatar.js         o bonequinho 3D e as reações (pular, bravo, bocejar, dormir...)
features/chat        caixa de pergunta → Gemini (com a imagem aberta, se houver)
features/camera      botão 📷: stream ao vivo no balão
features/alerts      alertas do ntfy, foto descrita pelo Gemini
features/orca        notificações do Orca no balão, com reação e voz (Linux)
features/update      abre com o login, pergunta antes de atualizar pelo git e comenta a novidade
features/life        cumprimenta, cochila quando você sai da mesa, acorda e se espreguiça
features/touch       carinho (passar o mouse) e cutucão (muitos cliques) no tronco
features/reminders   lembretes, timer e pomodoro pelo chat
features/drop        solte arquivo, imagem ou texto no boneco: explicar, resumir, traduzir, comentar
```

## Interações

- **Notificações do Orca** (Linux): o Orca manda as notificações pelo D-Bus como qualquer app; o Clawdinho
  só escuta e repete as dele no balão, com reação e voz. O aviso normal do sistema continua aparecendo e o
  texto não sai do PC. `NOTIFY_APPS` escolhe o app (regex; padrão `orca`, `.` = todos).
- **Atualização conversada**: a cada hora, se a `main` andou, ele resume o que mudou (o Gemini lê os títulos
  dos commits; sem Gemini ele mostra os próprios títulos) e pergunta *Atualizar agora* ou *Depois*. Com
  *Depois* ele só volta a perguntar daqui a 3 h. Ao voltar do reinício, conta a novidade.
- **Boneco com vida**: dorme depois de 3 min sem mexer em mouse/teclado (acorda ao voltar ou ao clicar nele),
  cumprimenta ao abrir, se espreguiça e olha em volta de vez em quando e comenta a madrugada.
- **Olhos seguem o mouse**: no Wayland o Electron não sabe onde o mouse está, então o `core/pointer.js` soma o
  movimento dos mouses em `/dev/input` (precisa do grupo `input`) e se corrige quando o mouse passa pela janela.
  Só abre dispositivos com eixos de mouse (REL_X/REL_Y), lê apenas o deslocamento (teclados nunca são abertos),
  nada é gravado nem sai do PC. É uma estimativa: se errar, passe o mouse sobre o boneco. `FOLLOW_MOUSE=0` desliga.
- **Mouse**: clicar no tronco abre a conversa e ele pula; cinco cliques seguidos o irritam; passar o mouse de
  um lado para o outro faz carinho. Para arrastar o boneco, pegue pela cabeça, pelas patinhas ou pelos lados:
  o tronco é a área de clique.
- **Lembretes** pelo chat: `me lembra de beber água em 30 min`, `me lembra de ligar para o João às 18:30`,
  `timer de 10 minutos`, `pomodoro` (ou `pomodoro de 40`), `meus lembretes`, `cancela lembrete 2`. Ficam em
  `~/.config/clawdinho/reminders.json` e avisam mesmo depois de reiniciar.
- **Soltar arquivo**: imagem, PDF, texto ou código solto no tronco; ele pergunta o que fazer e manda para o
  Gemini. Até 10 MB, e arquivos que parecem segredo (`.env`, chaves `.pem`/`.key`, `id_rsa`) nunca são enviados.


## Início automático e atualização (Windows e Linux)

Rode do clone do GitHub (`git clone` + `npm install`) e abra uma vez (`start.bat` no Windows,
`npm start` no Linux). A partir daí o app abre sozinho no login: no Windows fica em Configurações →
Apps → Inicialização; no Linux, em `~/.config/autostart/clawdinho.desktop`. A cada hora ele puxa a
`main` do GitHub: se mudou, faz fast-forward, roda `npm install` quando `package.json` mudou e
reinicia sozinho. Precisa de `git` e `npm` no PATH. Com alterações locais em arquivos versionados,
ou commits locais que ainda não estão no GitHub, ele não atualiza. Para desligar as duas coisas,
apague `features/update` e tire o Clawdinho da inicialização.

## Configuração

Variável de ambiente ou arquivo na raiz (fora do git):

As variáveis podem ser definidas no ambiente do sistema ou em `.env` na raiz. Para compatibilidade, a chave do Gemini e o stream também podem continuar em `key.txt` e `stream.txt`.

| Variável | Para quê |
| --- | --- |
| `GEMINI_API_KEY` | chave do Gemini |
| `NTFY_URL` | tópico ntfy do camera-monitor; vazio = sem alertas |
| `STREAM_URL` | stream MJPEG (padrão `https://camera.ancalagon.com.br/stream`); em casa aceita `http://usuario:senha@ip:8091/stream` |
| `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` | service token do Cloudflare Access, para ver a câmera de fora de casa |
| `GEMINI_MODEL` | modelo (padrão `gemini-3.5-flash-lite`) |
| `FOLLOW_MOUSE` | `0` desliga os olhos seguindo o mouse pela tela no Wayland (ver abaixo) |
| `NOTIFY_APPS` | regex do app cujas notificações aparecem no balão (padrão `orca`; `.` = todos) |
| `SOFTWARE_GL` | `1` = renderiza na CPU (SwiftShader) em vez da placa de vídeo, para Linux sem GPU; o VNC já usa a CPU sozinho |

## Nova feature

Crie `features/<nome>/` com um ou os dois arquivos. Ela é carregada sozinha; apagar a pasta a desliga.

`main.js` (processo principal, CommonJS):

```js
module.exports = ctx => {
  // ctx: app, ipc (ipcMain), conf, gemini, image, auth, send(canal, ...), say(texto), thinking(bool)
  // (o app inteiro: electron, ver main.js; ctx.send manda eventos para o ui.js da própria feature)
  ctx.ipc.handle('<nome>:algo', async () => ctx.gemini([{ role: 'user', parts: [{ text: 'oi' }] }]));
};
```

`ui.js` (balão, ES module):

```js
export default ui => {
  // ui: send, invoke, on, say(t, manterImagem), think(), clear(), open(),
  //     showPic(src), hidePic(), pic(), form, input, button(ícone, título, onclick)
  // avisos: announce(t, { act, hold }) entra na fila (não atropela conversa); toast(t) fala e se fecha;
  //     ask(t, ['Sim', 'Não'], { expire, now }) → índice do botão | null
  // boneco: react('jump'|'alert'|'happy'|'angry'|'yawn'|'stretch'|'wave'|'spin'|'look'), sleep(bool), state, zone
  // chat: intercept(async t => true) trata a frase antes do Gemini (ex.: lembretes)
  ui.button('⭐', 'Minha feature', async () => ui.say(await ui.invoke('<nome>:algo')));
};
```

Use `<nome>:` como prefixo dos canais IPC para não colidir com outras features.

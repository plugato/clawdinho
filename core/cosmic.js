const net = require('net');
const path = require('path');

// Conversa com o compositor pelo protocolo Wayland, direto no socket: são poucas mensagens, sem fds,
// e não precisa de nada compilado. Serve para três coisas que o Electron não faz no Wayland:
//  - "Manter a janela sempre na frente" (zcosmic set_sticky): o alwaysOnTop do Electron não tem efeito.
//  - Saber onde a janela está na tela (getBounds devolve 0,0), para o balão abrir do lado que cabe.
//  - Saber que o usuário ficou ocioso (ext_idle_notifier_v1): powerMonitor.getSystemIdleTime() dá sempre 0.
// cosmic(appId, { idleMs, onIdle }) devolve { sticky: Promise<bool>, where(), idle: Promise<bool> }:
//  where() = {x, y, w, h, outW, outH} | null; onIdle(true) ao ficar ocioso idleMs, onIdle(false) ao voltar.
// appId null = só a ociosidade. Fora do COSMIC (ou sem Wayland) as promessas resolvem false.
const STICKY = 4; // zcosmic_toplevel_handle_v1.state.sticky

module.exports = (appId, { timeout = 15000, idleMs = 0, onIdle } = {}) => {
  const geo = {};     // wl_output id -> posição/tamanho da janela nesse monitor
  const outputs = {}; // wl_output id -> { w, h, scale }
  const where = () => {
    for (const [out, g] of Object.entries(geo)) {
      const o = outputs[out];
      if (!o?.w) continue;
      const outW = Math.round(o.w / o.scale), outH = Math.round(o.h / o.scale);
      if (g.x >= 0 && g.y >= 0 && g.x < outW && g.y < outH) return { ...g, outW, outH };
    }
    return null;
  };

  const { WAYLAND_DISPLAY, XDG_RUNTIME_DIR } = process.env;
  if (process.platform !== 'linux' || !WAYLAND_DISPLAY || !XDG_RUNTIME_DIR) return { sticky: Promise.resolve(false), where, idle: Promise.resolve(false) };

  let stickyDone;
  const sticky = new Promise(r => stickyDone = r);
  let idleDone;
  const idle = new Promise(r => idleDone = r);
  const timer = setTimeout(() => stickyDone(false), timeout);
  if (!appId) stickyDone(false);
  if (!idleMs) idleDone(false);
  const sock = net.connect(path.isAbsolute(WAYLAND_DISPLAY) ? WAYLAND_DISPLAY : path.join(XDG_RUNTIME_DIR, WAYLAND_DISPLAY));
  const fail = () => { clearTimeout(timer); stickyDone(false); idleDone(false); sock.destroy(); };
  sock.on('error', fail);
  sock.unref(); // não segura o app aberto

  // --- formato do fio: [id u32][tamanho << 16 | opcode u32][args], tudo alinhado em 4 bytes ---
  let next = 2; // 1 é o wl_display
  const send = (id, op, args) => {
    const parts = args.map(a => {
      if (typeof a === 'number') { const b = Buffer.alloc(4); b.writeUInt32LE(a >>> 0); return b; }
      const s = Buffer.from(a + '\0'), b = Buffer.alloc(4 + Math.ceil(s.length / 4) * 4);
      b.writeUInt32LE(s.length); s.copy(b, 4); return b;
    });
    const head = Buffer.alloc(8), size = 8 + parts.reduce((n, p) => n + p.length, 0);
    head.writeUInt32LE(id); head.writeUInt32LE((size << 16) | op, 4);
    sock.write(Buffer.concat([head, ...parts]));
  };
  const str = (b, o) => { const n = b.readUInt32LE(o); return [n ? b.toString('utf8', o + 4, o + 3 + n) : '', o + 4 + Math.ceil(n / 4) * 4]; };

  const registry = next++, roundtrip = next++, globals = {};
  const handles = {}; // ext_foreign_toplevel_handle_v1 id -> { app_id }
  let list, info, manager, mine, idleObj;
  send(1, 1, [registry]);  // wl_display.get_registry
  send(1, 0, [roundtrip]); // wl_display.sync: o "done" chega depois de todos os globals

  const bind = (name, iface, version) => {
    const id = next++;
    send(registry, 0, [name, iface, version, id]);
    return id;
  };
  const bindGlobal = (iface, min, max) => {
    const g = globals[iface];
    return g && g.version >= min ? bind(g.name, iface, Math.min(g.version, max)) : 0;
  };

  const on = (id, op, b) => {
    if (id === 1 && op === 0) return fail(); // wl_display.error
    if (id === registry && op === 0) {
      const name = b.readUInt32LE(0), [iface, o] = str(b, 4), version = b.readUInt32LE(o);
      globals[iface] = { name, version };
      // o COSMIC só conta a posição da janela em relação a monitores que o cliente conhece
      if (iface === 'wl_output') outputs[bind(name, iface, Math.min(version, 2))] = { scale: 1 };
    } else if (id === roundtrip && op === 0) {
      if (appId) {
        list = bindGlobal('ext_foreign_toplevel_list_v1', 1, 1);
        info = bindGlobal('zcosmic_toplevel_info_v1', 2, 3);
        manager = bindGlobal('zcosmic_toplevel_manager_v1', 3, 4);
      }
      if (idleMs) {
        const seat = bindGlobal('wl_seat', 1, 1), notifier = bindGlobal('ext_idle_notifier_v1', 1, 2);
        if (seat && notifier) {
          idleObj = next++;
          // v2 tem get_input_idle_notification: conta só mouse/teclado e ignora quem inibe o descanso
          // (vídeo, Sunshine), que é o que importa para "o usuário saiu da mesa". v1 só tem o normal.
          send(notifier, globals.ext_idle_notifier_v1.version >= 2 ? 2 : 1, [idleObj, idleMs, seat]);
        }
        idleDone(!!idleObj);
      }
      const hasWindowApi = appId && list && info && manager; // senão não é o COSMIC (ou é antigo demais)
      if (appId && !hasWindowApi) stickyDone(false);
      if (!hasWindowApi && !idleObj) fail();
    } else if (outputs[id]) {
      if (op === 1 && b.readUInt32LE(0) & 1) Object.assign(outputs[id], { w: b.readInt32LE(4), h: b.readInt32LE(8) }); // mode atual
      if (op === 3) outputs[id].scale = b.readInt32LE(0) || 1;
    } else if (id === idleObj) {
      onIdle?.(op === 0); // 0 = idled, 1 = resumed
    } else if (id === list && op === 0) {
      handles[b.readUInt32LE(0)] = {};
    } else if (handles[id]) {
      if (op === 3) handles[id].app_id = str(b, 0)[0];
      if (op === 1 && !mine && handles[id].app_id === appId) {
        mine = next++;
        send(info, 1, [mine, id]); // get_cosmic_toplevel
        send(manager, 11, [mine]); // set_sticky
      }
    } else if (id === mine) {
      if (op === 9) { // geometry: posição relativa ao monitor
        const [out, x, y, w, h] = [0, 4, 8, 12, 16].map(o => b.readInt32LE(o));
        geo[out] = { x, y, w, h };
      }
      if (op === 8) { // state: confirma que ficou fixada
        const n = b.readUInt32LE(0) / 4;
        for (let i = 0; i < n; i++) if (b.readUInt32LE(4 + i * 4) === STICKY) { clearTimeout(timer); stickyDone(true); }
      }
      if (op === 5) delete geo[b.readUInt32LE(0)]; // output_leave
      if (op === 0) for (const k in geo) delete geo[k]; // closed
    }
  };

  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8) {
      const size = buf.readUInt32LE(4) >>> 16;
      if (buf.length < size) break;
      on(buf.readUInt32LE(0), buf.readUInt32LE(4) & 0xffff, buf.subarray(8, size));
      buf = buf.subarray(size);
    }
  });
  return { sticky, where, idle };
};

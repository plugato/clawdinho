const net = require('net');
const path = require('path');

// "Manter a janela sempre na frente" do COSMIC. No Wayland o app não consegue se pôr por cima das
// outras janelas sozinho (o alwaysOnTop do Electron não tem efeito), então pede ao compositor pelo
// protocolo do próprio COSMIC (zcosmic_toplevel_manager_v1.set_sticky). Fala o protocolo Wayland
// direto no socket: são poucas mensagens, sem fds, e não precisa de nada compilado.
// Resolve true quando a janela com esse app_id ficou fixada; false se não for COSMIC ou não achar.
const STICKY = 4; // zcosmic_toplevel_handle_v1.state.sticky

module.exports = (appId, timeout = 15000) => new Promise(resolve => {
  const { WAYLAND_DISPLAY, XDG_RUNTIME_DIR } = process.env;
  if (process.platform !== 'linux' || !WAYLAND_DISPLAY || !XDG_RUNTIME_DIR) return resolve(false);

  const sock = net.connect(path.isAbsolute(WAYLAND_DISPLAY) ? WAYLAND_DISPLAY : path.join(XDG_RUNTIME_DIR, WAYLAND_DISPLAY));
  const finish = ok => { clearTimeout(timer); sock.destroy(); resolve(ok); };
  const timer = setTimeout(() => finish(false), timeout);
  sock.on('error', () => finish(false));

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
  let list, info, manager, mine;
  send(1, 1, [registry]);  // wl_display.get_registry
  send(1, 0, [roundtrip]); // wl_display.sync: o "done" chega depois de todos os globals

  const bind = (iface, min, max) => {
    const g = globals[iface];
    if (!g || g.version < min) return 0;
    const id = next++;
    send(registry, 0, [g.name, iface, Math.min(g.version, max), id]);
    return id;
  };

  const on = (id, op, b) => {
    if (id === 1 && op === 0) return finish(false); // wl_display.error
    if (id === registry && op === 0) {
      const name = b.readUInt32LE(0), [iface, o] = str(b, 4);
      globals[iface] = { name, version: b.readUInt32LE(o) };
    } else if (id === roundtrip && op === 0) {
      list = bind('ext_foreign_toplevel_list_v1', 1, 1);
      info = bind('zcosmic_toplevel_info_v1', 2, 3);
      manager = bind('zcosmic_toplevel_manager_v1', 3, 4);
      if (!list || !info || !manager) finish(false); // não é o COSMIC (ou é antigo demais)
    } else if (id === list && op === 0) {
      handles[b.readUInt32LE(0)] = {};
    } else if (handles[id]) {
      if (op === 3) handles[id].app_id = str(b, 0)[0];
      if (op === 1 && !mine && handles[id].app_id === appId) {
        mine = next++;
        send(info, 1, [mine, id]); // get_cosmic_toplevel
        send(manager, 11, [mine]); // set_sticky
      }
    } else if (id === mine && op === 8) { // state: confirma que ficou fixada
      const n = b.readUInt32LE(0) / 4;
      for (let i = 0; i < n; i++) if (b.readUInt32LE(4 + i * 4) === STICKY) return finish(true);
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
});

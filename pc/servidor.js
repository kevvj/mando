// Mando (PC): tiene las consolas de Claude y las comparte entre las pestañas de este PC y el celular.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const pty = require('node-pty');
const { WebSocket, WebSocketServer } = require('ws');
const { Terminal } = require('@xterm/headless');
const { SerializeAddon } = require('@xterm/addon-serialize');
const cfg = require('./config');
const claude = require('./claude');
const { deHex, canal } = require('../comun/cifrado');

let conf = cfg.leer();
const RAIZ = fs.realpathSync.native(conf.raiz);
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sesiones = new Map();
const celulares = new Set();

const entorno = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|WT_|NoDefaultCurrent)/.test(k)) delete e[k];
  return { ...e, COLORTERM: 'truecolor', TERM_PROGRAM: 'mando' };
};

const buscarClaude = () => process.env.MANDO_CLAUDE || execFileSync('where.exe', ['claude'], { encoding: 'utf8', windowsHide: true })
  .split(/\r?\n/).find((l) => /\.exe$/i.test(l.trim()))?.trim();

// ---------- Carpetas ----------
/** El celular solo puede moverse dentro de la carpeta de proyectos. */
function rutaSegura(rel) {
  const r = fs.realpathSync.native(path.resolve(RAIZ, String(rel || '.')));
  const d = path.relative(RAIZ, r);
  if (d === '..' || d.startsWith('..' + path.sep) || path.isAbsolute(d)) throw new Error('Esa carpeta está fuera de proyectos');
  if (!fs.statSync(r).isDirectory()) throw new Error('No es una carpeta');
  return r;
}
const relativa = (r) => path.relative(RAIZ, r).replace(/\\/g, '/');
const OCULTAS = new Set(['node_modules', '.git', 'graphify-out', '__pycache__', '.expo', '.gradle']);

async function listar(rel) {
  const ruta = rutaSegura(rel);
  const [items, convs, act] = await Promise.all([fs.promises.readdir(ruta, { withFileTypes: true }), claude.conversaciones(ruta), claude.activas()]);
  const mias = new Map(resumenSesiones(act).map((s) => [s.sid, s.id]));
  const otras = new Set([...act].filter(([pid]) => ![...sesiones.values()].some((s) => s.p.pid === pid)).map(([, a]) => a.sid));
  const orden = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' });
  return {
    ruta: relativa(ruta),
    carpetas: items.filter((i) => i.isDirectory() && !OCULTAS.has(i.name)).map((i) => i.name).sort(orden),
    archivos: items.filter((i) => i.isFile()).map((i) => i.name).sort(orden).slice(0, 300),
    conversaciones: convs.map((c) => ({ ...c, abierta: mias.get(c.sid), otraConsola: otras.has(c.sid) || undefined })),
  };
}

// ---------- Sesiones ----------
function resumenSesiones(act) {
  return [...sesiones.values()].map((s) => {
    const a = act.get(s.p.pid);
    return {
      id: s.id, sid: a?.sid || s.sid, ruta: relativa(s.cwd), estado: a?.estado || 'idle',
      titulo: a?.nombre || s.titulo || 'Conversación nueva', enPc: [...s.vistas].some((v) => v.pc), creada: s.creada,
    };
  });
}

function crear({ cwd, args, titulo, sid, cols = 110, rows = 32 }) {
  const id = crypto.randomBytes(6).toString('hex');
  const p = pty.spawn(buscarClaude(), args, { name: 'xterm-256color', cols, rows, cwd, env: entorno() });
  const term = new Terminal({ cols, rows, scrollback: 3000, allowProposedApi: true });
  const ser = new SerializeAddon();
  term.loadAddon(ser);
  const s = { id, sid, cwd, titulo, p, term, ser, vistas: new Set(), cols, rows, cola: '', creada: Date.now(), ultima: Date.now() };
  // Sin pestaña en el PC nadie contesta las preguntas del programa a la consola: contesta esta.
  term.onData((d) => { if (![...s.vistas].some((v) => v.pc)) p.write(d); });
  p.onData((d) => {
    s.ultima = Date.now();
    s.cola += d.replace(/\x1b\[\?9001[hl]/g, '');
    s.reloj ??= setTimeout(() => volcar(s), 16);
  });
  p.onExit(() => {
    volcar(s);
    sesiones.delete(id);
    for (const v of s.vistas) v.enviar({ t: 'fin', id });
    term.dispose();
    avisarCambio();
    log('fin', id);
  });
  sesiones.set(id, s);
  log('abierta', id, relativa(cwd) || '(raíz)');
  avisarCambio();
  return s;
}

function volcar(s) {
  clearTimeout(s.reloj);
  s.reloj = null;
  const d = s.cola;
  s.cola = '';
  if (!d) return;
  s.term.write(d);
  for (const v of s.vistas) if (v.lista) v.enviar({ t: 'd', id: s.id, d }); else v.pend += d;
}

/** Pantalla completa, en orden con lo que sigue llegando. */
function pantalla(s, vistas) {
  volcar(s);
  const turno = {};
  for (const v of vistas) { v.lista = false; v.pend = ''; v.turno = turno; }
  s.term.write('', () => {
    if (!sesiones.has(s.id)) return;
    const data = s.ser.serialize({ scrollback: 1500 });
    for (const v of vistas) {
      if (v.turno !== turno || !s.vistas.has(v)) continue; // ya se pidió otra más nueva
      v.enviar({ t: 'pantalla', id: s.id, cols: s.cols, rows: s.rows, data: data + v.pend });
      v.lista = true;
    }
  });
}

/** La consola tiene un solo tamaño: manda el último que la usó. */
function usar(s, v) {
  if (!v?.cols) return;
  s.duena = v;
  const cols = Math.min(400, Math.max(20, v.cols | 0)), rows = Math.min(200, Math.max(8, v.rows | 0));
  if (cols === s.cols && rows === s.rows) return;
  volcar(s);
  s.cols = cols; s.rows = rows;
  s.p.resize(cols, rows);
  s.term.resize(cols, rows);
  for (const x of s.vistas) x.enviar({ t: 'tam', id: s.id, cols, rows });
  clearTimeout(s.repinta);
  s.repinta = setTimeout(() => sesiones.has(s.id) && pantalla(s, [...s.vistas]), 350);
}

function mirar(s, v) {
  s.vistas.add(v);
  usar(s, v);
  pantalla(s, [v]);
  avisarCambio();
}

function soltar(s, v) {
  if (!s.vistas.delete(v)) return;
  if (s.duena === v) { s.duena = null; const otra = [...s.vistas].at(-1); if (otra) usar(s, otra); }
  // Cerrar la pestaña del PC cierra la consola, como siempre, salvo que el celular la esté viendo.
  if (v.pc && !s.vistas.size) s.p.kill();
  avisarCambio();
}

// Consolas que quedaron sin pestaña, sin celular y sin actividad.
setInterval(() => {
  for (const s of sesiones.values()) if (!s.vistas.size && Date.now() - s.ultima > 45 * 60e3) s.p.kill();
}, 60e3);

function pestana(s) {
  const esc = (x) => x.replace(/;/g, '\\;');
  if (process.env.MANDO_SIN_WT) return;
  const h = spawn('wt.exe', ['-w', '0', 'nt', '-d', esc(s.cwd), esc(process.execPath), esc(path.join(__dirname, 'pestana.js')), 'ver', s.id], { detached: true, stdio: 'ignore', env: entorno() });
  h.on('error', (e) => log('no se pudo abrir la pestaña:', e.message));
  h.unref();
}

async function abrir(m) {
  const cwd = rutaSegura(m.ruta);
  if (m.sid) {
    if (!/^[0-9a-f-]{36}$/.test(m.sid)) throw new Error('Conversación inválida');
    const act = await claude.activas();
    const mia = resumenSesiones(act).find((s) => s.sid === m.sid);
    if (mia) return sesiones.get(mia.id);
    if ([...act.values()].some((a) => a.sid === m.sid)) throw new Error('Esta conversación está abierta en una consola normal del PC. Ciérrala allá y vuelve a tocarla.');
  }
  const sid = m.sid || crypto.randomUUID();
  const titulo = m.sid ? (await claude.conversaciones(cwd)).find((c) => c.sid === m.sid)?.titulo : undefined;
  const s = crear({ cwd, sid, titulo, args: m.sid ? ['--resume', sid] : ['--session-id', sid] });
  pestana(s);
  return s;
}

// ---------- Mensajes del celular ----------
async function atender(cel, m) {
  const s = m.id && sesiones.get(m.id);
  if (m.id && !s) return cel.enviar({ t: 'fin', id: m.id });
  switch (m.t) {
    case 'dir': return cel.enviar({ t: 'dir', ...(await listar(m.ruta)) });
    case 'sesiones': return cel.enviar({ t: 'sesiones', lista: resumenSesiones(await claude.activas()) });
    case 'abrir': return cel.enviar({ t: 'abierta', n: m.n, id: (await abrir(m)).id });
    case 'ver':
      if (cel.s && cel.s !== s) soltar(cel.s, cel);
      cel.s = s; cel.cols = m.cols; cel.rows = m.rows;
      return mirar(s, cel);
    case 'tam': cel.cols = m.cols; cel.rows = m.rows; return cel.s === s && usar(s, cel);
    case 'soltar': if (cel.s) soltar(cel.s, cel); cel.s = null; return;
    case 'in': if (typeof m.d === 'string') { if (cel.s === s) usar(s, cel); s.p.write(m.d); } return;
    case 'texto': {
      if (typeof m.s !== 'string') return;
      if (cel.s === s) usar(s, cel);
      // Pegado entre marcas, para que los saltos de línea no envíen el mensaje a medias.
      const limpio = m.s.replace(/\x1b/g, '').replace(/\r?\n/g, '\r');
      s.p.write(/[\r]/.test(limpio) || limpio.length > 200 ? `\x1b[200~${limpio}\x1b[201~` : limpio);
      setTimeout(() => sesiones.has(s.id) && s.p.write('\r'), 180);
      return;
    }
    case 'pc': return [...s.vistas].some((v) => v.pc) ? undefined : pestana(s);
    case 'cerrar': return s.p.kill();
  }
}

let cambio;
function avisarCambio() {
  cambio ??= setTimeout(async () => {
    cambio = null;
    if (!celulares.size) return;
    const lista = resumenSesiones(await claude.activas());
    const txt = JSON.stringify(lista);
    for (const c of celulares) if (c.ultimaLista !== txt) { c.ultimaLista = txt; c.enviar({ t: 'sesiones', lista }); }
  }, 250);
}
setInterval(() => celulares.size && avisarCambio(), 2500); // título y estado (trabajando / esperando)

// ---------- Relé ----------
let espera = 1000;
function conectar() {
  const ws = new WebSocket(`${conf.rele}/pc/${conf.sala}`, { handshakeTimeout: 10000, maxPayload: 8 * 1024 * 1024 });
  const cels = new Map();
  let vigia;
  const latido = () => { clearTimeout(vigia); vigia = setTimeout(() => ws.terminate(), 70000); };
  const fuera = (id) => {
    const c = cels.get(id);
    if (!c) return;
    cels.delete(id); celulares.delete(c);
    if (c.s) soltar(c.s, c);
  };
  ws.on('open', () => { espera = 1000; latido(); log('conectado al relé'); });
  ws.on('ping', latido);
  ws.on('message', (d, bin) => {
    if (!bin) { const t = String(d); if (t[0] === '-') fuera(Number(t.slice(1))); return; }
    const id = d.readUInt32BE(0), cuerpo = new Uint8Array(d.subarray(4));
    const mandar = (u8) => { const cab = Buffer.alloc(4); cab.writeUInt32BE(id); if (ws.readyState === 1) ws.send(Buffer.concat([cab, u8])); };
    let c = cels.get(id);
    if (!c) {
      if (cuerpo.length !== 16) return;
      const sal = crypto.randomBytes(16);
      const k = canal(deHex(conf.clave), cuerpo, new Uint8Array(sal), true);
      c = { k, enviar: (o) => mandar(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o))))), probado: false };
      cels.set(id, c);
      return mandar(sal);
    }
    let m;
    try { m = JSON.parse(Buffer.from(c.k.descifrar(cuerpo)).toString('utf8')); } catch {
      log('celular rechazado: clave incorrecta');
      fuera(id); cels.delete(id);
      return ws.send('-' + id);
    }
    // Solo cuenta como conectado cuando demostró tener la clave.
    if (!c.probado) { c.probado = true; celulares.add(c); c.enviar({ t: 'hola', pc: os.hostname(), raiz: path.basename(RAIZ) }); log('celular conectado'); }
    atender(c, m).catch((e) => c.enviar({ t: 'error', n: m.n, msg: e.code === 'ENOENT' ? 'Esa carpeta ya no existe' : e.message }));
  });
  ws.on('error', (e) => log('relé:', e.message));
  ws.on('close', () => {
    clearTimeout(vigia);
    for (const id of [...cels.keys()]) fuera(id);
    setTimeout(conectar, espera);
    espera = Math.min(espera * 2, 30000);
  });
  relé = ws;
}
let relé;

// ---------- Pestañas de este PC ----------
const local = new WebSocketServer({ host: '127.0.0.1', port: conf.puerto, verifyClient: ({ req }) => {
  const a = Buffer.from(String(req.headers['x-mando'] || '')), b = Buffer.from(conf.local);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
} });
local.on('error', (e) => { log(e.message); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); });
local.on('listening', () => { log('listo en', RAIZ); conectar(); });
local.on('connection', (ws) => {
  const v = { pc: true, enviar: (o) => ws.readyState === 1 && ws.send(JSON.stringify(o)) };
  let s;
  ws.on('error', () => {});
  ws.on('message', (d) => {
    try {
      const m = JSON.parse(d);
      if (m.t === 'ver' || m.t === 'nueva') {
        s = m.t === 'ver' ? sesiones.get(m.id) : crear({ cwd: m.cwd, args: m.args, cols: m.cols, rows: m.rows });
        if (!s) return v.enviar({ t: 'fin' });
        v.cols = m.cols; v.rows = m.rows;
        // Si el celular la abrió y la está usando, la pestaña no le cambia el tamaño.
        if (s.duena && !s.duena.pc) { s.vistas.add(v); pantalla(s, [v]); avisarCambio(); } else mirar(s, v);
      } else if (m.t === 'in' && s) { if (!/^(\x1b\[[IO]|\x1b\[\?[\d;]*c|\x1b\[\d+;\d+R)+$/.test(m.d)) usar(s, v); s.p.write(m.d); }
      else if (m.t === 'tam' && s) { v.cols = m.cols; v.rows = m.rows; if (!s.duena || s.duena === v) usar(s, v); }
      else if (m.t === 'recargar') {
        conf = cfg.leer();
        relé?.terminate();
        v.enviar({ t: 'ok' });
      } else if (m.t === 'estado') v.enviar({ t: 'estado', rele: relé?.readyState === 1, celulares: celulares.size, sesiones: sesiones.size });
    } catch (e) { v.enviar({ t: 'error', msg: e.message }); }
  });
  ws.on('close', () => s && soltar(s, v));
});

process.on('uncaughtException', (e) => log('error:', e.stack));
process.on('unhandledRejection', (e) => log('error:', e?.stack || e));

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
const { Historial, VIEJO, resultado } = require('./historial');
const pregunta = require('./pregunta');
const uso = require('./uso');
const version = require('./version');
const actualizar = require('./actualizar');
const admin = require('./admin');
const cred = require('./credenciales');
const enviados = require('./enviar');
const ajustes = require('./ajustes');
const inicio = require('./inicio');
const energia = require('./energia');
const suspender = require('./suspender');
const { deHex, canal } = require('../comun/cifrado');

let conf = cfg.leer();
const RAIZ = fs.realpathSync.native(conf.raiz);
const log = (...a) => console.log(new Date().toISOString(), ...a);
const sesiones = new Map();
const celulares = new Set();
const avisados = new Set(); // servicio de avisos de cada celular (solo mientras Claude trabaja)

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
  const [items, ultima] = await Promise.all([
    fs.promises.readdir(ruta, { withFileTypes: true }),
    claude.activas().then((act) => claude.ultima(ruta, new Set([...act.values()].map((a) => a.sid).concat(resumenSesiones(act).map((s) => s.sid))))).catch(() => undefined),
  ]);
  const orden = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' });
  return {
    ruta: relativa(ruta), ultima,
    carpetas: items.filter((i) => i.isDirectory() && !OCULTAS.has(i.name)).map((i) => i.name).sort(orden),
    archivos: items.filter((i) => i.isFile()).map((i) => i.name).sort(orden).slice(0, 300),
  };
}

// ---------- Archivos que manda el celular ----------
const ARCHIVOS = path.join(cfg.DIR, 'archivos');
const MAX_ARCHIVO = 50 * 1024 * 1024;
fs.mkdirSync(ARCHIVOS, { recursive: true });
// Ajustes de los chats de Mando: leer esos archivos sin pedir permiso (--add-dir pregunta si se confía en la carpeta) y anotar el uso.
const PERMISOS = path.join(cfg.DIR, 'permisos.json');
fs.writeFileSync(PERMISOS, JSON.stringify({
  disableAgentView: true, // con la caja vacía, ← pasaba el chat a la vista de agentes y lo que llegaba del celular no le entraba
  permissions: { allow: [...[ARCHIVOS, enviados.CARPETA].map((d) => `Read(//${d.replace(/^([A-Za-z]):/, (t, l) => l.toLowerCase()).replace(/\\/g, '/')}/**)`), `Bash(${enviados.ORDEN}:*)`, `Bash(${cred.ORDEN}:*)`] },
  statusLine: { type: 'command', command: `node "${path.join(__dirname, 'uso.js').replace(/\\/g, '/')}"` },
  hooks: Object.fromEntries([['PermissionRequest', 'permiso.js'], ['SessionStart', 'instrucciones.js']].map(([cuando, f]) =>
    [cuando, [{ hooks: [{ type: 'command', command: `node "${path.join(__dirname, f).replace(/\\/g, '/')}"`, timeout: 15 }] }]])),
}));
enviados.limpiar();
for (const n of fs.readdirSync(ARCHIVOS)) {
  const r = path.join(ARCHIVOS, n);
  try { if (Date.now() - fs.statSync(r).mtimeMs > 30 * 864e5) fs.unlinkSync(r); } catch {}
}

/** Llega por partes, en orden; se contesta cada una y al final va la ruta. */
async function recibir(cel, m) {
  cel.subidas ??= new Map();
  if (m.cancelar) return tirar(cel, m.n);
  let a = cel.subidas.get(m.n);
  if (!a) {
    if (m.desde !== 0 || cel.subidas.size >= 4) throw new Error('No se pudo recibir el archivo');
    // Solo el nombre, sin carpetas ni caracteres raros.
    const nombre = String(m.nombre).normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^[._]+/, '').slice(-80) || 'archivo';
    a = { ruta: path.join(ARCHIVOS, `${crypto.randomBytes(3).toString('hex')}-${nombre}`), van: 0 };
    cel.subidas.set(m.n, a);
  }
  try {
    const b = Buffer.from(String(m.b64), 'base64');
    if (m.desde !== a.van) throw new Error('El archivo llegó incompleto');
    if (a.van + b.length > MAX_ARCHIVO) throw new Error('El archivo pesa más de 50 MB');
    a.van += b.length;
    await fs.promises.appendFile(a.ruta, b);
  } catch (e) { tirar(cel, m.n); throw e; }
  if (m.fin) cel.subidas.delete(m.n);
  cel.enviar({ t: 'recibido', n: m.n, van: a.van, ruta: m.fin ? a.ruta.replace(/\\/g, '/') : undefined });
}
function tirar(cel, n) {
  const a = cel.subidas?.get(n);
  if (!a) return;
  cel.subidas.delete(n);
  fs.unlink(a.ruta, () => {});
}

// ---------- Sesiones ----------
/** Espera algo del usuario que no está en su consola: aprobar algo de administrador o poner credenciales. */
const esperaAlgo = (id) => admin.espera(id) || !!cred.pendiente(id);
function resumenSesiones(act) {
  return [...sesiones.values()].map((s) => {
    const a = act.get(s.p.pid);
    return {
      id: s.id, sid: a?.sid || s.sid, ruta: relativa(s.cwd), estado: esperaAlgo(s.id) ? 'waiting' : a?.estado || 'idle',
      titulo: s.nombre || a?.nombre || s.titulo || 'Conversación nueva', enPc: [...s.vistas].some((v) => v.pc), creada: s.creada,
    };
  });
}

function crear({ cwd, args, titulo, sid, cols = 110, rows = 32, id = crypto.randomBytes(6).toString('hex') }) {
  if ((!args.length || args[0].startsWith('-')) && !args.includes('--settings')) args = ['--settings', PERMISOS, ...args];
  const p = pty.spawn(buscarClaude(), args, { name: 'xterm-256color', cols, rows, cwd, env: { ...entorno(), MANDO_ID: id } });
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
    sesiones.delete(id); cred.olvidar(id); cred.pendiente(id)?.fin({ error: 'El chat se cerró.' });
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
  // Con nombre puesto desde el celular, la pestaña no toma el de Claude.
  const dPc = s.nombre ? d.replace(/\x1b\][012];[^\x07\x1b]*(\x07|\x1b\\)/g, '') : d;
  for (const v of s.vistas) { const x = v.pc ? dPc : d; if (v.lista) v.enviar({ t: 'd', id: s.id, d: x }); else v.pend += x; }
}

/** Pantalla completa, en orden con lo que sigue llegando. */
function pantalla(s, vistas) {
  volcar(s);
  const turno = {};
  for (const v of vistas) { v.lista = false; v.pend = ''; v.turno = turno; }
  s.term.write('', () => {
    if (!sesiones.has(s.id)) return;
    const hecho = {};
    for (const v of vistas) {
      if (v.turno !== turno || !s.vistas.has(v)) continue; // ya se pidió otra más nueva
      const atras = v.poco ? 0 : 1500; // el chat del celular solo usa lo que está a la vista
      const data = (hecho[atras] ??= s.ser.serialize({ scrollback: atras }));
      v.enviar({ t: 'pantalla', id: s.id, cols: s.cols, rows: s.rows, data: data + v.pend });
      v.lista = true;
    }
  });
}

/** Los renglones a la vista. */
function renglones(s) {
  volcar(s);
  return new Promise((listo) => s.term.write('', () => {
    const b = s.term.buffer.active, r = [];
    for (let i = Math.max(0, b.length - s.rows); i < b.length; i++) r.push(b.getLine(i)?.translateToString(true) || '');
    listo(r);
  }));
}
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lo escrito en la caja de Claude (entre sus dos rayas), o null si no se ve. */
async function caja(s) {
  const r = await renglones(s), raya = (x) => /^─{8}/.test(x || '');
  for (let i = r.length - 1; i > 0; i--) {
    if (!/^[❯>](?! \d\. )/.test(r[i]) || !raya(r[i - 1])) continue;
    const fin = r.findIndex((x, j) => j > i && raya(x));
    return fin < 0 ? null : r.slice(i, fin).join('\n').trimEnd();
  }
  return null;
}
/** ¿Hay un cuadro abierto en la pantalla (permiso o pregunta)? Ocupa el lugar de la caja: si la caja se ve, es que esas
 *  palabras son de la conversación. */
const cuadroAbierto = async (s) => /esc to cancel|❯ 1\. /i.test((await renglones(s)).join('\n')) && await caja(s) === null;
/** Espera a que se cumpla, hasta ms. Dice si se cumplió. */
async function hastaQue(f, ms) {
  for (const t = Date.now(); ;) { if (await f()) return true; if (Date.now() - t > ms) return false; await pausa(60); }
}

/** Escribe un mensaje del celular. Con «ya» (Ctrl+X Ctrl+S) nunca dentro de un cuadro de permiso o pregunta: ahí elige
 *  opciones o manda el chat a segundo plano (pasó con Claude Code 2.1.353). Espera a que el cuadro se cierre. */
async function mandarTexto(s, txt, ya) {
  const desde = Date.now(), vivo = () => sesiones.has(s.id) && Date.now() - desde < 30 * 60e3;
  while (ya && vivo() && await cuadroAbierto(s)) await pausa(700);
  if (!sesiones.has(s.id)) return;
  // Contestando un cuadro no hay caja que mirar: texto y Enter.
  const directo = !ya && await cuadroAbierto(s);
  // Recién abierto, Claude todavía no lee lo que se escribe.
  if (!directo) await hastaQue(async () => !vivo() || await caja(s) !== null, 15e3);
  if (!sesiones.has(s.id)) return;
  const antes = await caja(s);
  // Pegado entre marcas, para que los saltos de línea no envíen el mensaje a medias.
  const limpio = txt.replace(/\x1b/g, '').replace(/\r?\n/g, '\r');
  s.p.write(/[\r]/.test(limpio) || limpio.length > 200 ? `\x1b[200~${limpio}\x1b[201~` : limpio);
  await pausa(180);
  // Arrancando o con mucho trabajo tarda en aparecer, y enviado antes de tiempo se queda en la caja.
  if (!directo) await hastaQue(async () => !vivo() || await caja(s) !== antes, 5e3);
  const tecla = ya ? '\x18\x13' : '\r'; // Ctrl+X Ctrl+S: Claude lo lee enseguida
  for (let i = 0; i < 8; i++) {
    // Si el cuadro salió justo mientras se escribía, el texto quedó abajo en la caja: se envía cuando se cierre.
    while (ya && vivo() && await cuadroAbierto(s)) await pausa(700);
    if (!sesiones.has(s.id)) return;
    const puesto = await caja(s);
    s.p.write(tecla);
    // Salió si la caja cambió. Si sigue igual, Claude no hizo caso a la tecla: otra vez.
    if (directo || puesto === null || puesto === antes || await hastaQue(async () => !vivo() || await caja(s) !== puesto, 1000)) return;
    if (!ya && await cuadroAbierto(s)) return;
    log('el mensaje seguía en la caja, se envía otra vez', s.id);
  }
}

/** En orden: uno que espera a que se cierre un cuadro no lo adelanta el siguiente. */
function encolar(s, txt, ya = true) {
  s.envios = (s.envios || Promise.resolve()).then(() => mandarTexto(s, txt, ya)).catch(() => {});
}

/** La consola tiene un solo tamaño: el de la pestaña del PC. El celular solo lo pone si no hay pestaña; si la hay, reacomoda el texto él mismo. */
function usar(s, v) {
  if (!v?.cols || (!v.pc && [...s.vistas].some((x) => x.pc))) return;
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
  if (v.pc && s.nombre) v.enviar({ t: 'd', id: s.id, d: rotulo(s) });
  v.conHist = false;
  usar(s, v);
  pantalla(s, [v]);
  avisarCambio();
  contar(s).catch((e) => log('historial:', e.message));
}

const rotulo = (s) => `\x1b]0;${s.nombre}\x07`;
function nombrar(s, nombre) {
  s.nombre = String(nombre).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim().slice(0, 80);
  if (s.nombre) for (const v of s.vistas) if (v.pc) v.enviar({ t: 'd', id: s.id, d: rotulo(s) });
  avisarCambio();
}

/** La conversación (no la pantalla) para los celulares que la están viendo. */
async function contar(s) {
  if (s.contando) return;
  s.contando = true;
  try {
    const cels = [...s.vistas].filter((v) => !v.pc);
    if (!cels.length) return;
    s.hist ??= new Historial(s.cwd);
    const n = await s.hist.leer((await claude.activas()).get(s.p.pid)?.sid || s.sid);
    for (const v of cels) {
      if (!v.conHist || n?.reinicia) { v.conHist = true; v.enviar({ t: 'hist', id: s.id, reinicia: true, ...s.hist.trozo(v.pocos ? 30 : VIEJO) }); } else if (n) v.enviar({ t: 'hist', id: s.id, ...n });
    }
  } finally { s.contando = false; }
}
setInterval(() => { for (const s of sesiones.values()) contar(s).catch((e) => log('historial:', e.message)); }, 700);

function soltar(s, v) {
  if (!s.vistas.delete(v)) return;
  if (s.duena === v) { s.duena = null; const otra = [...s.vistas].findLast((x) => x.pc) || [...s.vistas].at(-1); if (otra) usar(s, otra); }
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
  log('pestaña nueva', s.id);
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

// ---------- Reinicio ----------
const REABRIR = path.join(cfg.DIR, 'reabrir.json');

/** Espera a que ningún chat esté trabajando, anota los abiertos y sale; Mando.vbs lo levanta y se reabren. */
let reiniciando = false, pedido = false, tecla = 0;
async function reiniciar(aMano) {
  pedido ||= !!aMano;
  if (reiniciando) return;
  reiniciando = true;
  log('reinicio pendiente', aMano ? '(pedido)' : '(actualización)');
  for (;;) {
    const lista = resumenSesiones(await claude.activas().catch(() => new Map()));
    // Si es por una actualización, tampoco mientras alguien está escribiendo.
    if (lista.every((s) => s.estado === 'idle') && (pedido || Date.now() - tecla > 2 * 60e3)) {
      fs.writeFileSync(REABRIR, JSON.stringify(lista.map(({ id, sid, enPc }) => ({ id, sid, pc: enPc, cwd: sesiones.get(id).cwd, nombre: sesiones.get(id).nombre }))));
      log('reinicio con', lista.length, 'chats');
      // Las pestañas se quedan esperando y vuelven a su mismo chat; si no, quedarían muertas y se abriría otra cada vez.
      for (const ws of local.clients) if (ws.readyState === 1) ws.send('{"t":"reinicio"}');
      await new Promise((r) => setTimeout(r, 300));
      for (const s of sesiones.values()) s.p.kill();
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

function reabrir() {
  let lista;
  try {
    // Si quedó de hace rato (por ejemplo, se apagó el PC), ya no aplica.
    if (Date.now() - fs.statSync(REABRIR).mtimeMs < 10 * 60e3) lista = JSON.parse(fs.readFileSync(REABRIR, 'utf8'));
    fs.unlinkSync(REABRIR);
  } catch {}
  for (const { id, sid, pc, cwd, nombre } of lista || []) {
    try {
      const usada = sid && fs.existsSync(path.join(claude.carpeta(cwd), sid + '.jsonl'));
      if (!usada && !pc) continue;
      const s = crear({ id, cwd, sid, titulo: nombre, args: usada ? ['--resume', sid] : sid ? ['--session-id', sid] : [] });
      s.nombre = nombre;
      if (!id) pestana(s); // lo anotó una versión anterior: sus pestañas no esperan
      else if (pc) setTimeout(() => { if (sesiones.has(id) && ![...s.vistas].some((v) => v.pc)) pestana(s); }, 8000);
    } catch (e) { log('no se pudo reabrir', sid, e.message); }
  }
}

// ---------- Mensajes del celular ----------
async function atender(cel, m) {
  const s = m.id && sesiones.get(m.id);
  if (m.id && !s) return cel.enviar({ t: 'fin', id: m.id });
  switch (m.t) {
    case 'archivo': return recibir(cel, m);
    case 'bajar': {
      const { datos, ...r } = await enviados.trozo(m.f, m.desde).catch((e) => ({ error: e.message }));
      if (!datos || !m.aes) return cel.enviar({ t: 'trozo', f: m.f, ...r, b64: datos?.toString('base64') });
      // Al celular le cuesta segundos descifrar esto en JavaScript: va aparte, con AES (que sí trae Android) y una clave de un solo uso.
      const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), x = crypto.createCipheriv('aes-256-gcm', k, iv);
      const cifrado = Buffer.concat([iv, x.update(datos), x.final(), x.getAuthTag()]);
      cel.enviar({ t: 'trozo', f: m.f, ...r, aes: k.toString('hex') });
      return cel.crudo(cifrado); // justo detrás del que lleva la clave
    }
    case 'dir': return cel.enviar({ t: 'dir', ...(await listar(m.ruta)) });
    case 'sesiones': return cel.enviar({ t: 'sesiones', lista: resumenSesiones(await claude.activas()) });
    case 'abrir': return cel.enviar({ t: 'abierta', n: m.n, id: (await abrir(m)).id });
    case 'ver':
      if (cel.s && cel.s !== s) soltar(cel.s, cel);
      cel.s = s; cel.cols = m.cols; cel.rows = m.rows;
      cel.pocos = !!m.pocos; cel.poco = cel.pocos && !m.completa;
      return mirar(s, cel);
    case 'tam': cel.cols = m.cols; cel.rows = m.rows; return cel.s === s && usar(s, cel);
    case 'antes':
      if (cel.s !== s || !s.hist || !Number.isInteger(m.hasta)) return;
      return cel.enviar({ t: 'hist', id: s.id, antes: true, hasta: m.hasta, ...s.hist.trozo(m.todo ? Infinity : 40, m.hasta) });
    case 'soltar': if (cel.s) soltar(cel.s, cel); cel.s = null; return;
    case 'in': if (typeof m.d === 'string') { tecla = Date.now(); if (cel.s === s) usar(s, cel); s.p.write(m.d); } return;
    case 'texto': {
      if (typeof m.s !== 'string') return;
      tecla = Date.now();
      if (cel.s === s) usar(s, cel);
      // Sin «ya» es respuesta a un cuadro: va enseguida.
      return m.ya ? encolar(s, m.s) : void mandarTexto(s, m.s, false);
    }
    case 'puedo': admin.delCelular(cel, m); if (m.cred) cred.delCelular(cel, m); return cel.enviar(ajustes.estado());
    case 'sin-permisos': ajustes.ponerSinPermisos(m.horas); log('no pedir permisos:', m.horas); return contarAjustes();
    case 'aprobado': return cel.enviar({ t: 'aprobado', lista: ajustes.aprobado() });
    case 'orden': log('orden:', m.que); await ajustes.orden(m.que, { detener, reiniciar }); return contarAjustes();
    case 'admin-si': case 'admin-no': case 'admin-alta-si': case 'admin-alta-no': return admin.delCelular(cel, m);
    case 'cred-si': case 'cred-no': return cred.delCelular(cel, m);
    case 'admin-instalar': return admin.ventana();
    case 'pc': return [...s.vistas].some((v) => v.pc) ? undefined : pestana(s);
    case 'nombre': return nombrar(s, m.s);
    case 'cerrar': return s.p.kill();
  }
}

/** Corta lo que esté haciendo cada chat, como la tecla Esc. */
async function detener() {
  for (const { id, estado } of resumenSesiones(await claude.activas())) if (['busy', 'waiting'].includes(estado)) sesiones.get(id)?.p.write('\x1b');
}
/** También avisa cuando se acaba el tiempo de «no pedir permisos». */
let ultimosAjustes;
function contarAjustes() { const a = ajustes.estado(); ultimosAjustes = JSON.stringify(a); difundir(a); }
setInterval(() => { if (JSON.stringify(ajustes.estado()) !== ultimosAjustes) contarAjustes(); }, 5000);

/** Solo a los celulares con una app que sabe de permisos de administrador. */
const difundir = (o) => { for (const c of celulares) if (c.admin) c.enviar(o); };
const difundirCred = (o) => { for (const c of celulares) if (c.cred) c.enviar(o); };

const respondidas = new Set(); // respuestas ya recibidas: si se corta la conexión, el celular las repite
/** Respuesta desde una notificación: un mensaje para el chat (s), o sí/no (v) a la pregunta p. */
async function responder(c, m) {
  if (typeof m.n !== 'string') return;
  const listo = (error) => c.enviar(JSON.stringify({ n: m.n, error }));
  if (respondidas.has(m.n)) return listo();
  const s = sesiones.get(m.id);
  if (!s) return listo('la conversación ya se cerró');
  respondidas.add(m.n);
  tecla = Date.now();
  const txt = typeof m.s === 'string' ? m.s.trim() : '';
  if (txt && !m.p) encolar(s, txt, !txt.startsWith('/'));
  else {
    // Solo si en la pantalla sigue esa misma pregunta: nunca se contesta otra.
    const q = esperaAlgo(s.id) ? null : pregunta.leer(await renglones(s));
    // Lo escrito puede ser el número o el nombre de una opción; si no, va como respuesta propia.
    const op = q && (txt ? q.opciones.find((o) => o.n === txt || o.s.toLowerCase() === txt.toLowerCase())?.n : { si: q.si, no: q.no }[m.v]);
    if (!q || q.id !== m.p || !(op || (txt && q.otra))) { respondidas.delete(m.n); return listo('esa pregunta ya no está abierta'); }
    s.p.write(op || q.otra);
    if (!op) { await pausa(300); await mandarTexto(s, txt, false); }
  }
  if (m.v !== 'no') s.mandado = Date.now();
  listo();
  avisarCambio();
}

/** Lo que recibe el servicio de avisos de cada chat; al terminar va con un resumen corto del resultado. */
async function paraAviso({ id, sid, titulo, ruta, estado }) {
  if (estado === 'shell') estado = 'busy'; // con algo en segundo plano aún no terminó
  const s = sesiones.get(id), ya = Date.now();
  if (!s) return { id, titulo, ruta, estado };
  const base = { id, titulo, ruta, responde: true };
  // Recién contestado desde la notificación, Claude tarda un momento en ponerse a trabajar.
  if (estado === 'busy') s.mandado = 0;
  else if (estado === 'idle' && ya - s.mandado < 5000) estado = 'busy';
  if (estado === 'busy') s.trabajo = ya;
  if (estado === 'waiting') {
    s.quieto = 0;
    const pone = cred.pregunta(id);
    if (pone) return { ...base, estado, pregunta: { id: '', texto: pone } }; // sin botones: al tocarla abre el diálogo
    const q = admin.espera(id) ? null : pregunta.leer(await renglones(s));
    return { ...base, estado, pregunta: q ? { id: q.id, texto: q.texto, sino: !!q.si, otra: !!q.otra, opciones: q.opciones.map((o) => o.s) } : undefined };
  }
  if (estado !== 'idle') { s.quieto = 0; return { ...base, estado }; }
  // Recién terminó: se espera un momento a que Claude Code guarde su última respuesta.
  if (!s.quieto) s.quieto = ya - s.trabajo < 5000 ? ya : 1;
  if (ya - s.quieto < 600) { setTimeout(avisarCambio, 400); return { ...base, estado: 'busy' }; }
  return { ...base, estado, resumen: '', ...(sid && await resultado(s, sid).catch(() => ({}))) };
}

let cambio;
function avisarCambio() {
  cambio ??= setTimeout(async () => {
    cambio = null;
    if (!celulares.size && !avisados.size) return;
    const lista = resumenSesiones(await claude.activas());
    const txt = JSON.stringify(lista);
    const usado = JSON.stringify({ t: 'uso', ...uso.leer(uso.ARCHIVO) });
    for (const c of celulares) if (c.ultimoUso !== usado) { c.ultimoUso = usado; c.enviar(JSON.parse(usado)); }
    for (const c of celulares) if (c.ultimaLista !== txt) { c.ultimaLista = txt; c.enviar({ t: 'sesiones', lista }); }
    if (!avisados.size) return;
    const corta = JSON.stringify(await Promise.all(lista.map(paraAviso)));
    for (const c of avisados) if (c.ultima !== corta) { c.ultima = corta; c.enviar(corta); }
  }, 250);
}
setInterval(() => (celulares.size || avisados.size) && avisarCambio(), 2500); // título y estado (trabajando / esperando)

// ---------- Relé ----------
let espera = 1000;
function conectar() {
  if (!conf.rele) return log('sin relé: falta la invitación (mando unirse <invitación>)');
  const ws = new WebSocket(`${conf.rele}/pc/${conf.sala}`, { handshakeTimeout: 10000, maxPayload: 8 * 1024 * 1024 });
  const cels = new Map();
  let vigia;
  const latido = () => { clearTimeout(vigia); vigia = setTimeout(() => ws.terminate(), 70000); };
  const fuera = (id) => {
    const c = cels.get(id);
    if (!c) return;
    cels.delete(id); celulares.delete(c); avisados.delete(c);
    if (c.s) soltar(c.s, c);
    for (const n of [...(c.subidas?.keys() || [])]) tirar(c, n);
  };
  ws.on('open', () => { espera = 1000; latido(); log('conectado al relé'); });
  ws.on('ping', latido);
  ws.on('message', (d, bin) => {
    if (!bin) { const t = String(d); if (t[0] === '-') fuera(Number(t.slice(1))); return; }
    const id = d.readUInt32BE(0), cuerpo = new Uint8Array(d.subarray(4));
    const mandar = (u8) => { const cab = Buffer.alloc(4); cab.writeUInt32BE(id); if (ws.readyState === 1) ws.send(Buffer.concat([cab, u8])); };
    let c = cels.get(id);
    if (!c) {
      // 17 bytes: el servicio de avisos, cifrado con AES-GCM; sin la clave no lee ni contesta nada.
      if (cuerpo.length === 17) {
        const sal = crypto.randomBytes(16);
        const llave = crypto.createHash('sha512').update(Buffer.concat([Buffer.from('mando-avisos\0'), Buffer.from(conf.clave, 'hex'), cuerpo, sal])).digest().subarray(0, 32);
        c = { aviso: true, enviar: (txt) => {
          const iv = crypto.randomBytes(12), x = crypto.createCipheriv('aes-256-gcm', llave, iv);
          mandar(Buffer.concat([iv, x.update(txt, 'utf8'), x.final(), x.getAuthTag()]));
        }, leer: (b) => {
          // La marca «cel» impide que el relé devuelva como respuesta algo que mandó este PC.
          const x = crypto.createDecipheriv('aes-256-gcm', llave, b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from('cel')).setAuthTag(b.subarray(-16));
          return JSON.parse(x.update(b.subarray(12, -16), undefined, 'utf8') + x.final('utf8'));
        } };
        cels.set(id, c);
        avisados.add(c);
        mandar(sal);
        return avisarCambio();
      }
      if (cuerpo.length !== 16) return;
      const sal = crypto.randomBytes(16);
      const k = canal(deHex(conf.clave), cuerpo, new Uint8Array(sal), true);
      c = { k, enviar: (o) => mandar(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o))))), crudo: mandar, probado: false };
      cels.set(id, c);
      return mandar(sal);
    }
    if (c.aviso) {
      let r;
      try { r = c.leer(cuerpo); } catch { return log('respuesta de aviso rechazada'); }
      return void responder(c, r).catch((e) => log('respuesta de aviso:', e.message));
    }
    let m;
    try { m = JSON.parse(Buffer.from(c.k.descifrar(cuerpo)).toString('utf8')); } catch {
      log('celular rechazado: clave incorrecta');
      fuera(id); cels.delete(id);
      return ws.send('-' + id);
    }
    // Solo cuenta como conectado cuando demostró tener la clave.
    if (!c.probado) { c.probado = true; celulares.add(c); c.enviar({ t: 'hola', pc: os.hostname(), raiz: path.basename(RAIZ), version: 7 }); log('celular conectado'); }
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
local.on('listening', () => { log('listo en', RAIZ); reabrir(); conectar(); setTimeout(() => { version.confirmar(); if (!process.env.MANDO_DIR) inicio.pasar(log); }, 60e3); if (conf.energia && !process.env.MANDO_DIR) energia.vigilar(claude.activas, log); if (conf.suspender > 0 && !process.env.MANDO_DIR) suspender.vigilar(claude.activas, conf.suspender, log); actualizar.vigilar(log, reiniciar); });
local.on('connection', (ws) => {
  const v = { pc: true, enviar: (o) => ws.readyState === 1 && ws.send(JSON.stringify(o)) };
  let s, cancelar;
  ws.on('error', () => {});
  ws.on('message', (d) => {
    try {
      const m = JSON.parse(d);
      if (m.t === 'ver' || m.t === 'nueva') {
        s = m.t === 'ver' ? sesiones.get(m.id) : crear({ cwd: m.cwd, args: m.args, cols: m.cols, rows: m.rows });
        if (!s) return v.enviar({ t: 'fin' });
        v.cols = m.cols; v.rows = m.rows;
        mirar(s, v);
      } else if (m.t === 'in' && s) { if (!/^(\x1b\[[IO]|\x1b\[\?[\d;]*c|\x1b\[\d+;\d+R)+$/.test(m.d)) { tecla = Date.now(); usar(s, v); } s.p.write(m.d); }
      else if (m.t === 'tam' && s) { v.cols = m.cols; v.rows = m.rows; if (!s.duena?.pc || s.duena === v) usar(s, v); }
      else if (m.t === 'admin') {
        const ses = sesiones.get(m.id);
        cancelar = admin.pedir({ cmd: m.cmd, cwd: String(m.cwd), id: ses?.id, titulo: ses?.nombre || ses?.titulo || path.basename(String(m.cwd)) }, (r) => v.enviar({ t: 'admin', ...r }), difundir, avisarCambio);
      } else if (m.t === 'admin-alta') cancelar = admin.pedirAlta((pub) => v.enviar({ t: 'admin-alta', pub }), difundir);
      else if (m.t === 'cred') {
        const ses = sesiones.get(m.id);
        if (!ses) return v.enviar({ t: 'cred', error: 'Solo sirve dentro de un chat de Mando.' });
        const listo = (r) => v.enviar({ t: 'cred', ...r });
        if (m.que === 'pedir') cancelar = cred.pedir({ id: ses.id, sitio: m.sitio, campos: m.campos, ventana: m.ventana, titulo: ses.nombre || ses.titulo || path.basename(ses.cwd) }, listo, difundirCred, avisarCambio);
        else cred.escribir({ id: ses.id, campo: m.campo, ventana: m.ventana }).then(listo);
      } else if (m.t === 'recargar') {
        conf = cfg.leer();
        relé?.terminate();
        v.enviar({ t: 'ok' });
      } else if (m.t === 'reiniciar') {
        v.enviar({ t: 'ok' });
        reiniciar(true);
      } else if (m.t === 'estado') v.enviar({ t: 'estado', rele: relé?.readyState === 1, celulares: celulares.size, sesiones: sesiones.size, version: actualizar.CORRE, pendiente: reiniciando });
    } catch (e) { v.enviar({ t: 'error', msg: e.message }); }
  });
  ws.on('close', () => { cancelar?.(); if (s) soltar(s, v); });
});

process.on('uncaughtException', (e) => log('error:', e.stack));
process.on('unhandledRejection', (e) => log('error:', e?.stack || e));

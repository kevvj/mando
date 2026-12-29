// Lo que Claude Code guarda en ~/.claude: conversaciones y sesiones abiertas.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

const CASA = path.join(os.homedir(), '.claude');
const cache = new Map(); // archivo -> { mtime, size, titulo, cwd, sola }

const textoDe = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join(' ') : '');

async function trozo(archivo, desde, largo) {
  const h = await fsp.open(archivo);
  try {
    const b = Buffer.alloc(largo);
    const { bytesRead } = await h.read(b, 0, largo, desde);
    return b.toString('utf8', 0, bytesRead);
  } finally { await h.close(); }
}

/** Título de una conversación: solo se leen el principio y el final (pueden pesar muchos MB). */
async function resumen(archivo, st) {
  const c = cache.get(archivo);
  if (c && c.mtime === st.mtimeMs && c.size === st.size) return c;
  const N = 256 * 1024;
  let txt = await trozo(archivo, 0, Math.min(N, st.size));
  if (st.size > N) txt += '\n' + (await trozo(archivo, Math.max(N, st.size - N), N));
  let propio, ia, primero, cwd, entrada;
  for (const l of txt.split('\n')) {
    let d;
    try { d = JSON.parse(l); } catch { continue; }
    if (d.cwd && !cwd) cwd = d.cwd;
    if (d.entrypoint && !entrada) entrada = d.entrypoint;
    if (d.type === 'custom-title') propio = d.customTitle;
    else if (d.type === 'ai-title') ia = d.aiTitle;
    else if (d.type === 'user' && !primero && !d.isMeta && !d.isSidechain) {
      const t = textoDe(d.message?.content).replace(/<([a-z-]+)>[\s\S]*?<\/\1>/g, '').trim();
      if (t) primero = t.slice(0, 120);
    }
  }
  const r = { mtime: st.mtimeMs, size: st.size, titulo: propio || ia || primero, cwd, sola: /^sdk/.test(entrada || '') };
  cache.set(archivo, r);
  return r;
}

const carpeta = (ruta) => path.join(CASA, 'projects', ruta.replace(/[^a-zA-Z0-9]/g, '-'));

/** Archivos de las conversaciones de una carpeta, de la más nueva a la más vieja. */
async function archivos(dir) {
  let nombres;
  try { nombres = await fsp.readdir(dir); } catch { return []; }
  const todas = await Promise.all(nombres.filter((n) => /^[0-9a-f-]{36}\.jsonl$/.test(n)).map(async (n) => {
    try { return { n, st: await fsp.stat(path.join(dir, n)) }; } catch { return null; }
  }));
  return todas.filter(Boolean).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs).slice(0, 40);
}
async function una(ruta, dir, { n, st }) {
  try {
    const x = await resumen(path.join(dir, n), st);
    // Dos carpetas distintas pueden dar el mismo nombre codificado.
    if (!x.titulo || (x.cwd && path.resolve(x.cwd).toLowerCase() !== ruta.toLowerCase() && !path.resolve(x.cwd).toLowerCase().startsWith(ruta.toLowerCase() + path.sep))) return null;
    return { sid: n.slice(0, 36), titulo: x.titulo, fecha: st.mtimeMs, sola: x.sola };
  } catch { return null; }
}
async function conversaciones(ruta) {
  const dir = carpeta(ruta);
  return (await Promise.all((await archivos(dir)).map((a) => una(ruta, dir, a)))).filter(Boolean);
}
/** La última conversación de la carpeta que no esté abierta (sids) ni la haya hecho un programa con `claude -p`. */
async function ultima(ruta, abiertas) {
  const dir = carpeta(ruta);
  for (const a of await archivos(dir)) {
    if (abiertas.has(a.n.slice(0, 36))) continue;
    const c = await una(ruta, dir, a);
    if (c && !c.sola) return { sid: c.sid, titulo: c.titulo.replace(/\s+/g, ' ').slice(0, 120), fecha: c.fecha };
  }
}

const vive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Sesiones de Claude abiertas ahora en este PC: pid -> { sid, cwd, nombre, estado }. */
async function activas() {
  const m = new Map();
  let nombres = [];
  try { nombres = await fsp.readdir(path.join(CASA, 'sessions')); } catch {}
  await Promise.all(nombres.filter((n) => /^\d+\.json$/.test(n)).map(async (n) => {
    try {
      const d = JSON.parse(await fsp.readFile(path.join(CASA, 'sessions', n), 'utf8'));
      if (vive(d.pid)) m.set(d.pid, { sid: d.sessionId, cwd: d.cwd, nombre: d.name, estado: d.status });
    } catch {}
  }));
  return m;
}

module.exports = { carpeta, conversaciones, ultima, activas };

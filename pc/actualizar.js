// Mantiene al día el programa del PC. Baja lo nuevo, comprueba que arranca y deja listo el cambio; el reinicio espera a que nada trabaje.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { spawn, execFile: execFile_ } = require('child_process');
const { WebSocket } = require('ws');
const version = require('./version');

const execFile = promisify(execFile_);
const RAIZ = path.join(__dirname, '..');
const GITHUB = { sha: 'https://api.github.com/repos/kevvj/mando/commits/main', zip: (sha) => `https://codeload.github.com/kevvj/mando/zip/${sha}` };
const NO_CORREN = ['prueba.js', 'prueba-actualizar.js', 'prueba-admin.js', 'prueba-reinicio.js', 'prueba-inicio.js', 'prueba-energia.js', 'prueba-credenciales.js', 'prueba-suspender.js', 'invitar.js'];

/** Identifica el código que corre, sin importar cómo termine cada renglón. */
function huella(raiz) {
  const h = crypto.createHash('sha256');
  const js = (d) => fs.readdirSync(path.join(raiz, d)).filter((f) => f.endsWith('.js') && !NO_CORREN.includes(f)).sort().map((f) => path.join(d, f));
  for (const f of [...js('pc'), ...js('comun'), path.join('pc', 'package-lock.json')]) h.update(f + '\0' + fs.readFileSync(path.join(raiz, f), 'utf8').replace(/\r/g, '') + '\0');
  return h.digest('hex').slice(0, 12);
}
const CORRE = huella(RAIZ);

/** Arranca la versión nueva aparte, sin tocar nada de la que está en uso. */
async function comprobar(raiz) {
  const pc = path.join(raiz, 'pc');
  await execFile(process.execPath, ['-e', "const p=require('node-pty').spawn('cmd.exe',['/c','exit'],{});p.onExit(()=>process.exit(0));setTimeout(()=>process.exit(1),15000)"], { cwd: pc, windowsHide: true, timeout: 30000 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-'));
  const puerto = 20000 + crypto.randomInt(20000), clave = () => crypto.randomBytes(32).toString('hex'), local = clave();
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ raiz: dir, rele: 'ws://127.0.0.1:9', puerto, sala: clave().slice(0, 40), clave: clave(), local }));
  const h = spawn(process.execPath, [path.join(pc, 'servidor.js')], { env: { ...process.env, MANDO_DIR: dir }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let salida = '', murio = false;
  h.stdout.on('data', (d) => { salida += d; }); h.stderr.on('data', (d) => { salida += d; });
  const fin = new Promise((ok) => h.on('close', () => { murio = true; ok(); }));
  const responde = () => new Promise((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${puerto}`, { headers: { 'x-mando': local }, handshakeTimeout: 3000 });
    ws.on('open', () => ws.send('{"t":"estado"}'));
    ws.on('message', () => { ok(true); ws.terminate(); });
    ws.on('error', () => ok(false));
    ws.on('close', () => ok(false));
    setTimeout(() => { ok(false); ws.terminate(); }, 5000).unref();
  });
  try {
    for (const hasta = Date.now() + 30000; Date.now() < hasta && !murio;) {
      if (await responde()) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`no arranca: ${salida.slice(-400)}`);
  } finally { h.kill(); await Promise.race([fin, new Promise((r) => setTimeout(r, 5000))]); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

async function dependencias(raiz) {
  const pc = path.join(raiz, 'pc'), igual = (f) => fs.readFileSync(f, 'utf8').replace(/\r/g, '');
  if (igual(path.join(pc, 'package-lock.json')) === igual(path.join(__dirname, 'package-lock.json'))) await fs.promises.cp(path.join(__dirname, 'node_modules'), path.join(pc, 'node_modules'), { recursive: true });
  else await promisify(require('child_process').exec)('npm ci --no-audit --no-fund', { cwd: pc, windowsHide: true, timeout: 10 * 60e3, maxBuffer: 1e8 });
  await fs.promises.cp(path.join(pc, 'node_modules', 'tweetnacl'), path.join(raiz, 'node_modules', 'tweetnacl'), { recursive: true });
}

/** Devuelve true si dejó una versión nueva lista para el próximo arranque. */
async function bajar(log, origen) {
  const r = await fetch(origen.sha, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'mando' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
  const sha = (await r.text()).trim(), v = version.leer();
  if (!/^[0-9a-f]{40}$/.test(sha) || sha === v.visto) return false;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-'));
  let destino;
  try {
    const z = await fetch(origen.zip(sha), { signal: AbortSignal.timeout(5 * 60e3) });
    if (!z.ok) throw new Error(`la descarga respondió ${z.status}`);
    fs.writeFileSync(path.join(tmp, 'm.zip'), Buffer.from(await z.arrayBuffer()));
    await execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', 'm.zip'], { cwd: tmp, windowsHide: true, timeout: 60000 });
    const nueva = path.join(tmp, `mando-${sha}`), id = huella(nueva);
    if (id === CORRE || id === v.actual || v.malas?.includes(id)) { version.guardar({ ...v, visto: sha }); return false; }
    destino = path.join(version.VERSIONES, id);
    fs.rmSync(destino, { recursive: true, force: true });
    for (const d of ['pc', 'comun']) await fs.promises.cp(path.join(nueva, d), path.join(destino, d), { recursive: true });
    await dependencias(destino);
    try { await comprobar(destino); } catch (e) {
      version.guardar({ ...v, visto: sha, malas: [...(v.malas || []), id] });
      throw e;
    }
    version.guardar({ ...v, visto: sha, actual: id, anterior: v.probada ? v.actual : v.anterior, probada: false, fallos: 0 });
    log('versión nueva lista:', id);
    return true;
  } catch (e) {
    if (destino) fs.rmSync(destino, { recursive: true, force: true });
    throw e;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** En el repo: hay cambios y ya están guardados con commit (a medio editar no se reinicia). */
async function cambioRepo() {
  if (huella(RAIZ) === CORRE) return false;
  return !(await execFile('git', ['status', '--porcelain', '--', 'pc', 'comun'], { cwd: RAIZ, windowsHide: true })).stdout.trim();
}

function vigilar(log, reiniciar) {
  const mirar = async () => {
    try { if (version.esRepo ? await cambioRepo() : await bajar(log, GITHUB)) return reiniciar(); } catch (e) { log('actualización:', e.message); }
    setTimeout(mirar, version.esRepo ? 60e3 : 30 * 60e3);
  };
  setTimeout(mirar, 60e3);
}
module.exports = { vigilar, bajar, huella, CORRE };

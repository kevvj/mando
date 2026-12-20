// Actualización automática, con un "GitHub" de mentira y el programa copiado aparte: node pc/prueba-actualizar.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { WebSocket } = require('ws');
const T = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mando-act-'))), datos = path.join(T, 'datos'), base = path.join(T, 'programa'), zips = {};
let sha = '';
const copia = (d) => {
  for (const x of ['pc', 'comun']) fs.cpSync(path.join(__dirname, '..', x), path.join(d, x), { recursive: true, filter: (f) => d === base || !f.includes('node_modules') });
};
const publica = (cambio) => {
  sha = crypto.randomBytes(20).toString('hex');
  const d = path.join(T, 'pub', `mando-${sha}`);
  copia(d); cambio(path.join(d, 'pc'));
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', `${sha}.zip`, `mando-${sha}`], { cwd: path.join(T, 'pub') });
  zips[sha] = fs.readFileSync(path.join(T, 'pub', `${sha}.zip`));
};
const agrega = (txt) => (pc) => fs.appendFileSync(path.join(pc, 'servidor.js'), `\n${txt}\n`);
const espera = async (f, que, ms = 40000) => { const h = Date.now() + ms; while (Date.now() < h) { const r = await f(); if (r) return r; await new Promise((r2) => setTimeout(r2, 150)); } throw new Error('no llegó: ' + que); };
let vivo = true, hijo, arranques = 0, registro = '';
const conf = { raiz: T, rele: 'ws://127.0.0.1:9', puerto: 20000 + crypto.randomInt(20000), sala: 'a'.repeat(40), clave: 'b'.repeat(64), local: 'c'.repeat(64) };
const pide = (t) => new Promise((ok) => {
  const ws = new WebSocket(`ws://127.0.0.1:${conf.puerto}`, { headers: { 'x-mando': conf.local } });
  ws.on('open', () => ws.send(JSON.stringify({ t }))); ws.on('message', (d) => { ok(JSON.parse(d)); ws.close(); }); ws.on('error', () => ok(null)); ws.on('close', () => ok(null)); // puede cerrarse antes de contestar
});
const env = { ...process.env, MANDO_DIR: datos, MANDO_SIN_WT: '1' };
(async () => {
  copia(base);
  fs.cpSync(path.join(__dirname, 'node_modules', 'tweetnacl'), path.join(base, 'node_modules', 'tweetnacl'), { recursive: true }); // como instalar.ps1
  fs.mkdirSync(datos); fs.writeFileSync(path.join(datos, 'config.json'), JSON.stringify(conf));
  const web = http.createServer((q, r) => (q.url === '/sha' ? r.end(sha) : r.end(zips[q.url.slice(1)]))).listen(0, '127.0.0.1');
  await new Promise((r) => web.once('listening', r));
  const u = `http://127.0.0.1:${web.address().port}/`;
  // Como Mando.vbs: si sale con error, lo levanta otra vez.
  const bucle = () => {
    arranques++;
    hijo = spawn(process.execPath, [path.join(base, 'pc', 'arranque.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    hijo.stdout.on('data', (d) => { registro += d; }); hijo.stderr.on('data', (d) => { registro += d; });
    hijo.on('close', (c) => { if (vivo && c !== 0) setTimeout(bucle, 300); });
  };
  // Busca desde la versión instalada, en otro proceso, como lo haría el servidor.
  const busca = () => { const r = { ok: false, txt: '' }; return new Promise((fin) => {
    const p = spawn(process.execPath, ['-e', `const v=require(${JSON.stringify(path.join(base, 'pc', 'version.js'))});require(v.vigente()+'/actualizar.js').bajar(console.log,{sha:'${u}sha',zip:(s)=>'${u}'+s}).then(x=>console.log('LISTA='+x),e=>console.log('ERROR='+e.message))`], { env });
    p.stdout.on('data', (d) => { r.txt += d; }); p.stderr.on('data', (d) => { r.txt += d; }); p.on('close', () => fin(r.txt));
  }); };
  const version = () => JSON.parse(fs.readFileSync(path.join(datos, 'version.json'), 'utf8'));
  try {
    bucle();
    const v0 = (await espera(() => pide('estado'), 'arranque')).version;
    publica(() => {});
    assert.match(await busca(), /LISTA=false/); assert(!version().actual);
    console.log('✓ si el código es el mismo, no hace nada');
    publica(agrega('// nueva'));
    const t = await busca();
    assert.match(t, /LISTA=true/, t); assert.strictEqual((await pide('estado')).version, v0);
    await pide('reiniciar');
    const v1 = version().actual;
    await espera(async () => (await pide('estado'))?.version === v1, 'versión nueva');
    assert.notStrictEqual(v1, v0);
    assert.match(execFileSync(process.execPath, [path.join(base, 'pc', 'pestana.js'), 'estado'], { env, encoding: 'utf8' }), new RegExp(v1));
    console.log('✓ baja la nueva y al reiniciar corre esa; la orden mando también la usa');
    fs.writeFileSync(path.join(datos, 'version.json'), JSON.stringify({ ...version(), probada: true, fallos: 0 }));
    publica(agrega('esto no es código (('));
    assert.match(await busca(), /ERROR=no arranca/); assert.strictEqual(version().actual, v1);
    assert.match(await busca(), /LISTA=false/);
    console.log('✓ una versión que no arranca se descarta y no se vuelve a bajar');
    // Pasa la comprobación, pero con los datos de verdad se cae.
    publica(agrega(`if (process.env.MANDO_DIR === ${JSON.stringify(datos)}) process.exit(1);`));
    assert.match(await busca(), /LISTA=true/);
    const v2 = version().actual, antes = arranques;
    assert.notStrictEqual(v2, v1);
    await pide('reiniciar');
    await espera(() => version().actual === v1, 'vuelta atrás');
    await espera(async () => (await pide('estado'))?.version === v1, 'versión anterior');
    assert(version().malas.includes(v2));
    console.log(`✓ si se cae al usarla, vuelve sola a la anterior (tras ${arranques - antes - 1} intentos)`);
  } catch (e) { console.error('✗', e.stack, '\n', registro.slice(-1500)); process.exitCode = 1; }
  vivo = false; hijo.kill(); web.close();
  await new Promise((r) => (hijo.exitCode !== null || hijo.signalCode ? r() : hijo.on('close', r)));
  fs.rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit();
})();

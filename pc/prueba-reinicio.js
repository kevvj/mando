// Al reiniciarse Mando, cada pestaña vuelve a su mismo chat, sin abrir otras: node pc/prueba-reinicio.js (usa Claude real)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const pty = require('node-pty');
const { WebSocket } = require('ws');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-rei-')), raiz = path.resolve(__dirname, '..', '..');
const conf = { raiz, rele: 'ws://127.0.0.1:9', puerto: 20000 + crypto.randomInt(20000), sala: 'a'.repeat(40), clave: 'b'.repeat(64), local: 'c'.repeat(64) };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(conf));
const env = { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1' };
const espera = async (f, que, ms = 60000) => { const h = Date.now() + ms; while (Date.now() < h) { const r = await f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 100)); } throw new Error('no llegó: ' + que); };
const pide = (t) => new Promise((ok) => {
  const ws = new WebSocket(`ws://127.0.0.1:${conf.puerto}`, { headers: { 'x-mando': conf.local } });
  ws.on('open', () => ws.send(JSON.stringify({ t }))); ws.on('message', (d) => { ok(JSON.parse(d)); ws.close(); }); ws.on('error', () => ok(null)); ws.on('close', () => ok(null));
});
let vivo = true, hijo, arranques = 0, registro = '';
const bucle = () => { // como Mando.vbs
  arranques++;
  hijo = spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  hijo.stdout.on('data', (d) => { registro += d; }); hijo.stderr.on('data', (d) => { registro += d; });
  hijo.on('close', (c) => { if (vivo && c !== 0) setTimeout(bucle, 1500); });
};
const pestanas = [];
const abre = () => {
  const p = pty.spawn(process.execPath, [path.join(__dirname, 'pestana.js')], { cols: 100, rows: 30, cwd: raiz, env }), x = { p, txt: '', fin: null };
  p.onData((d) => { x.txt += d; }); p.onExit((e) => { x.fin = e.exitCode; });
  x.ve = () => x.txt.replace(/\x1b\[[\d;?]*C/g, ' ').replace(/\x1b(\[[^@-~]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\))/g, '');
  pestanas.push(x);
  return x;
};
const nuevas = () => (registro.match(/pestaña nueva/g) || []).length, abiertas = () => [...registro.matchAll(/ abierta (\w+)/g)].map((m) => m[1]);
(async () => {
  try {
    bucle();
    await espera(() => pide('estado'), 'arranque');
    const usada = abre(), vacia = abre(), cerrada = abre();
    await espera(() => [usada, vacia, cerrada].every((x) => /❯|shortcuts|auto mode/.test(x.ve())), 'consolas listas');
    await new Promise((r) => setTimeout(r, 1500)); // la consola descarta teclas mientras arranca
    usada.p.write('Responde solo el resultado de 1234*3, sin herramientas.');
    await new Promise((r) => setTimeout(r, 300)); usada.p.write('\r');
    await espera(() => /3[.,]?702/.test(usada.ve()), 'respuesta');
    const ids = abiertas();
    assert.equal(ids.length, 3);
    for (const vuelta of [1, 2]) {
      for (const x of pestanas) x.txt = '';
      await pide('reiniciar');
      await espera(() => pestanas.every((x) => x.fin !== null || /actualizando/.test(x.txt)), 'aviso de que se actualiza');
      if (vuelta === 1) cerrada.p.kill();
      await espera(() => arranques === vuelta + 1, 'arranque ' + vuelta);
      await espera(() => /3[.,]?702/.test(usada.ve().split('segundos…')[1] || ''), 'la conversación otra vez en su pestaña');
      await espera(() => /❯|shortcuts|auto mode/.test(vacia.ve().split('segundos…')[1] || ''), 'el chat sin usar otra vez en su pestaña');
      assert.equal(usada.fin, null); assert.equal(vacia.fin, null);
      const otra = abiertas().slice(-(vuelta === 1 ? 3 : 2));
      assert(otra.every((i) => ids.includes(i)), 'son los mismos chats');
      await new Promise((r) => setTimeout(r, 9000)); // pasa el plazo en que abriría pestañas nuevas
      assert.equal(nuevas(), 1, 'solo se abre una pestaña para el chat que se quedó sin la suya');
      if (vuelta === 1) await espera(async () => { const e = await pide('estado'); return e?.sesiones === 3; }, 'los 3 chats');
      console.log(`✓ reinicio ${vuelta}: las mismas pestañas siguen con su chat, sin abrir otras`);
      if (vuelta === 1) { // el de la pestaña cerrada ya no se usa
        const ws = new WebSocket(`ws://127.0.0.1:${conf.puerto}`, { headers: { 'x-mando': conf.local } });
        await new Promise((r) => ws.on('open', r)); ws.send(JSON.stringify({ t: 'ver', id: ids.find((i) => registro.includes('pestaña nueva ' + i)), cols: 90, rows: 30 }));
        await new Promise((r) => ws.once('message', r)); ws.close();
        await espera(async () => (await pide('estado'))?.sesiones === 2, 'que se cierre');
      }
    }
    usada.p.write('hola123'); await espera(() => /hola123/.test(usada.ve()), 'que se pueda escribir');
    console.log('✓ después se puede seguir escribiendo');
  } catch (e) { console.error('✗', e.stack, '\n', registro.slice(-1500), '\n', pestanas.map((x) => [x.fin, x.ve().slice(-400)])); process.exitCode = 1; }
  vivo = false;
  for (const x of pestanas) if (x.fin === null) x.p.kill();
  await espera(async () => (await pide('estado'))?.sesiones === 0, 'cierre', 5000).catch(() => {});
  hijo.kill(); await new Promise((r) => (hijo.exitCode !== null || hijo.signalCode ? r() : hijo.on('close', r)));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit();
})();

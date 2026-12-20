// Prueba completa con un relé local: celular simulado + pestaña simulada sobre una consola real de Claude.
//   node pc/prueba.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { WebSocket } = require('ws');
const { deHex, canal } = require('../comun/cifrado');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-'));
const raiz = path.resolve(__dirname, '..', '..');
const c = { raiz, rele: 'ws://127.0.0.1:47701', puerto: 47702, sala: crypto.randomBytes(20).toString('hex'), clave: crypto.randomBytes(32).toString('hex'), local: crypto.randomBytes(32).toString('hex') };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
const hijos = [
  spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: 47701, HOST: '127.0.0.1', SALAS: c.sala }, stdio: 'inherit' }),
];
const arrancarPc = () => hijos.push(spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env: { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1' }, stdio: 'inherit' }));

const fallo = (e) => { console.error('✗', e.message); for (const h of hijos) h.kill(); process.exit(1); };
const vigilar = (h, n) => h.on('exit', (c) => fallo(new Error(`${n} se cerró solo (${c})`)));
vigilar(hijos[0], 'el relé');
setTimeout(() => fallo(new Error('la prueba tardó demasiado')), 150000);

/** Cola de mensajes con espera por condición. */
const buzon = () => {
  const m = [], esp = [];
  return {
    m,
    meter(x) { m.push(x); for (const e of [...esp]) if (e.f(x)) { esp.splice(esp.indexOf(e), 1); clearTimeout(e.r); e.ok(x); } },
    espera: (f, que, ms = 30000) => { const ya = m.find(f); if (ya) return ya; return new Promise((ok, mal) => { const e = { f, ok, r: setTimeout(() => mal(new Error('no llegó: ' + que)), ms) }; esp.push(e); }); },
  };
};
function celular(clave) {
  const b = buzon(); let k; const sal = crypto.randomBytes(16);
  const ws = new WebSocket(`${c.rele}/cel/${c.sala}`);
  const saluda = () => { k = null; ws.send(sal); };
  ws.on('message', (d, bin) => {
    if (!bin) { b.meter({ aviso: String(d) }); if (String(d) === 'pc') saluda(); return; }
    if (!k) { k = canal(deHex(clave), new Uint8Array(sal), new Uint8Array(d), false); b.enviar({ t: 'sesiones' }); return; }
    b.meter(JSON.parse(Buffer.from(k.descifrar(new Uint8Array(d))).toString()));
  });
  ws.on('close', (cod) => b.meter({ cerrado: cod })); ws.on('error', () => b.meter({ cerrado: 1 }));
  b.enviar = (o) => ws.send(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o)))));
  b.ws = ws;
  return b;
}
const sinAnsi = (s) => s.replace(/\x1b\[[\d;?]*C/g, ' ').replace(/\x1b(\[[^@-~]*[@-~]|\][^\x07]*\x07)/g, '');

(async () => {
  while (!(await fetch('http://127.0.0.1:47701/salud').then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 50));
  const cel = celular(c.clave);
  await cel.espera((x) => x.aviso === 'sin-pc', 'aviso sin-pc');
  arrancarPc(); vigilar(hijos[1], 'el PC');
  await cel.espera((x) => x.t === 'hola', 'hola');
  console.log('✓ vinculación cifrada');

  const malo = celular(crypto.randomBytes(32).toString('hex'));
  await malo.espera((x) => x.cerrado, 'rechazo');
  assert(!malo.m.some((x) => x.t));
  console.log('✓ clave incorrecta rechazada');

  cel.enviar({ t: 'dir', ruta: '' });
  const d = await cel.espera((x) => x.t === 'dir', 'carpetas');
  assert(d.carpetas.includes('mando') && d.conversaciones.length);
  console.log('✓ carpetas:', d.carpetas.length, 'conversaciones:', d.conversaciones.length);
  for (const r of ['..', '../..', 'C:\\Windows', 'ghost/../../..']) {
    const antes = cel.m.length;
    cel.enviar({ t: 'dir', ruta: r });
    await cel.espera((x) => x.t === 'error' && cel.m.indexOf(x) >= antes, 'rechazo de ' + r);
  }
  console.log('✓ no se sale de proyectos');

  cel.enviar({ t: 'abrir', n: 1, ruta: '' });
  const { id } = await cel.espera((x) => x.t === 'abierta', 'abierta');
  cel.enviar({ t: 'ver', id, cols: 46, rows: 40 });
  const p = await cel.espera((x) => x.t === 'pantalla', 'pantalla');
  assert.equal(p.cols, 46);
  const pc = buzon();
  const w = new WebSocket(`ws://127.0.0.1:${c.puerto}`, { headers: { 'x-mando': c.local } });
  w.on('message', (x) => pc.meter(JSON.parse(x)));
  w.on('open', () => w.send(JSON.stringify({ t: 'ver', id, cols: 120, rows: 30 })));
  await pc.espera((x) => x.t === 'pantalla', 'pantalla en el PC');
  const visto = (b) => sinAnsi(b.m.filter((x) => x.t === 'd' || x.t === 'pantalla').map((x) => x.d || x.data).join(''));
  const hasta = async (b, re, que, ms) => { if (!re.test(visto(b))) await b.espera(() => re.test(visto(b)), que + '\n' + visto(b).slice(-1500), ms); };
  await hasta(cel, /\? for shortcuts|shift\+tab|❯/, 'consola lista');
  await new Promise((r) => setTimeout(r, 1500)); // la consola descarta teclas mientras arranca
  cel.enviar({ t: 'texto', id, s: 'Responde solo el resultado de 1234*3, sin herramientas.' });
  await Promise.all([hasta(cel, /3[.,\s]?702/, 'respuesta en el celular', 90000), hasta(pc, /3[.,\s]?702/, 'respuesta en el PC', 90000)]);
  console.log('✓ lo escrito en el celular y la respuesta salen en ambos');

  w.send(JSON.stringify({ t: 'in', d: 'x' }));
  await cel.espera((x) => x.t === 'tam' && x.cols === 120, 'tamaño del PC');
  console.log('✓ al escribir en el PC recupera su tamaño');
  const n = cel.m.length;
  cel.enviar({ t: 'dir', ruta: '' });
  const d2 = await cel.espera((x) => x.t === 'dir' && cel.m.indexOf(x) >= n, 'lista');
  assert(d2.conversaciones.some((x) => x.abierta === id), 'la conversación nueva aparece como abierta');
  console.log('✓ queda guardada en la carpeta');
  cel.enviar({ t: 'cerrar', id });
  await Promise.all([cel.espera((x) => x.t === 'fin', 'fin'), pc.espera((x) => x.t === 'fin', 'fin en el PC')]);
  console.log('✓ cierre en ambos');
})().then(() => { for (const h of hijos) { h.removeAllListeners('exit'); h.kill(); } process.exit(0); }, fallo);

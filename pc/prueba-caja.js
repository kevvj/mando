// Lo que se manda desde el celular siempre sale y no se queda en la caja de Claude: node pc/prueba-caja.js [servidor.js]
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const { deHex, canal } = require('../comun/cifrado');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-ca-')), raiz = path.resolve(__dirname, '..', '..');
const azar = (n) => crypto.randomBytes(n).toString('hex'), pRele = 20000 + crypto.randomInt(20000);
const c = { raiz, rele: `ws://127.0.0.1:${pRele}`, puerto: pRele + 1, sala: azar(20), clave: azar(32), local: azar(32) };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
const hijos = [];
let registro = '', fallos = 0;
const fin = (e) => { for (const h of hijos) h.kill(); if (e) console.error('✗', e.message, registro.slice(-800)); process.exit(e || fallos ? 1 : 0); };
setTimeout(() => fin(new Error('tardó demasiado')), 100e3);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (f, ms = 30000) => { for (const t = Date.now(); ;) { const x = await f(); if (x) return x; if (Date.now() - t > ms) return null; await pausa(50); } };

(async () => {
  hijos.push(spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: pRele, HOST: '127.0.0.1', SALAS: c.sala }, stdio: 'ignore' }));
  const srv = spawn(process.execPath, [path.resolve(process.argv[2] || path.join(__dirname, 'servidor.js'))], { env: { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1' } });
  hijos.push(srv);
  srv.stdout.on('data', (d) => { registro += d; }); srv.stderr.on('data', (d) => { registro += d; });
  if (!await hasta(() => /conectado al relé/.test(registro))) throw new Error('no arrancó');
  const m = [], sal = crypto.randomBytes(16), ws = new WebSocket(`${c.rele}/cel/${c.sala}`);
  let k;
  const enviar = (o) => ws.send(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o)))));
  ws.on('message', (d, bin) => {
    if (!bin) { if (String(d) === 'pc') ws.send(sal); return; }
    if (!k) { k = canal(deHex(c.clave), new Uint8Array(sal), new Uint8Array(d), false); return enviar({ t: 'sesiones' }); }
    m.push(JSON.parse(Buffer.from(k.descifrar(new Uint8Array(d))).toString()));
  });
  await hasta(() => m.some((x) => x.t === 'hola'));
  let n = 0;
  const abrir = async () => { enviar({ t: 'abrir', n: ++n, ruta: '' }); const q = n; const { id } = await hasta(() => m.find((x) => x.t === 'abierta' && x.n === q)); enviar({ t: 'ver', id, cols: 60, rows: 40 }); return id; };
  // Salió cuando Claude Code lo anota en la conversación.
  const sale = (id, marca, ms = 20000) => hasta(() => m.some((x) => x.t === 'hist' && x.id === id && JSON.stringify(x.m).includes(marca)), ms);
  const ver = async (que, id, marca, s, ms) => { const t = Date.now(); enviar({ t: 'texto', id, s, ya: true }); const ok = await sale(id, marca, ms); if (!ok) fallos++; console.log(ok ? '✓' : '✗', que, `(${Date.now() - t} ms)`); };
  // Un emoji y varios renglones, como lo copiado de WhatsApp.
  const pegado = (x) => `[1/1, 9:43 p. m.] When 🎤🗿: @Kevin\n[1/1, 9:43 p. m.] When 🎤🗿: ${x}\nNo uses herramientas, responde solo: ok`;
  const a = await abrir();
  await ver('en un chat recién abierto', a, 'MARCA-A', pegado('MARCA-A'));
  await ver('con palabras de un cuadro en la pantalla', a, 'MARCA-B', pegado('MARCA-B esc to cancel ❯ 1. Sí'), 12000);
  await ver('el siguiente, con eso a la vista', a, 'MARCA-C', pegado('MARCA-C'), 12000);
  enviar({ t: 'texto', id: a, s: 'Escribe un cuento de 500 palabras, sin herramientas.', ya: true });
  await pausa(5000);
  await ver('mientras Claude trabaja', a, 'MARCA-D', pegado('MARCA-D'));
  const veces = m.filter((x) => x.t === 'hist' && !x.reinicia).flatMap((x) => x.m || []).filter((x) => JSON.stringify(x).includes('MARCA-A') && x.r !== 'a').length;
  console.log('veces que salió el primero:', veces);
  enviar({ t: 'cerrar', id: a });
  await pausa(500);
  fin();
})().catch(fin);

// Archivos que Claude manda al celular, con un Claude real en modo manual: node pc/prueba-enviar.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { WebSocket } = require('ws');
const { deHex, canal } = require('../comun/cifrado');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-en-')), raiz = path.resolve(__dirname, '..', '..');
const azar = (n) => crypto.randomBytes(n).toString('hex'), pRele = 20000 + crypto.randomInt(20000), puerto = pRele + 1;
const c = { raiz, rele: `ws://127.0.0.1:${pRele}`, puerto, sala: azar(20), clave: azar(32), local: azar(32) };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
const env = { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1' }, hijos = [];
let registro = '', pantalla = '';
const fin = (e) => { for (const h of hijos) h.kill(); console[e ? 'error' : 'log'](e ? `✗ ${e.message}\n${registro.slice(-800)}\n${pantalla.replace(/\x1b\[[^@-~]*[@-~]/g, '').slice(-2500)}` : '✓ todo'); process.exit(e ? 1 : 0); };
setTimeout(() => fin(new Error('tardó demasiado')), 100e3);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (f, que, ms = 30000) => { const t = Date.now(); for (;;) { const x = await f(); if (x) return x; if (Date.now() - t > ms) throw new Error('no pasó: ' + que); await pausa(50); } };

(async () => {
  // La orden, sola.
  const manda = (rutas, e = { MANDO_ID: 'x' }) => spawnSync(process.execPath, [path.join(__dirname, 'pestana.js'), 'enviar', ...rutas], { env: { ...env, MANDO_ID: '', ...e }, encoding: 'utf8' });
  const foto = path.join(dir, 'mi diagrama ñ (1).png'), gordo = path.join(dir, 'gordo.bin'), vacio = path.join(dir, 'vacio.txt');
  // Un PNG de verdad con relleno al final, para que vaya en varias partes.
  const datos = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'), crypto.randomBytes(500000)]);
  fs.writeFileSync(foto, datos); fs.writeFileSync(vacio, ''); fs.closeSync(fs.openSync(gordo, 'w')); fs.truncateSync(gordo, 50 * 1048576 + 1);
  assert.equal(manda([foto], {}).status, 1, 'fuera de un chat');
  for (const [r, re] of [[gordo, /máximo/], [vacio, /vacío/], [dir, /No es un archivo/], [foto + 'x', /No existe/]]) { const x = manda([r]); assert(x.status === 1 && re.test(x.stdout), x.stdout); }
  assert(!fs.existsSync(path.join(dir, 'enviados')));
  console.log('✓ rechaza lo que no se puede mandar');

  // Los videos llevan vista previa, y sin ffmpeg (o dañados) se mandan igual.
  process.env.MANDO_DIR = dir;
  const { enTexto } = require('./enviar'), marca = (x) => enTexto(x.stdout)[0].a, malo = path.join(dir, 'malo.mp4'), video = path.join(dir, 'v.mp4');
  fs.writeFileSync(malo, 'esto no es un video');
  assert.equal(marca(manda([malo])).v, undefined);
  if (spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=1280x720:rate=10', '-pix_fmt', 'yuv420p', video]).status === 0) {
    const { v } = marca(manda([video]));
    assert(v.m === 'image/jpeg' && v.z > 1000 && v.z < 200e3, JSON.stringify(v));
    console.log('✓ los videos llevan vista previa');
    // Una imagen pesada lleva una copia liviana; una chica, no.
    const pesada = path.join(dir, 'pesada.png'), chica = path.join(dir, 'chica.png');
    spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'mandelbrot=size=1600x1200', '-frames:v', '1', pesada]);
    spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:size=300x200', '-frames:v', '1', chica]);
    const p = marca(manda([pesada]));
    assert(p.m === 'image/png' && p.z === fs.statSync(pesada).size && p.v.m === 'image/webp' && p.v.z < p.z * 0.7, JSON.stringify(p));
    assert.equal(marca(manda([chica])).v, undefined);
    console.log(`✓ las imágenes pesadas llevan una copia liviana (${p.z} -> ${p.v.z})`);
  } else console.log('- sin ffmpeg: no se probó la vista previa');

  hijos.push(spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: pRele, HOST: '127.0.0.1', SALAS: c.sala }, stdio: 'ignore' }));
  const srv = spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env });
  hijos.push(srv);
  srv.stdout.on('data', (d) => { registro += d; }); srv.stderr.on('data', (d) => { registro += d; });
  await hasta(() => /conectado al relé/.test(registro), 'arranque');
  const m = [], sal = crypto.randomBytes(16);
  let k;
  const ws = new WebSocket(`${c.rele}/cel/${c.sala}`);
  const enviar = (o) => ws.send(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o)))));
  let falta = null;
  ws.on('message', (d, bin) => {
    if (falta) { const x = falta; falta = null; return m.push({ ...x, cuerpo: d }); }
    if (!bin) { if (String(d) === 'pc') ws.send(sal); return; }
    if (!k) { k = canal(deHex(c.clave), new Uint8Array(sal), new Uint8Array(d), false); return enviar({ t: 'sesiones' }); }
    const x = JSON.parse(Buffer.from(k.descifrar(new Uint8Array(d))).toString());
    if (x.aes) falta = x; else m.push(x);
  });
  // Modo manual: así se ve que mandar no pide permiso.
  const w = new WebSocket(`ws://127.0.0.1:${puerto}`, { headers: { 'x-mando': c.local } });
  w.on('message', (x) => { const o = JSON.parse(x); pantalla += o.d || o.data || ''; });
  w.on('open', () => w.send(JSON.stringify({ t: 'nueva', cwd: raiz, args: ['--permission-mode', 'default'], cols: 110, rows: 40 })));
  const chat = () => m.findLast((x) => x.t === 'sesiones')?.lista[0];
  await hasta(() => chat() && /❯/.test(pantalla), 'chat abierto');
  await pausa(5000);
  const { id } = chat();
  enviar({ t: 'ver', id, cols: 46, rows: 40, pocos: true });
  enviar({ t: 'texto', id, s: `Quiero ver esta imagen: ${foto.replace(/\\/g, '/')}` });
  const llega = () => m.filter((x) => x.t === 'hist').flatMap((x) => x.m).find((x) => x.r === 'f');
  const f = await hasta(() => { assert(chat().estado !== 'waiting', 'pidió permiso para mandar'); return llega(); }, 'archivo en la conversación', 60000);
  assert.deepEqual([f.a.n, f.a.z, f.a.m, Object.keys(f.a).filter((x) => x !== 'v').sort().join()], [path.basename(foto), datos.length, 'image/png', 'f,m,n,z']);
  console.log('✓ Claude sabe mandarla sin explicarle, sin pedir permiso, y sale en la conversación');

  fs.unlinkSync(foto); // la copia no depende del original
  const partes = [];
  for (let van = 0; van < f.a.z;) {
    enviar({ t: 'bajar', f: f.a.f, desde: van });
    const p = await hasta(() => m.find((x) => x.t === 'trozo' && x.desde === van), 'parte ' + van);
    partes.push(Buffer.from(p.b64, 'base64')); van += partes.at(-1).length;
  }
  assert(partes.length === 3 && Buffer.concat(partes).equals(datos));
  // La app nueva las pide de a varias y con AES: cada una con su clave.
  const n0 = m.length, orden = [0, 192 * 1024, 384 * 1024];
  for (const desde of orden) enviar({ t: 'bajar', f: f.a.f, desde, aes: 1 });
  const abre = ({ aes, cuerpo: b }) => { const x = crypto.createDecipheriv('aes-256-gcm', Buffer.from(aes, 'hex'), b.subarray(0, 12)).setAuthTag(b.subarray(-16)); return Buffer.concat([x.update(b.subarray(12, -16)), x.final()]); };
  await hasta(() => m.slice(n0).filter((x) => x.cuerpo).length === 3, 'partes con AES');
  const conAes = m.slice(n0).filter((x) => x.cuerpo);
  assert(new Set(conAes.map((x) => x.aes)).size === 3 && Buffer.concat(orden.map((d) => abre(conAes.find((x) => x.desde === d)))).equals(datos));
  for (const o of [{ f: '../config.json', desde: 0 }, { f: 'f'.repeat(16), desde: 0 }, { f: f.a.f, desde: -1 }, { f: f.a.f, desde: 1e9 }, { desde: 0 }]) {
    const n = m.length;
    enviar({ t: 'bajar', ...o });
    const x = await hasta(() => m.slice(n).find((y) => y.t === 'trozo'), 'rechazo');
    assert(x.error && !x.b64, JSON.stringify(o));
  }
  console.log('✓ baja igual, por partes, y solo lo que Claude mandó');

  // Responder a una de dos imágenes: Claude sabe a cuál y abre la copia sin pedir permiso (los originales ya no están).
  const zlib = require('zlib');
  const png = (rgb) => {
    const parte = (t, d) => { const x = Buffer.concat([Buffer.from(t), d]), r = Buffer.alloc(8 + x.length); r.writeUInt32BE(d.length); x.copy(r, 4); r.writeUInt32BE(zlib.crc32(x), 4 + x.length); return r; };
    const cab = Buffer.from([0, 0, 0, 64, 0, 0, 0, 64, 8, 2, 0, 0, 0]);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), parte('IHDR', cab), parte('IDAT', zlib.deflateSync(Buffer.concat(Array(64).fill(Buffer.from([0, ...Array(64).fill(rgb).flat()]))))), parte('IEND', Buffer.alloc(0))]);
  };
  const aqui = fs.mkdtempSync(path.join(raiz, 'mando-prueba-')); // dentro de la carpeta del chat: Claude puede abrirlas sin permiso
  process.on('exit', () => fs.rmSync(aqui, { recursive: true, force: true }));
  const uno = path.join(aqui, 'uno.png'), dos = path.join(aqui, 'dos.png');
  fs.writeFileSync(uno, png([255, 0, 0])); fs.writeFileSync(dos, png([0, 0, 255]));
  enviar({ t: 'texto', id, s: `Mándame estas dos imágenes, sin abrirlas: ${uno.replace(/\\/g, '/')} y ${dos.replace(/\\/g, '/')}` });
  const todos = () => m.filter((x) => x.t === 'hist').flatMap((x) => x.m);
  const quieta = () => { assert(chat().estado !== 'waiting', 'pidió permiso'); return true; };
  const roja = await hasta(() => quieta() && todos().some((x) => x.a?.n === 'dos.png') && todos().find((x) => x.a?.n === 'uno.png'), 'dos imágenes', 60000);
  await hasta(() => chat().estado === 'idle', 'que termine', 60000);
  fs.unlinkSync(uno); fs.unlinkSync(dos);
  const van = todos().length, resp = `[Respondo a la imagen que me mandaste (3:05 p. m.): «uno.png» (mando-enviado ${roja.a.f})]\n¿De qué color es? Contesta solo el color.`;
  enviar({ t: 'texto', id, s: resp, ya: true });
  const dice = await hasta(() => quieta() && todos().slice(van).find((x) => x.r === 'a' && /roj|azul/i.test(x.s)), 'color', 60000);
  assert(/roj/i.test(dice.s) && !/azul/i.test(dice.s), dice.s);
  assert(todos().slice(van).some((x) => x.r === 'u' && x.s === resp), 'la cita llega cambiada: ' + JSON.stringify(todos().slice(van).filter((x) => x.r === 'u')));
  console.log('✓ al responder a una imagen, Claude sabe cuál es y la vuelve a abrir');
  enviar({ t: 'cerrar', id });
  await hasta(() => m.some((x) => x.t === 'fin'), 'cierre');
})().then(() => fin(), fin);

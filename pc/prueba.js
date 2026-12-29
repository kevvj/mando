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
const invitacion = crypto.randomBytes(16).toString('hex');
const c = { raiz, rele: `ws://127.0.0.1:47701/i/${invitacion}`, puerto: 47702, sala: crypto.randomBytes(20).toString('hex'), clave: crypto.randomBytes(32).toString('hex'), local: crypto.randomBytes(32).toString('hex') };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
const hijos = [
  spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: 47701, HOST: '127.0.0.1', SALAS: '', INVITACION: invitacion }, stdio: 'inherit' }),
];
const arrancarPc = () => hijos.push(spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env: { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1' }, stdio: 'inherit' }));

const fallo = (e) => { console.error('✗', e.message); for (const h of hijos) h.kill(); process.exit(1); };
const vigilar = (h, n) => h.on('exit', (c) => fallo(new Error(`${n} se cerró solo (${c})`)));
vigilar(hijos[0], 'el relé');
setTimeout(() => fallo(new Error('la prueba tardó demasiado')), 280000);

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
  assert(d.carpetas.includes('mando'));
  console.log('✓ carpetas:', d.carpetas.length);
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
  assert.equal(p.cols, 46, 'sin pestaña manda el celular');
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

  await cel.espera((x) => x.t === 'tam' && x.cols === 120, 'tamaño del PC');
  cel.enviar({ t: 'tam', id, cols: 50, rows: 40 });
  cel.enviar({ t: 'sesiones' });
  await new Promise((r) => setTimeout(r, 500));
  assert(!pc.m.some((x) => x.cols && x.cols !== 120), 'el PC nunca cambia de tamaño');
  console.log('✓ el celular no le cambia el tamaño al PC');

  const datos = crypto.randomBytes(300000), k = 192 * 1024;
  cel.enviar({ t: 'archivo', n: 7, nombre: '../../mi foto ñ.png', desde: 0, b64: datos.subarray(0, k).toString('base64') });
  await cel.espera((x) => x.t === 'recibido' && x.van === k, 'primera parte');
  cel.enviar({ t: 'archivo', n: 7, desde: k, fin: true, b64: datos.subarray(k).toString('base64') });
  const { ruta } = await cel.espera((x) => x.t === 'recibido' && x.ruta, 'archivo');
  assert(path.resolve(ruta).startsWith(path.join(dir, 'archivos') + path.sep) && /-mi_foto_ñ\.png$/.test(ruta), ruta);
  assert(fs.readFileSync(ruta).equals(datos));
  cel.enviar({ t: 'archivo', n: 8, nombre: 'x', desde: 5, b64: '' });
  await cel.espera((x) => x.t === 'error' && x.n === 8, 'rechazo de parte suelta');
  console.log('✓ recibe archivos del celular');
  const charla = () => cel.m.filter((x) => x.t === 'hist').flatMap((x) => x.m);
  const dijo = () => charla().some((x) => x.r === 'a' && /3[.,\s]?702/.test(x.s));
  if (!dijo()) await cel.espera(dijo, 'conversación');
  assert.equal(charla().filter((x) => x.r === 'u').length, 1);
  console.log('✓ la conversación llega aparte de la pantalla');

  const av = buzon(), mia = crypto.randomBytes(17);
  let llave;
  const wa = new WebSocket(`${c.rele}/cel/${c.sala}`);
  wa.on('message', (x, bin) => {
    if (!bin) return wa.send(mia);
    if (!llave) { llave = crypto.createHash('sha512').update(Buffer.concat([Buffer.from('mando-avisos\0'), Buffer.from(c.clave, 'hex'), mia, x])).digest().subarray(0, 32); return; }
    const y = crypto.createDecipheriv('aes-256-gcm', llave, x.subarray(0, 12));
    y.setAuthTag(x.subarray(-16));
    const o = JSON.parse(y.update(x.subarray(12, -16), undefined, 'utf8') + y.final('utf8'));
    av.meter(Array.isArray(o) ? { lista: o } : { ack: o });
  });
  const contesta = async (o, marca = 'cel') => {
    const n = o.n || crypto.randomBytes(8).toString('hex'), iv = crypto.randomBytes(12), y = crypto.createCipheriv('aes-256-gcm', llave, iv).setAAD(Buffer.from(marca));
    const desde = av.m.length;
    wa.send(Buffer.concat([iv, y.update(JSON.stringify({ id, ...o, n })), y.final(), y.getAuthTag()]));
    return marca === 'cel' && { n, ...(await av.espera((x) => x.ack?.n === n && av.m.indexOf(x) >= desde, 'confirmación')).ack };
  };
  await av.espera((x) => x.lista?.some((s) => s.id === id), 'lista para avisos');
  const u = await cel.espera((x) => x.t === 'uso' && x.cinco, 'uso del plan');
  assert(u.cinco.used_percentage >= 0 && u.cinco.resets_at > 1e9);
  console.log('✓ uso del plan');
  cel.enviar({ t: 'texto', id, s: 'Ejecuta con Bash en segundo plano (run_in_background): sleep 8. Sin esperar, responde: VALE.' });
  const est = (x) => (x.t === 'sesiones' ? x.lista : x.lista || []).find((s) => s.id === id)?.estado;
  await cel.espera((x) => x.t === 'sesiones' && est(x) === 'shell', 'estado en segundo plano', 60000);
  await av.espera((x) => est(x) === 'busy', 'aviso de que trabaja'); // va por otra conexión: puede llegar un poco después
  const desde = av.m.findIndex((x) => est(x) === 'busy');
  const pasos = () => `avisos: ${av.m.map(est).join(' ')} | celular: ${cel.m.filter((x) => x.t === 'sesiones').map(est).join(' ')}`;
  assert(av.m.slice(desde).every((x) => est(x) === 'busy'), 'en segundo plano no cuenta como terminado. ' + pasos());
  await av.espera((x) => av.m.indexOf(x) > desde && est(x) === 'idle', 'fin de verdad', 60000);
  console.log('✓ con algo en segundo plano no avisa que terminó');
  const fin = av.m.slice(desde).find((x) => est(x) === 'idle').lista.find((s) => s.id === id);
  assert.equal(fin.ruta, '');
  assert(fin.resumen && fin.resumen.length <= 80, 'el aviso no trae resumen: ' + JSON.stringify(fin));
  console.log('✓ el aviso trae el resultado:', fin.resumen);
  // Contestar desde la notificación.
  assert(fin.responde, 'el aviso no dice que se puede responder');
  const dichos = (re, r = 'u') => charla().filter((x) => x.r === r && re.test(x.s)).length;
  await contesta({ s: 'Responde solo: intruso' }, 'otra');
  let ini = av.m.length;
  const r1 = await contesta({ s: 'Responde solo: guayaba' });
  assert(!r1.error, r1.error);
  await contesta({ n: r1.n, s: 'Responde solo: guayaba' }); // repetida: no se manda dos veces
  await av.espera((x) => av.m.indexOf(x) >= ini && /guayaba/i.test(x.lista?.find((s) => s.id === id)?.resumen || ''), 'resultado de lo respondido', 60000);
  const tras = av.m.slice(ini).filter((x) => x.lista).map(est);
  assert(tras.lastIndexOf('busy') < tras.indexOf('idle') || tras[0] === 'idle' && !tras.slice(1, tras.lastIndexOf('busy')).includes('idle'), 'avisó antes de tiempo: ' + tras.join(' '));
  assert.equal(dichos(/guayaba/), 1); assert.equal(dichos(/intruso/), 0);
  console.log('✓ se responde desde la notificación, una sola vez');
  const abierta = async (txt) => {
    const d = av.m.length;
    cel.enviar({ t: 'texto', id, s: txt });
    return (await av.espera((x) => av.m.indexOf(x) >= d && x.lista?.find((s) => s.id === id)?.pregunta, 'pregunta de sí o no', 60000)).lista.find((s) => s.id === id).pregunta;
  };
  const q = await abierta('Usa AskUserQuestion con una sola pregunta: "¿Pinto la casa?" y opciones "Sí" y "No". Al contestarte, di solo: PINTADA o QUEDA.');
  assert(/Pinto la casa/.test(q.texto), q.texto);
  assert((await contesta({ p: 'otra', v: 'si' })).error, 'contestó una pregunta que no era');
  assert(!(await contesta({ p: q.id, v: 'no' })).error);
  if (!dichos(/QUEDA/, 'a')) await cel.espera(() => dichos(/QUEDA/, 'a'), 'respuesta al no', 60000);
  assert((await contesta({ p: q.id, v: 'si' })).error, 'contestó una pregunta cerrada');
  console.log('✓ sí o no desde la notificación:', JSON.stringify(q.texto));
  const col = async (letra, resp, busca) => {
    const q = await abierta(`Usa AskUserQuestion con una sola pregunta: "¿Color ${letra}?" y opciones "Rojo" y "Azul". Al contestarte, di solo: ELEGIDO-${letra}- y lo que contesté.`);
    assert(!q.sino && q.otra && q.opciones.join() === 'Rojo,Azul', JSON.stringify(q));
    const r = await contesta({ p: q.id, s: resp }); assert(!r.error, r.error);
    if (!dichos(busca, 'a')) await cel.espera(() => dichos(busca, 'a'), 'respuesta con ' + resp, 60000);
  };
  await col('A', 'azul', /ELEGIDO-A-\s*azul/i);
  await col('B', 'verde limón', /ELEGIDO-B-\s*verde lim/i);
  console.log('✓ opciones: por su nombre o escribiendo otra cosa');
  ini = av.m.length;
  await contesta({ s: 'Sin herramientas, responde solo: Listo. ¿Lo publico?' });
  const pq = (await av.espera((x) => av.m.indexOf(x) >= ini && x.lista?.find((s) => s.id === id)?.cierre, 'pregunta al terminar', 60000)).lista.find((s) => s.id === id);
  assert.deepEqual([pq.cierre, pq.resumen], ['sino', '¿Lo publico?']);
  console.log('✓ si termina preguntando, el aviso trae la pregunta');
  cel.enviar({ t: 'texto', id, s: 'Sin herramientas: escribe un cuento de 1500 palabras sobre un faro.' });
  await new Promise((r) => setTimeout(r, 5000));
  cel.enviar({ t: 'texto', id, s: 'Responde solo\nla palabra: mango', ya: true });
  const corto = () => charla().some((x) => x.r === 'a' && /^\s*mango/i.test(x.s));
  const t0 = Date.now();
  if (!corto()) await cel.espera(corto, 'respuesta inmediata', 60000);
  const cuento = charla().filter((x) => x.r === 'a').map((x) => x.s.split(/\s+/).length);
  console.log('✓ enviar ya:', Date.now() - t0, 'ms; palabras del cuento cortado:', Math.max(...cuento));
  assert(Math.max(...cuento) < 1300, 'no cortó el cuento');
  cel.enviar({ t: 'texto', id, s: 'Sin herramientas: escribe un cuento de 400 palabras sobre un pozo.' });
  await cel.espera((x) => x.t === 'sesiones' && est(x) === 'busy', 'trabajando', 30000);
  await new Promise((r) => setTimeout(r, 1500));
  cel.enviar({ t: 'texto', id, s: 'Responde solo: papaya' });
  await cel.espera((x) => x.t === 'hist' && x.m.some((y) => y.q && /papaya/.test(y.s)), 'mensaje sin leer', 20000);
  await cel.espera((x) => x.t === 'hist' && x.leidos?.some((y) => /papaya/.test(y)), 'mensaje leído', 60000);
  console.log('✓ se sabe cuándo Claude leyó el mensaje');
  // Como la app nueva: poca pantalla, pocos mensajes y los anteriores al pedirlos.
  const abre = async (o) => {
    cel.m.length = 0;
    const t = Date.now();
    cel.enviar({ t: 'ver', id, cols: 46, rows: 40, ...o });
    const p = await cel.espera((x) => x.t === 'pantalla', 'pantalla'), h = await cel.espera((x) => x.t === 'hist' && x.reinicia, 'conversación');
    return { p: p.data.length, h, ms: Date.now() - t };
  };
  const vieja = await abre({}), nueva = await abre({ pocos: true });
  assert(nueva.p <= vieja.p && nueva.h.m.length <= 30 && nueva.h.desde + nueva.h.m.length === vieja.h.desde + vieja.h.m.length);
  cel.enviar({ t: 'antes', id, hasta: nueva.h.desde + 2 });
  const an = await cel.espera((x) => x.t === 'hist' && x.antes, 'mensajes anteriores');
  assert.deepStrictEqual(an.m.at(-1), nueva.h.m[1]);
  assert(vieja.h.m.every((x) => x.r === 'h' || Math.abs(Date.now() - x.c) < 3600e3), 'mensajes sin hora');
  console.log(`✓ abre con poco: pantalla ${vieja.p} -> ${nueva.p} letras, ${nueva.ms} ms, y carga los anteriores`);
  cel.enviar({ t: 'nombre', id, s: 'Mi\x07pestaña' });
  await av.espera((x) => x.lista?.some((s) => s.titulo === 'Mi pestaña'), 'nombre nuevo');
  await pc.espera((x) => x.t === 'd' && x.d === '\x1b]0;Mi pestaña\x07', 'nombre en la pestaña');
  console.log('✓ avisos cifrados y cambio de nombre');
  cel.enviar({ t: 'cerrar', id });
  await Promise.all([cel.espera((x) => x.t === 'fin', 'fin'), pc.espera((x) => x.t === 'fin', 'fin en el PC')]);
  console.log('✓ cierre en ambos');
  // Continuar la última conversación de la carpeta: sale al cerrarla (abierta no), y al abrirla trae lo que se habló.
  const sid = cel.m.filter((x) => x.t === 'sesiones').flatMap((x) => x.lista).find((s) => s.id === id).sid;
  const carpeta = async () => { cel.m.length = 0; cel.enviar({ t: 'dir', ruta: '' }); return cel.espera((x) => x.t === 'dir', 'carpeta'); };
  await new Promise((r) => setTimeout(r, 1000));
  const { ultima } = await carpeta();
  assert.equal(ultima?.sid, sid, 'la última no es la que se cerró: ' + JSON.stringify(ultima));
  assert(ultima.titulo && Date.now() - ultima.fecha < 600e3);
  cel.enviar({ t: 'abrir', n: 2, ruta: '', sid });
  const otra = await cel.espera((x) => x.t === 'abierta' && x.n === 2, 'la última abierta');
  cel.enviar({ t: 'ver', id: otra.id, cols: 46, rows: 40, pocos: true });
  await cel.espera((x) => x.t === 'hist' && x.id === otra.id && x.m.some((y) => /papaya/i.test(y.s)), 'lo que se habló antes');
  await hasta(cel, /\? for shortcuts|shift\+tab|❯/, 'consola de la última');
  await new Promise((r) => setTimeout(r, 3000));
  cel.enviar({ t: 'texto', id: otra.id, s: 'Sin herramientas: ¿cuál fue la primera multiplicación que te pedí? Responde solo RECUERDO- y su resultado sin separadores.' });
  const recuerda = () => dichos(/RECUERDO-\s*3702/, 'a');
  if (!recuerda()) await cel.espera(recuerda, 'que recuerde lo hablado\n' + visto(cel).slice(-1500), 60000);
  assert.notEqual((await carpeta()).ultima?.sid, sid, 'ofrece continuar una que ya está abierta');
  cel.enviar({ t: 'cerrar', id: otra.id });
  await cel.espera((x) => x.t === 'fin' && x.id === otra.id, 'cierre de la última');
  console.log('✓ continúa la última conversación:', ultima.titulo);
  // Que la de la prueba no quede como la última del usuario.
  await new Promise((r) => setTimeout(r, 1500));
  fs.rmSync(path.join(require('./claude').carpeta(raiz), sid + '.jsonl'), { force: true });
})().then(() => { for (const h of hijos) { h.removeAllListeners('exit'); h.kill(); } process.exit(0); }, fallo);

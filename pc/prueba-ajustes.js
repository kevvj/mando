// Opciones de «Administrador» con un Claude real en modo manual: node pc/prueba-ajustes.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { WebSocket } = require('ws');
const { deHex, canal } = require('../comun/cifrado');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mando-aj-')), raiz = path.resolve(__dirname, '..', '..');
const azar = (n) => crypto.randomBytes(n).toString('hex'), pRele = 20000 + crypto.randomInt(20000), puerto = pRele + 1;
const c = { raiz, rele: `ws://127.0.0.1:${pRele}`, puerto, sala: azar(20), clave: azar(32), local: azar(32) };
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
const env = { ...process.env, MANDO_DIR: dir, MANDO_SIN_WT: '1', MANDO_SIN_ORDENES: '1' }, marca = path.join(dir, 'marca');
const hijos = [];
let registro = '', pantalla = '';
const fin = (e) => { for (const h of hijos) h.kill(); console[e ? 'error' : 'log'](e ? `✗ ${e.message}\n${registro.slice(-800)}\n${pantalla.replace(/\x1b\[[^@-~]*[@-~]/g, '').slice(-1500)}` : '✓ todo'); process.exit(e ? 1 : 0); };
setTimeout(() => fin(new Error('tardó demasiado')), 100e3);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (f, que, ms = 30000) => { const t = Date.now(); for (;;) { const x = await f(); if (x) return x; if (Date.now() - t > ms) throw new Error('no pasó: ' + que); await pausa(100); } };

(async () => {
  // El programa que contesta por ti, solo.
  const pide = (o) => spawnSync(process.execPath, [path.join(__dirname, 'permiso.js')], { env, encoding: 'utf8', input: typeof o === 'string' ? o : JSON.stringify(o) }).stdout;
  const pon = (h) => fs.writeFileSync(path.join(dir, 'sin-permisos.json'), h);
  const bash = { tool_name: 'Bash', tool_input: { command: 'dir' }, cwd: dir };
  assert.equal(pide(bash), '', 'apagado no contesta');
  for (const mal of ['x', '{}', '{"hasta":null}', '{"hasta":"9999999999999"}', JSON.stringify({ hasta: Date.now() - 1 })]) { pon(mal); assert.equal(pide(bash), '', mal); }
  pon('{"hasta":-1}');
  assert.equal(JSON.parse(pide(bash)).hookSpecificOutput.decision.behavior, 'allow');
  for (const o of [{ tool_name: 'AskUserQuestion' }, { tool_name: 'ExitPlanMode' }, 'basura']) assert.equal(pide(o), '');
  fs.rmSync(path.join(dir, 'sin-permisos.json')); fs.rmSync(path.join(dir, 'aprobado-solo.log'));
  console.log('✓ solo aprueba si está activo y vigente, nunca preguntas ni planes');

  hijos.push(spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: pRele, HOST: '127.0.0.1', SALAS: c.sala }, stdio: 'ignore' }));
  const srv = spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env });
  hijos.push(srv);
  srv.stdout.on('data', (d) => { registro += d; }); srv.stderr.on('data', (d) => { registro += d; });
  await hasta(() => /conectado al relé/.test(registro), 'arranque');
  const m = [], sal = crypto.randomBytes(16);
  let k;
  const ws = new WebSocket(`${c.rele}/cel/${c.sala}`);
  const enviar = (o) => ws.send(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o)))));
  ws.on('message', (d, bin) => {
    if (!bin) { if (String(d) === 'pc') ws.send(sal); return; }
    if (!k) { k = canal(deHex(c.clave), new Uint8Array(sal), new Uint8Array(d), false); return enviar({ t: 'puedo' }); }
    m.push(JSON.parse(Buffer.from(k.descifrar(new Uint8Array(d))).toString()));
  });
  const ajuste = (f, que) => hasta(() => { const a = m.findLast((x) => x.t === 'ajustes'); return a && f(a) && a; }, que);
  await ajuste((a) => !a.sinPermisos && !a.apaga, 'estado inicial');

  // Un chat en modo manual, abierto antes de activarlo.
  const w = new WebSocket(`ws://127.0.0.1:${puerto}`, { headers: { 'x-mando': c.local } });
  w.on('message', (x) => { const o = JSON.parse(x); pantalla += o.d || o.data || ''; });
  w.on('open', () => w.send(JSON.stringify({ t: 'nueva', cwd: raiz, args: ['--permission-mode', 'default'], cols: 110, rows: 32 })));
  const chat = () => m.findLast((x) => x.t === 'sesiones')?.lista[0];
  await hasta(() => { enviar({ t: 'sesiones' }); return pausa(400).then(() => chat() && /❯/.test(pantalla)); }, 'chat abierto');
  await pausa(5000);
  const toca = (n) => enviar({ t: 'texto', id: chat().id, s: `Ejecuta exactamente este comando con Bash, sin nada antes: node -e "require('fs').writeFileSync('${(marca + n).replace(/\\/g, '/')}','x')"` });
  toca(1);
  await hasta(() => chat().estado === 'waiting', 'pregunta estando apagado', 40000);
  assert(!fs.existsSync(marca + 1));
  console.log('✓ apagado, pregunta como siempre');
  enviar({ t: 'orden', que: 'detener' });
  await hasta(() => chat().estado === 'idle', 'detener');
  assert(!fs.existsSync(marca + 1));
  console.log('✓ detener corta lo que hace cada chat');

  const t0 = Date.now();
  enviar({ t: 'sin-permisos', horas: 5 });
  await hasta(() => m.some((x) => x.t === 'error'), 'rechazo de otras duraciones');
  enviar({ t: 'sin-permisos', horas: 1 });
  const a = await ajuste((x) => x.sinPermisos, 'activado');
  assert(Math.abs(a.sinPermisos - t0 - 3600e3) < 10e3);
  toca(2);
  await hasta(() => fs.existsSync(marca + 2), 'comando sin preguntar', 40000);
  enviar({ t: 'aprobado' });
  const l = await hasta(() => m.findLast((x) => x.t === 'aprobado'), 'registro');
  assert(l.lista[0].h === 'Bash' && /marca2/.test(l.lista[0].q));
  console.log('✓ activo, no pregunta (también en chats ya abiertos) y queda anotado');

  enviar({ t: 'orden', que: 'apagar' });
  await ajuste((x) => x.apaga > Date.now(), 'apagado pedido');
  enviar({ t: 'orden', que: 'no-apagar' });
  await ajuste((x) => !x.apaga, 'apagado cancelado');
  enviar({ t: 'orden', que: 'bloquear' });
  await hasta(() => /LockWorkStation/.test(registro), 'bloquear');
  assert(/shutdown\.exe \/s \/t 60/.test(registro) && /shutdown\.exe \/a/.test(registro));
  enviar({ t: 'orden', que: 'detener' });
  await ajuste((x) => !x.sinPermisos, 'detener también vuelve a pedir permisos');
  console.log('✓ órdenes del PC (simuladas)');
})().then(() => fin(), fin);

// Permisos de administrador desde el celular, con un ayudante y un celular de mentira: node pc/prueba-admin.js
// La tarea de Windows es de verdad, pero con permisos normales (así no abre la ventana de administrador).
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), net = require('net');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const nacl = require('tweetnacl');
const { hex, deHex, canal } = require('../comun/cifrado');
const { abrir } = require('./admin/ayudante');

const T = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mando adm-'))), dir = path.join(T, 'ayudante');
const azar = () => 20000 + crypto.randomInt(20000), pAdmin = azar(), pRele = azar(), puerto = azar();
const llave = nacl.sign.keyPair(), otra = nacl.sign.keyPair();
const c = { raiz: T, rele: `ws://127.0.0.1:${pRele}`, puerto, sala: 'a'.repeat(40), clave: 'b'.repeat(64), local: 'c'.repeat(64) };
const datos = path.join(T, 'datos'), env = { ...process.env, MANDO_DIR: datos, MANDO_ADMIN: String(pAdmin), MANDO_SIN_WT: '1' };
const firma = (m, k = llave, cmd = m.cmd) => hex(nacl.sign.detached(new Uint8Array(Buffer.from('mando-admin\0' + JSON.stringify([m.nonce, m.cwd, cmd]))), k.secretKey));
const hijos = [];
let falla = 0;

function celular() {
  const m = [], esp = [], sal = crypto.randomBytes(16);
  let k;
  const ws = new WebSocket(`${c.rele}/cel/${c.sala}`);
  const meter = (x) => { m.push(x); for (const e of [...esp]) e(); };
  ws.on('message', (d, bin) => {
    if (!bin) { if (String(d) === 'pc') { k = null; ws.send(sal); } return; }
    if (!k) { k = canal(deHex(c.clave), new Uint8Array(sal), new Uint8Array(d), false); return enviar({ t: 'puedo' }); }
    meter(JSON.parse(Buffer.from(k.descifrar(new Uint8Array(d))).toString()));
  });
  const enviar = (o) => ws.send(k.cifrar(new Uint8Array(Buffer.from(JSON.stringify(o)))));
  const espera = (f, que) => new Promise((ok, mal) => {
    const r = setTimeout(() => mal(new Error('no llegó: ' + que)), 30000);
    const ver = () => { const i = m.findIndex(f); if (i < 0) return; clearTimeout(r); esp.splice(esp.indexOf(ver) >>> 0, 1); ok(m.splice(i, 1)[0]); };
    esp.push(ver);
    ver();
  });
  return { enviar, espera, ws };
}
/** La orden que usa Claude. */
function mando(entrada, cwd = T) {
  const p = spawn(process.execPath, [path.join(__dirname, 'pestana.js'), 'admin'], { env, cwd });
  let txt = '';
  p.stdout.on('data', (d) => { txt += d; }); p.stderr.on('data', (d) => { txt += d; });
  p.stdin.end(entrada);
  return { p, fin: new Promise((ok) => p.on('close', (codigo) => ok({ codigo, txt }))) };
}

(async () => {
  for (const d of [dir, datos]) fs.mkdirSync(d);
  for (const f of ['lanza.ps1', 'corre.ps1']) fs.copyFileSync(path.join(__dirname, 'admin', f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, 'ajustes.json'), JSON.stringify({ celular: hex(llave.publicKey), usuario: `${process.env.USERDOMAIN}\\${process.env.USERNAME}`, nivel: 'Limited' }));
  fs.writeFileSync(path.join(datos, 'config.json'), JSON.stringify(c));
  const ay = abrir({ dir, puerto: pAdmin });
  hijos.push(spawn(process.execPath, [path.join(__dirname, '../rele/servidor.js')], { env: { ...process.env, PORT: pRele, HOST: '127.0.0.1', SALAS: c.sala }, stdio: 'ignore' }));
  let registro = '';
  const srv = spawn(process.execPath, [path.join(__dirname, 'servidor.js')], { env });
  hijos.push(srv);
  await new Promise((ok, mal) => {
    const r = setTimeout(() => mal(new Error('no arrancó: ' + registro)), 30000);
    const ve = (d) => { registro += d; if (/conectado al relé/.test(registro)) { clearTimeout(r); ok(); } };
    srv.stdout.on('data', ve); srv.stderr.on('data', ve);
  });
  try {
    const cel = celular();
    await cel.espera((x) => x.t === 'hola', 'conexión');

    const carpeta = path.join(T, "con espacio y 'ñ'");
    fs.mkdirSync(carpeta);
    const a = mando('"dónde: $((Get-Location).Path)"\r\ncmd /c "echo a^&b"\r\nexit 7\r\n', carpeta);
    let m = await cel.espera((x) => x.t === 'admin', 'pedido');
    assert.strictEqual(m.cmd, '"dónde: $((Get-Location).Path)"\ncmd /c "echo a^&b"\nexit 7');
    cel.enviar({ t: 'admin-si', n: m.n, firma: firma(m, otra) });
    await cel.espera((x) => x.t === 'error' && /no está autorizado/.test(x.msg), 'rechazo de otra llave');
    cel.enviar({ t: 'admin-si', n: m.n, firma: firma(m, llave, 'otra cosa') });
    await cel.espera((x) => x.t === 'error' && /no está autorizado/.test(x.msg), 'rechazo de otro comando');
    console.log('✓ no sirve la firma de otro celular ni la de otro comando');
    cel.enviar({ t: 'admin-si', n: m.n, firma: firma(m) });
    let r = await a.fin;
    assert.strictEqual(r.codigo, 7, r.txt);
    assert(r.txt.includes(`dónde: ${carpeta}`) && r.txt.includes('a&b'), r.txt);
    console.log('✓ aprobado: corre por la tarea de Windows en su carpeta, con tildes, salida y código');

    const b = mando('Write-Output no');
    m = await cel.espera((x) => x.t === 'admin', 'pedido');
    cel.enviar({ t: 'admin-no', n: m.n });
    r = await b.fin;
    assert(r.codigo === 1 && /rechazó/.test(r.txt) && !/^no/m.test(r.txt), r.txt);
    console.log('✓ rechazado: no corre');

    const d = mando('Get-Item no-existe-esto');
    m = await cel.espera((x) => x.t === 'admin', 'pedido');
    cel.enviar({ t: 'admin-si', n: m.n, firma: firma(m) });
    r = await d.fin;
    assert(r.codigo === 1 && /no-existe-esto/.test(r.txt), JSON.stringify(r));
    for (const malo of ['dir \u202e x', 'dir' + ' '.repeat(60) + 'del x', 'a' + '\n'.repeat(9) + 'b']) {
      r = await mando(malo).fin;
      assert(r.codigo === 1 && /esconder/.test(r.txt), r.txt);
    }
    console.log('✓ avisa los errores, y no acepta comandos que escondan algo');

    const e = mando('Write-Output tarde');
    m = await cel.espera((x) => x.t === 'admin', 'pedido');
    e.p.kill();
    await cel.espera((x) => x.t === 'admin-fin' && x.n === m.n, 'que se quite');
    // La misma aprobación no sirve para otro pedido igual.
    const f = net.connect(pAdmin, '127.0.0.1');
    const linea = () => new Promise((ok) => f.once('data', (x) => ok(JSON.parse(x))));
    f.write(JSON.stringify({ t: 'pedir', cmd: m.cmd, cwd: m.cwd }) + '\n'); assert.strictEqual((await linea()).t, 'espera');
    f.write(JSON.stringify({ t: 'aprobar', firma: firma(m) }) + '\n'); assert.strictEqual((await linea()).t, 'firma-mala');
    f.destroy();
    console.log('✓ si se cancela, se quita del celular; una aprobación no se puede reusar');

    const w = new WebSocket(`ws://127.0.0.1:${puerto}`, { headers: { 'x-mando': c.local } });
    w.on('open', () => w.send('{"t":"admin-alta"}'));
    const pub = new Promise((ok) => w.on('message', (x) => ok(JSON.parse(x).pub)));
    await cel.espera((x) => x.t === 'admin-alta', 'autorizar celular');
    cel.enviar({ t: 'admin-alta-si', pub: hex(otra.publicKey) });
    assert.strictEqual(await pub, hex(otra.publicKey));
    console.log('✓ el PC recibe la llave pública al autorizar un celular');
    await cel.espera((x) => x.t === 'admin-alta-fin', 'fin');
    cel.enviar({ t: 'admin-instalar' });
    await cel.espera((x) => x.t === 'admin-alta', 'la ventana abierta desde el celular');
    cel.enviar({ t: 'admin-alta-no' });
    await cel.espera((x) => x.t === 'admin-alta-fin', 'que se cancele');
    console.log('✓ desde el celular se abre la instalación en el PC, y se puede cancelar');
  } catch (e) { falla = 1; console.error('✗', e.stack, registro.slice(-800)); }
  ay.close();
  for (const h of hijos) h.kill();
  await Promise.all(hijos.map((h) => (h.exitCode !== null || h.signalCode ? 0 : new Promise((r) => h.on('close', r)))));
  fs.rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit(falla);
})().catch((e) => { console.error('✗', e.stack); for (const h of hijos) h.kill(); process.exit(1); });

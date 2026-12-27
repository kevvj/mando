// Lo que corre dentro de una pestaña de la consola: muestra una sesión de Mando.
//   mando [opciones de claude]   conversación en esta carpeta, compartida con el celular
//   mando qr [--nueva]           vincular el celular (--nueva desvincula los anteriores)
//   mando estado
//   mando reiniciar              tras cambiar algo de pc/: espera a que nada trabaje y reabre los chats
//   mando carpeta [RUTA]         elegir la carpeta que muestra el celular (sin ruta, se abre una ventana)
//   mando unirse INVITACION      usar el servidor de quien te invitó
//   mando invitar [--nueva]      solo el dueño del servidor: crea el instalador para los amigos (--nueva anula la anterior)
//   mando admin instalar|quitar  aprobar cosas de administrador desde el celular
//   mando enviar RUTA...         manda archivos al celular, al chat donde se corre (lo usa Claude)
//   mando admin                  pide permiso para lo que llegue por la entrada (lo usa Claude)
//   mando credenciales           el usuario pone correo y contraseña en el celular y se escriben en el campo (lo usa Claude)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const vigente = require('./version').vigente();
if (vigente !== fs.realpathSync.native(__dirname)) return require(path.join(vigente, 'pestana.js')); // hay una versión más nueva
const { WebSocket } = require('ws');
const cfg = require('./config');

const conf = cfg.leer();
const [orden, ...resto] = process.argv.slice(2);
const out = process.stdout, inp = process.stdin;

const conectar = () => new WebSocket(`ws://127.0.0.1:${conf.puerto}`, { headers: { 'x-mando': conf.local } });
// Devuelve la consola a la normalidad: ratón, pegado, foco, cursor, pantalla alterna.
const NORMAL = '\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[?1049l\x1b[?25h\x1b[0m';
const salir = (msg, c = 0) => {
  if (inp.isTTY) inp.setRawMode(false);
  if (out.isTTY) out.write(NORMAL);
  if (msg) console.log(msg);
  process.exit(c);
};

async function qr() {
  if (resto.includes('--nueva')) { conf.clave = cfg.azar(32); cfg.guardar(conf); }
  const url = `mando://v?r=${encodeURIComponent(conf.rele)}&s=${conf.sala}&k=${conf.clave}`;
  console.log(await require('qrcode').toString(url, { type: 'terminal', small: true, errorCorrectionLevel: 'L' }));
  console.log('Escanéalo desde la app Mando. No lo compartas: da control de este PC.');
  const ws = conectar();
  ws.on('open', () => ws.send('{"t":"recargar"}'));
  ws.on('message', () => process.exit());
  ws.on('error', () => salir('Aviso: Mando no está corriendo en este PC.', 1));
}

function estado() {
  const ws = conectar();
  ws.on('open', () => ws.send('{"t":"estado"}'));
  ws.on('message', (d) => { const m = JSON.parse(d); console.log(`Relé: ${m.rele ? 'conectado' : 'sin conexión'} · celulares: ${m.celulares} · consolas: ${m.sesiones} · versión: ${m.version}${m.pendiente ? ' · reinicio pendiente' : ''}`); process.exit(); });
  ws.on('error', () => salir('Mando no está corriendo.', 1));
}

function reiniciar() {
  const ws = conectar();
  ws.on('open', () => ws.send('{"t":"reiniciar"}'));
  ws.on('message', () => { console.log('Se reinicia cuando ningún chat esté trabajando. Los chats se reabren solos.'); process.exit(); });
  ws.on('error', () => salir('Mando no está corriendo.', 1));
}

function carpeta() {
  let r = resto.join(' ');
  if (!r) {
    const ventana = `Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{TopMost = $true}
$d = New-Object Windows.Forms.FolderBrowserDialog -Property @{Description = 'Elige la carpeta de tus proyectos'; SelectedPath = $env:MANDO_CARPETA}
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if ($d.ShowDialog($f) -eq 'OK') { [Console]::Write($d.SelectedPath) }`;
    // Sin windowsHide: también escondería la ventana de elegir.
    r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-Command', ventana], { encoding: 'utf8', env: { ...process.env, PSModulePath: '', MANDO_CARPETA: conf.raiz } }).stdout;
    if (!r) return console.log(`Sin cambios: ${conf.raiz}`);
  }
  r = path.resolve(r);
  if (!fs.existsSync(r) || !fs.statSync(r).isDirectory()) salir(`No existe la carpeta ${r}`, 1);
  conf.raiz = r;
  cfg.guardar(conf);
  console.log(`Carpeta: ${r}\nSi Mando ya está abierto, aplica el cambio con: mando reiniciar`);
}

function unirse() {
  const i = (resto[0] || '').trim();
  if (!/^wss?:\/\/[^/\s]+\/i\/[0-9a-f]{32}$/.test(i)) salir('Esa invitación no es válida. Pídesela otra vez a quien administra el servidor.', 1);
  conf.rele = i;
  cfg.guardar(conf);
  console.log('Invitación guardada.');
  const ws = conectar();
  ws.on('open', () => ws.send('{"t":"recargar"}'));
  ws.on('message', () => process.exit());
  ws.on('error', () => process.exit()); // aún no está abierto: la usará al arrancar
}

function invitar() {
  try {
    const { invitar: pedir, archivo } = require('./invitar');
    const txt = archivo(pedir(resto.includes('--nueva')));
    const escritorio = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"], { encoding: 'utf8', windowsHide: true }).stdout.trim();
    const f = path.join(escritorio, 'Instalar Mando.cmd');
    fs.writeFileSync(f, txt);
    console.log(`Mándales este archivo a tus amigos (sirve para todos, no lo publiques):\n${f}`);
  } catch (e) { salir(e.message, 1); }
}

function enviar() {
  if (!process.env.MANDO_ID) salir('Solo sirve dentro de un chat de Mando.', 1);
  if (!resto.length) salir('Uso: mando enviar RUTA [OTRA RUTA]', 1);
  let mal = 0;
  for (const r of resto) {
    try { const { id, nombre } = require('./enviar').guardar(r); console.log(`Enviado al celular: ${nombre} [mando-enviado ${id}]`); } catch (e) { mal = 1; console.log(e.message); }
  }
  process.exit(mal);
}

function admin() {
  const elevar = (args) => spawnSync('powershell.exe', ['-NoProfile', '-Command', "$ErrorActionPreference = 'Stop'; try { Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList $env:MANDO_ARGS } catch { exit 1 }"], {
    stdio: 'inherit', env: { ...process.env, PSModulePath: '', MANDO_ARGS: `-NoProfile -ExecutionPolicy Bypass -File "${path.join(__dirname, 'admin', 'instalar-admin.ps1')}" ${args}` },
  }).status === 0;
  const que = resto.join(' ').trim();
  if (que === 'quitar') return elevar('-Quitar') ? undefined : salir('No se quitó: falta aceptar el permiso de administrador.', 1);
  const ws = conectar();
  ws.on('error', () => salir('Mando no está corriendo.', 1));
  ws.on('close', () => salir('Mando se cerró.', 1));
  if (que === 'instalar') {
    console.log('Abre Mando en tu celular (actualizado) y sigue los pasos ahí.');
    ws.on('open', () => ws.send('{"t":"admin-alta"}'));
    ws.on('message', (d) => {
      const { pub } = JSON.parse(d);
      if (!pub) salir('Cancelado: no se creó la clave en el celular.', 1);
      console.log('Ahora acepta el permiso de administrador en este PC y compara el código.');
      if (!elevar(`-Celular ${pub} -Usuario "${process.env.USERDOMAIN}\\${process.env.USERNAME}" -Node "${process.execPath}"`)) salir('No se instaló: falta aceptar el permiso de administrador.', 1);
      const h = require('net').connect(require('./admin').PUERTO, '127.0.0.1', () => h.write('{"t":"saluda"}\n'));
      h.on('data', (x) => (JSON.parse(x).celular === pub ? salir('Listo. Los chats que abras desde ahora pueden pedirte permiso en el celular.') : salir('No se cambió: sigue autorizado el celular anterior.', 1)));
      h.on('error', () => salir('No se instaló.', 1));
    });
    return;
  }
  const cmd = que || (inp.isTTY ? '' : fs.readFileSync(0, 'utf8'));
  if (!cmd.trim()) salir('Uso: mando admin instalar | quitar, o el comando por la entrada.', 1);
  ws.on('open', () => ws.send(JSON.stringify({ t: 'admin', cmd, cwd: process.cwd(), id: process.env.MANDO_ID })));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'error' || m.error) salir(m.msg || m.error, 1);
    out.write(m.salida || '', () => process.exit(m.codigo));
  });
}

function credenciales() {
  const i = resto.indexOf('--ventana'), ventana = i < 0 ? undefined : resto.splice(i, 2)[1], [que, a, b = 'correo,clave'] = resto;
  if (!['pedir', 'escribir'].includes(que) || !a) salir("Uso: mando credenciales pedir 'SITIO' correo,clave | escribir correo|clave|codigo  [--ventana 'TÍTULO']", 1);
  const ws = conectar();
  ws.on('error', () => salir('Mando no está corriendo.', 1));
  ws.on('close', () => salir('Mando se cerró.', 1));
  ws.on('open', () => ws.send(JSON.stringify({ t: 'cred', que, id: process.env.MANDO_ID, ventana, ...(que === 'pedir' ? { sitio: a, campos: b.split(',') } : { campo: a }) })));
  ws.on('message', (d) => { const m = JSON.parse(d); salir(m.ok || m.error || m.msg, m.ok ? 0 : 1); });
}

function ver(primero) {
  let ws, id = primero.id, espera = 0, hasta = 0; // espera: Mando se está reiniciando y esta pestaña vuelve sola a su chat
  const tam = () => ({ cols: out.columns || 110, rows: out.rows || 32 });
  const enviar = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
  const unir = () => {
    ws = conectar();
    ws.on('open', () => { enviar({ ...(espera ? { t: 'ver', id } : primero), ...tam() }); espera = 0; });
    ws.on('message', (d) => {
      const m = JSON.parse(d);
      if (m.t === 'reinicio' && id) {
        espera = 1; hasta = Date.now() + 3 * 60e3;
        out.write(NORMAL + '\r\n\x1b[2mMando se está actualizando. Este chat vuelve en unos segundos…\x1b[0m');
      } else if (espera) return; // lo último del que se está cerrando
      else if (m.t === 'd') out.write(m.d);
      else if (m.t === 'pantalla') { id = m.id; out.write('\x1b[?1049l\x1b[0m\x1b[H\x1b[2J\x1b[3J' + m.data); }
      else if (m.t === 'fin') salir();
      else if (m.t === 'error') salir(m.msg, 1);
    });
    ws.on('error', () => { if (!espera) salir('Mando no está corriendo en este PC. Ábrelo con pc\\Mando.vbs', 1); });
    ws.on('close', () => {
      if (espera && Date.now() < hasta) return setTimeout(unir, 500);
      salir('Mando se cerró. La conversación sigue guardada: claude --resume', 1);
    });
  };
  if (inp.isTTY) inp.setRawMode(true);
  inp.setEncoding('utf8');
  inp.on('data', (d) => { if (!espera) enviar({ t: 'in', d }); else if (d === '\x03' || d === '\x1b[99;5u') salir(); });
  out.on('resize', () => enviar({ t: 'tam', ...tam() }));
  unir();
}

if (orden === 'qr') qr();
else if (orden === 'estado') estado();
else if (orden === 'reiniciar') reiniciar();
else if (orden === 'carpeta') carpeta();
else if (orden === 'unirse') unirse();
else if (orden === 'invitar') invitar();
else if (orden === 'admin') admin();
else if (orden === 'enviar') enviar();
else if (orden === 'credenciales') credenciales();
else if (orden === 'ver') ver({ t: 'ver', id: resto[0] });
else ver({ t: 'nueva', cwd: process.cwd(), args: process.argv.slice(2) });

// Permisos de administrador aprobados desde el celular. Este programa solo lleva y trae: quien comprueba la firma es admin/ayudante.js.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const PUERTO = Number(process.env.MANDO_ADMIN) || 47616;
const instalado = () => !!process.env.MANDO_ADMIN || fs.existsSync(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Mando Admin', 'ayudante.js'));
const pedidos = new Map(); // n -> { n, id, cmd, cwd, titulo, nonce, vence, s }
let sig = 0, alta = null;

const para = (p) => ({ t: 'admin', n: p.n, cmd: p.cmd, cwd: p.cwd, titulo: p.titulo, nonce: p.nonce, vence: p.vence });
const espera = (id) => [...pedidos.values()].some((p) => p.id === id);

/** Una orden que pide permiso. difunde: a los celulares; cambio: para que salga «Te necesita». Devuelve cómo cancelarla. */
function pedir({ cmd, cwd, id, titulo }, responder, difunde, cambio) {
  const p = { n: ++sig, id, cmd: String(cmd).replace(/\r\n?/g, '\n').trim(), cwd, titulo };
  let hecho = false, resto = '';
  const fin = (r) => {
    if (hecho) return;
    hecho = true;
    pedidos.delete(p.n);
    clearTimeout(p.reloj);
    p.s.destroy();
    difunde({ t: 'admin-fin', n: p.n });
    cambio();
    responder(r);
  };
  p.fin = fin;
  const llega = (m) => {
    if (m.t === 'espera') {
      p.nonce = m.nonce; p.vence = m.vence;
      p.reloj = setTimeout(() => fin({ error: 'Nadie lo aprobó en una hora.' }), m.vence - Date.now());
      pedidos.set(p.n, p);
      difunde(para(p));
      cambio();
    } else if (m.t === 'corre') {
      pedidos.delete(p.n);
      clearTimeout(p.reloj);
      difunde({ t: 'admin-fin', n: p.n });
      cambio();
    } else if (m.t === 'firma-mala') p.cel?.enviar({ t: 'error', msg: 'Este celular no está autorizado para aprobar. En el PC: mando admin instalar' });
    else if (m.t === 'vencio') fin({ error: 'La solicitud venció.' });
    else if (m.t === 'no') fin({ error: m.msg });
    else if (m.t === 'fin') fin({ codigo: m.codigo, salida: m.salida });
  };
  p.s = net.connect(PUERTO, '127.0.0.1', () => p.s.write(JSON.stringify({ t: 'pedir', cmd: p.cmd, cwd }) + '\n'));
  p.s.setEncoding('utf8');
  p.s.on('data', (d) => {
    resto += d;
    const l = resto.split('\n');
    resto = l.pop();
    for (const x of l) llega(JSON.parse(x));
  });
  p.s.on('error', () => fin({ error: 'El ayudante de administrador no está instalado o no responde. En el PC: mando admin instalar' }));
  p.s.on('close', () => fin({ error: 'El ayudante de administrador se cerró.' }));
  return () => fin({ error: 'Cancelado' });
}

/** Autorizar un celular: él crea su llave y manda solo la parte pública. */
function pedirAlta(responder, difunde) {
  alta?.(null);
  const mia = (pub) => {
    if (alta !== mia) return;
    alta = null;
    clearTimeout(reloj);
    difunde({ t: 'admin-alta-fin' });
    responder(pub);
  };
  const reloj = setTimeout(() => mia(null), 10 * 60e3);
  alta = mia;
  difunde({ t: 'admin-alta' });
  return () => mia(null);
}

/** Pedido desde el celular: abre en el PC la instalación. Instalar sigue necesitando que alguien acepte ahí la ventana de Windows. */
function ventana() {
  const orden = `"${process.execPath}" "${path.join(__dirname, 'pestana.js')}" admin instalar & timeout /t 8`;
  spawn(process.env.ComSpec || 'cmd.exe', [`/d /s /c "start "Mando" cmd /d /s /c "${orden}""`], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' }).on('error', () => {});
}

function delCelular(cel, m) {
  if (m.t === 'puedo') {
    cel.admin = true;
    for (const p of pedidos.values()) cel.enviar(para(p));
    if (alta) cel.enviar({ t: 'admin-alta' });
  } else if (m.t === 'admin-alta-si') {
    if (/^[0-9a-f]{64}$/.test(m.pub)) alta?.(m.pub);
  } else if (m.t === 'admin-alta-no') alta?.(null);
  else {
    const p = pedidos.get(m.n);
    if (!p) return;
    if (m.t === 'admin-no') p.fin({ error: 'Se rechazó desde el celular. No insistas ni busques otra forma de hacerlo.' });
    else if (/^[0-9a-f]{128}$/.test(m.firma)) {
      p.cel = cel;
      p.s.write(JSON.stringify({ t: 'aprobar', firma: m.firma }) + '\n');
    }
  }
}

/** Lo que se le explica a Claude en cada chat. */
const aviso = () => `Para algo que requiera permisos de administrador de Windows no uses -Verb RunAs, sudo ni nada que abra la ventana de administrador: el usuario suele estar lejos del PC, con el celular. Usa la herramienta Bash en segundo plano (la respuesta puede tardar hasta una hora) así:
node '${path.join(__dirname, 'pestana.js').replace(/\\/g, '/')}' admin <<'FIN'
COMANDOS DE POWERSHELL
FIN
Al usuario le sale el texto exacto en el celular y solo se ejecuta si lo aprueba; la salida vuelve por ahí. Antes explica en una frase para qué es. Pide lo mínimo, legible y completo (sin descargar ni llamar a otros archivos para lo que se puede escribir ahí). Si lo rechaza, no insistas ni busques otro camino.`;

module.exports = { instalado, espera, pedir, pedirAlta, ventana, delCelular, aviso, PUERTO };

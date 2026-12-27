// Sin cargador y sin uso, suspende el PC para no gastar batería; al conectar el cargador se despierta solo (suspender.ps1).
// Solo si config.json dice "suspender": MINUTOS. Suspendido, el celular no se puede conectar.
const path = require('path');
const { spawn, execFile } = require('child_process');
const { enPausa } = require('./energia');

const TRABAJA = ['busy', 'shell'];
const BAJA = 20; // % en el que ya no espera a que los chats terminen: en pausa se conservan, hibernado o apagado no vuelve solo
const RATO = 120e3; // recién despierto o recién tocado no se suspende
const SALTO = 95e3; // si pasó más que esto entre dos miradas, el PC estaba dormido

/** Dice si toca suspender. `e` guarda lo que hay que recordar de una vez a otra. */
function decidir(e, { ya, cargador, quieto, bateria, trabaja, pausa }, minutos) {
  if (cargador || pausa || !e.antes || ya - e.antes > SALTO) e.desde = e.despierto = ya;
  if (trabaja) e.desde = ya;
  e.antes = ya;
  if (cargador || pausa) return false;
  const espera = minutos * 60e3;
  const toca = (ya - e.desde >= espera && quieto >= espera) || (bateria <= BAJA && quieto >= RATO && ya - e.despierto >= RATO);
  if (toca) e.desde = e.despierto = ya;
  return toca;
}

const args = (modo, ...mas) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'suspender.ps1'), '-Modo', modo, ...mas];
const opciones = { windowsHide: true, env: { ...process.env, PSModulePath: '' } };
const correr = (modo, ...mas) => new Promise((ok, mal) => execFile('powershell.exe', args(modo, ...mas), { ...opciones, timeout: 60000 }, (e, out) => (e ? mal(e) : ok(String(out).trim()))));

/** Llama a f con cada lectura; si el que mira se cae, vuelve a abrirlo. */
function mirar(f, log, cada = 30) {
  const p = spawn('powershell.exe', args('mirar', '-Padre', String(process.pid), '-Cada', String(cada)), { ...opciones, stdio: ['ignore', 'pipe', 'ignore'] });
  let resto = '';
  p.stdout.on('data', (b) => {
    const l = (resto + b).split(/\r?\n/);
    resto = l.pop();
    for (const x of l) { const m = /^([01]) (\d+) (\d+)$/.exec(x); if (m) f({ cargador: m[1] === '1', quieto: m[2] * 1000, bateria: +m[3] }); }
  });
  p.on('error', (e) => log('suspender:', e.message));
  p.on('close', () => setTimeout(() => mirar(f, log, cada), 60e3).unref());
}

function vigilar(activas, minutos, log) {
  const e = {};
  correr('tarea').then((t) => log('suspender:', t), (x) => log('suspender: sin tarea para despertar:', x.message));
  mirar(async (l) => {
    try {
      const trabaja = [...(await activas()).values()].some((x) => TRABAJA.includes(x.estado));
      if (!decidir(e, { ...l, ya: Date.now(), trabaja, pausa: enPausa() }, minutos)) return;
      log('suspender: sin cargador, batería en', l.bateria + ' %');
      correr('dormir').catch(() => {}); // se congela con el PC: al despertar puede decir que tardó demasiado
    } catch (x) { log('suspender:', x.message); }
  }, log);
}
module.exports = { vigilar, decidir, mirar, correr };

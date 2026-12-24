// Las opciones de «Administrador» de la app: no pedir permisos y órdenes para el PC. La huella o la clave las pide el celular.
const fs = require('fs');
const { execFile } = require('child_process');
const permiso = require('./permiso');

const SIN_PERMISOS = [0, 1, 8, -1]; // horas: apagado, 1, 8 o sin límite
let apaga = 0; // hora en que se apaga el PC, si se pidió

const estado = () => ({ t: 'ajustes', sinPermisos: permiso.hasta(), apaga: apaga > Date.now() ? apaga : 0 });
const windows = (exe, args) => new Promise((ok, mal) => {
  if (process.env.MANDO_SIN_ORDENES) { console.log('orden', exe, args.join(' ')); return ok(); } // pruebas
  execFile(exe, args, { windowsHide: true }, (e) => (e ? mal(new Error('Windows no dejó hacerlo')) : ok()));
});

function ponerSinPermisos(horas) {
  if (!SIN_PERMISOS.includes(horas)) throw new Error('Opción inválida');
  if (!horas) return fs.rmSync(permiso.ARCHIVO, { force: true });
  fs.writeFileSync(permiso.ARCHIVO, JSON.stringify({ hasta: horas < 0 ? -1 : Date.now() + horas * 3600e3 }));
}

/** Lo último que se aprobó solo, de lo más nuevo a lo más viejo. */
function aprobado() {
  try {
    const l = fs.readFileSync(permiso.REGISTRO, 'utf8').trim().split('\n');
    if (l.length > 2000) fs.writeFileSync(permiso.REGISTRO, l.slice(-500).join('\n') + '\n');
    return l.slice(-60).reverse().flatMap((x) => { try { return [JSON.parse(x)]; } catch { return []; } });
  } catch { return []; }
}

async function orden(que, { detener, reiniciar }) {
  if (que === 'bloquear') return windows('rundll32.exe', ['user32.dll,LockWorkStation']);
  if (que === 'apagar') { await windows('shutdown.exe', ['/s', '/t', '60', '/c', 'Apagado desde Mando']); apaga = Date.now() + 60e3; return; }
  if (que === 'no-apagar') { await windows('shutdown.exe', ['/a']); apaga = 0; return; }
  if (que === 'detener') { ponerSinPermisos(0); return detener(); }
  if (que === 'reiniciar') return void reiniciar(true);
  throw new Error('Opción inválida');
}

module.exports = { estado, ponerSinPermisos, aprobado, orden };

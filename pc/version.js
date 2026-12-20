// Qué versión del programa corre. Las que se bajan solas van en %LOCALAPPDATA%\Mando\versiones; la instalada queda de respaldo.
const fs = require('fs');
const path = require('path');
const { DIR } = require('./config');

const ARCHIVO = path.join(DIR, 'version.json'); // { actual, anterior, probada, fallos, visto, malas }
const VERSIONES = path.join(DIR, 'versiones');
/** En el PC donde se programa Mando corre el repo mismo. */
const esRepo = fs.existsSync(path.join(__dirname, '..', '.git'));
const real = (d) => { try { return fs.realpathSync.native(d); } catch { return ''; } };
const leer = () => { try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')); } catch { return {}; } };
function guardar(v) {
  fs.writeFileSync(ARCHIVO + '.tmp', JSON.stringify(v));
  fs.renameSync(ARCHIVO + '.tmp', ARCHIVO);
}

/** La carpeta pc/ que hay que usar. */
function vigente() {
  const { actual } = esRepo ? {} : leer(), d = actual && path.join(VERSIONES, actual, 'pc');
  return d && fs.existsSync(path.join(d, 'servidor.js')) ? real(d) : real(__dirname);
}

/** Al arrancar: si la versión nueva no aguantó un minuto tres veces seguidas, se vuelve a la anterior. */
function arrancar() {
  const v = esRepo ? {} : leer();
  if (v.actual && !v.probada) {
    if ((v.fallos || 0) >= 3) guardar({ ...v, malas: [...(v.malas || []), v.actual], actual: v.anterior || null, anterior: null, probada: true, fallos: 0 });
    else {
      guardar({ ...v, fallos: (v.fallos || 0) + 1 });
      process.on('exit', (c) => { if (c === 0) guardar({ ...leer(), fallos: v.fallos || 0 }); }); // ya había otro Mando abierto: no es un fallo
    }
  }
  return vigente();
}

function confirmar() {
  const v = leer();
  if (esRepo || !v.actual || v.probada || real(path.join(VERSIONES, v.actual, 'pc')) !== real(__dirname)) return;
  guardar({ ...v, probada: true, fallos: 0 });
  for (const d of fs.readdirSync(VERSIONES)) if (d !== v.actual && d !== v.anterior) fs.rm(path.join(VERSIONES, d), { recursive: true, force: true }, () => {});
}
module.exports = { VERSIONES, esRepo, leer, guardar, vigente, arrancar, confirmar };

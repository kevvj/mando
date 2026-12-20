// Barra de estado de los chats de Mando: anota los límites de uso para el celular y muestra la barra de siempre.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DIR } = require('./config');

const ARCHIVO = path.join(DIR, 'uso.json');
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

/** Cada chat informa lo último que supo: vale el período más nuevo y, dentro de él, el porcentaje mayor. */
function mejor(a, b) {
  if (!b || b.used_percentage == null) return a;
  if (!a || (b.resets_at || 0) > (a.resets_at || 0) + 60) return b;
  return Math.abs((b.resets_at || 0) - (a.resets_at || 0)) <= 60 && b.used_percentage > a.used_percentage ? b : a;
}

if (require.main === module) {
  const entrada = fs.readFileSync(0, 'utf8');
  try {
    const n = JSON.parse(entrada).rate_limits;
    if (n) {
      const a = leer(ARCHIVO), r = { cinco: mejor(a.cinco, n.five_hour), semana: mejor(a.semana, n.seven_day) };
      if (JSON.stringify(r) !== JSON.stringify(a)) {
        const t = `${ARCHIVO}.${process.pid}`;
        fs.writeFileSync(t, JSON.stringify(r));
        fs.renameSync(t, ARCHIVO);
      }
    }
  } catch {}
  const orden = leer(path.join(os.homedir(), '.claude', 'settings.json')).statusLine?.command;
  if (orden) process.stdout.write(spawnSync(orden, { shell: true, input: entrada, windowsHide: true, encoding: 'utf8' }).stdout || '');
}
module.exports = { ARCHIVO, leer };

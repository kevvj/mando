// «No pedir permisos» (se activa en la app, en Administrador): Claude Code corre esto cada vez que va a pedir aprobación.
// Si está activo contesta que sí y lo anota. Ante cualquier duda no contesta nada, y Claude pregunta como siempre.
const fs = require('fs');
const path = require('path');
const { DIR } = require('./config');

const ARCHIVO = path.join(DIR, 'sin-permisos.json');
const REGISTRO = path.join(DIR, 'aprobado-solo.log');
const DECIDE = ['AskUserQuestion', 'ExitPlanMode']; // esto siempre lo decide el usuario

/** Hasta cuándo está activo: 0 apagado, -1 sin límite, o la hora (ms). */
function hasta() {
  try {
    const h = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')).hasta;
    return h === -1 || (Number.isFinite(h) && h > Date.now()) ? h : 0;
  } catch { return 0; }
}

if (require.main === module) {
  try {
    const d = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (hasta() && d.tool_name && !DECIDE.includes(d.tool_name)) {
      const i = d.tool_input || {}, que = String(i.command || i.file_path || i.url || JSON.stringify(i)).replace(/\s+/g, ' ').slice(0, 300);
      fs.appendFileSync(REGISTRO, JSON.stringify({ c: Date.now(), d: path.basename(String(d.cwd || '')), h: d.tool_name, q: que }) + '\n');
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }));
    }
  } catch {}
}
module.exports = { ARCHIVO, REGISTRO, hasta };

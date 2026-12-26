// Los PC que ya tenían Mando lo abrían desde la carpeta Inicio: al actualizarse pasan a la tarea, que no espera a los demás programas.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ACCESO = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Mando.lnk');

function pasar(log, acceso = ACCESO, tarea = 'Mando') {
  if (!fs.existsSync(acceso)) return Promise.resolve();
  return new Promise((ok) => execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'inicio.ps1'), '-Acceso', acceso, '-Tarea', tarea],
    { windowsHide: true, timeout: 60000, env: { ...process.env, PSModulePath: '' } }, (e, out) => { log('inicio:', String(out).trim() || e?.message || 'sin cambios'); ok(); }));
}
module.exports = { pasar };
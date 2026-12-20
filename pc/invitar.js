// Solo para quien administra el relé: una invitación que sirve para todos sus amigos.
// La conexión al servidor va en config.json (no en el repo): "ssh": ["-i", "llave", "usuario@servidor"].
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const cfg = require('./config');

// Guarda la invitación en ~/mando/.env y la aplica. Uso: sh -s CODIGO
const REMOTO = `set -e
cd ~/mando
cp -p .env .env.antes
{ grep -v '^INVITACION=' .env.antes || true; echo "INVITACION=$1"; } > .env
docker compose -p mando up -d >/dev/null 2>&1 || { cp -p .env.antes .env; echo 'no se pudo aplicar; quedó como estaba' >&2; exit 1; }
`;

/** Un solo archivo con todo: doble clic y queda instalado. Lleva la invitación dentro, por eso no está en el repo. */
function archivo(invitacion, zip = 'https://github.com/kevvj/mando/archive/refs/heads/main.zip') {
  const ps = fs.readFileSync(path.join(__dirname, 'amigo.ps1'), 'utf8').replace('__INVITACION__', invitacion).replace('__ZIP__', zip);
  return `@echo off
chcp 65001 >nul
title Instalar Mando
set "YO=%~f0"
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ((Get-Content -LiteralPath $env:YO -Raw -Encoding UTF8) -split '#{5}PS')[-1]"
pause
exit /b
#####PS
${ps}`.replace(/\r?\n/g, '\r\n');
}

/** La invitación de siempre, o una nueva (la anterior deja de servir). */
function invitar(nueva) {
  const conf = cfg.leer();
  if (!conf.ssh) throw new Error('Este PC no administra el servidor (falta "ssh" en config.json).');
  if (nueva || !conf.invitacion) {
    const codigo = cfg.azar(16);
    const r = spawnSync('ssh', [...conf.ssh, 'sh', '-s', codigo], { input: REMOTO, encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`No se pudo: ${(r.stderr || r.error?.message || '').trim()}`);
    conf.invitacion = codigo;
    cfg.guardar(conf);
  }
  return `${conf.rele}/i/${conf.invitacion}`;
}
module.exports = { invitar, archivo, REMOTO };

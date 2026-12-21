// Datos privados de este PC, fuera del repo: %LOCALAPPDATA%\Mando\config.json
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = process.env.MANDO_DIR || path.join(process.env.LOCALAPPDATA, 'Mando');
const ARCHIVO = path.join(DIR, 'config.json');
const azar = (n) => crypto.randomBytes(n).toString('hex');

function guardar(c) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(ARCHIVO, JSON.stringify(c, null, 2));
}

function leer() {
  let c = {};
  if (fs.existsSync(ARCHIVO)) c = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
  const completo = {
    raiz: path.resolve(__dirname, '..', '..'),
    rele: '', // la dirección del relé llega con la invitación (mando unirse), no va en el repo
    puerto: 47615,
    sala: azar(20), // identifica a este PC en el relé
    clave: azar(32), // cifra todo; solo viaja en el QR
    local: azar(32), // para las pestañas de este PC
    ...c,
  };
  if (Object.keys(completo).some((k) => !(k in c))) guardar(completo);
  return completo;
}

module.exports = { DIR, leer, guardar, azar };

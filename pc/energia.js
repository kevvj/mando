// En batería: el PC a toda velocidad mientras algún Claude trabaja, y en ahorro cuando no hay ninguno.
// Solo si config.json dice "energia": true (cambia el plan de energía de Windows). Enchufado no cambia nada.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

/** Mientras exista este archivo no se ahorra nada: ni baja la velocidad ni se suspende (para jugar, por ejemplo). Vale al instante. */
const PAUSA = path.join(process.env.MANDO_DIR || path.join(process.env.LOCALAPPDATA || '', 'Mando'), 'sin-ahorro');
const enPausa = () => fs.existsSync(PAUSA);

const AJUSTES = [ // [grupo, ajuste, trabajando, quieto]
  ['SUB_PROCESSOR', 'PERFBOOSTMODE', 2, 0], // turbo
  ['SUB_PROCESSOR', 'PERFEPP', 25, 80], // 0 rápido, 100 ahorro
  ['SUB_ENERGYSAVER', 'ESBATTTHRESHOLD', 0, 100], // ahorro de batería de Windows por debajo de este %
];
const ESPERA = 60e3; // entre un mensaje y otro no se anda cambiando
const TRABAJA = ['busy', 'shell'];

const powercfg = (args) => new Promise((ok, mal) => execFile('powercfg.exe', args, { windowsHide: true, timeout: 15000 }, (e) => (e ? mal(e) : ok())));

function vigilar(activas, log, { correr = powercfg, espera = ESPERA, cada = 3000, pausa = enPausa } = {}) {
  let puesto = null, ultimo = 0, ocupado = false;
  const mirar = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      const ya = Date.now();
      const trabaja = pausa() || [...(await activas()).values()].some((x) => TRABAJA.includes(x.estado));
      if (trabaja) ultimo = ya;
      const pleno = trabaja || ya - ultimo < espera;
      if (pleno === puesto) return;
      for (const [g, a, si, no] of AJUSTES) await correr(['/setdcvalueindex', 'SCHEME_CURRENT', g, a, String(pleno ? si : no)]);
      await correr(['/setactive', 'SCHEME_CURRENT']);
      puesto = pleno;
      log('energía:', pleno ? 'a toda velocidad' : 'ahorro');
    } catch (e) { log('energía:', e.message); } finally { ocupado = false; }
  };
  mirar();
  return setInterval(mirar, cada);
}
module.exports = { vigilar, AJUSTES, enPausa };

// node pc/prueba-energia.js: cuándo pasa de ahorro a toda velocidad (sin tocar Windows).
const assert = require('assert');
const { vigilar } = require('./energia');
const pausar = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let estados = [], falla = false, pausa = false;
  const l = [], hechos = () => l.splice(0).filter((x) => /ESBATT/.test(x)).map((x) => x.split(' ').at(-1)).join();
  const r = vigilar(async () => new Map(estados.map((estado, i) => [i, { estado }])), () => {}, {
    espera: 300, cada: 20, pausa: () => pausa, correr: async (a) => { if (falla) throw new Error('no'); l.push(a.join(' ')); },
  });
  await pausar(80); assert.equal(l.at(-1), '/setactive SCHEME_CURRENT'); assert.equal(hechos(), '100', 'quieto: ahorro, una sola vez');
  estados = ['idle', 'waiting']; await pausar(80); assert.equal(hechos(), '');
  estados = ['idle', 'busy']; await pausar(80); assert.equal(hechos(), '0', 'trabajando: enseguida');
  estados = ['idle']; await pausar(100); assert.equal(hechos(), '', 'espera antes de volver');
  estados = ['shell']; await pausar(350); assert.equal(hechos(), '', 'en segundo plano también cuenta');
  estados = []; await pausar(450); assert.equal(hechos(), '100');
  pausa = true; await pausar(80); assert.equal(hechos(), '0', 'en pausa: sin ahorro'); pausa = false; await pausar(450); assert.equal(hechos(), '100');
  falla = true; estados = ['busy']; await pausar(80); falla = false; await pausar(80); assert.equal(hechos(), '0', 'si falla, reintenta');
  clearInterval(r);
  console.log('✓ a toda velocidad solo mientras un chat trabaja');
})().catch((e) => { console.error(e); process.exit(1); });

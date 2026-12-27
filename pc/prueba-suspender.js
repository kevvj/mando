// node pc/prueba-suspender.js: cuándo toca suspender (sin suspender nada).
const assert = require('assert');
const { decidir } = require('./suspender');
const MIN = 60e3;
/** Una mirada cada 30 s durante esos minutos; devuelve en qué minutos se suspendió. */
function correr(e, desde, minutos, f) {
  const r = [];
  for (let t = 0; t <= minutos * MIN; t += 30e3) {
    const l = { ya: desde + t, cargador: false, quieto: 60 * MIN, bateria: 80, trabaja: false, ...f(t / MIN) };
    if (decidir(e, l, 10)) r.push(t / MIN);
  }
  return r;
}
const casos = [
  ['a los 10 min sin cargador', 15, () => ({}), [10]],
  ['con cargador, nunca', 60, () => ({ cargador: true, bateria: 5 }), []],
  ['cuenta desde que se desconecta', 20, (m) => ({ cargador: m <= 5 }), [15]],
  ['si un chat trabaja, espera a que termine', 30, (m) => ({ trabaja: m <= 12 }), [22]],
  ['si alguien lo está usando, no', 30, () => ({ quieto: 5e3 }), []],
  ['con poca batería no espera al chat', 5, () => ({ trabaja: true, bateria: 18 }), [2, 4]],
  ['con poca batería, pero en uso, no', 30, () => ({ trabaja: true, bateria: 18, quieto: 5e3 }), []],
  ['en pausa nunca, y al quitarla vuelve a contar', 35, (m) => ({ pausa: m <= 20, bateria: m <= 20 ? 15 : 80 }), [30]],
];
for (const [n, min, f, debe] of casos) { assert.deepEqual(correr({}, 1e12, min, f), debe, n); console.log('✓', n); }
const e = {};
correr(e, 1e12, 9, () => ({}));
assert.deepEqual(correr(e, 1e12 + 300 * MIN, 12, () => ({})), [10], 'al despertar'); console.log('✓ al despertar vuelve a contar');

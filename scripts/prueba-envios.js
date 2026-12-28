// Lo que se manda con archivos: comentarios, seguir por detrás, preguntas abiertas, cortes, otro PC, quitar y reintentar. node scripts/prueba-envios.js
const fs = require('fs'), path = require('path'), assert = require('assert'), ts = require('typescript');
const z = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (f) => { for (let i = 0; i < 500; i++) { if (f()) return; await z(5); } throw new Error('No pasó: ' + f); };
const QUIETO = 250; // más de lo que tarda una subida: para ver que algo NO pasa
function nuevo() {
  const oir = new Set(), dichos = [], subidas = []; let k = 0;
  const con = { estado: 'listo', sala: 'A', sesiones: [{ id: 'c', estado: 'idle' }], oir: (f) => oir.add(f), enviar: (m) => con.estado === 'listo' && !!dichos.push(m) };
  const falla = {};
  const subir = async (f, nombre, avance, sigue) => {
    subidas.push(nombre + '@' + con.sala);
    for (let p = 1; p <= 4; p++) { await z(5); if (!sigue()) return null; if (con.estado !== 'listo') throw new Error('Se perdió la conexión'); if (falla[nombre]) { const e = falla[nombre]; delete falla[nombre]; throw new Error(e); } avance(p / 4); }
    return '/r/' + nombre;
  };
  const m = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/envios.ts'), 'utf8'), { compilerOptions: { module: 'CommonJS', target: 'ES2022' } }).outputText)(
    (n) => ({ react: { useState: () => [0, () => {}], useEffect() {} }, './archivos': { nuevoN: () => ++k, subir }, './conexion': { con } })[n], m, m.exports);
  return { ...m.exports, con, dichos, subidas, falla, llega: () => { for (const f of oir) f({ t: 'sesiones' }); }, hay: () => m.exports.useEnvios('c') };
}
const x = (nombre, com = '') => ({ f: {}, nombre, com });
(async () => {
  let t = nuevo();
  t.mandar('c', [x('1', 'uno'), x('2'), x('3', 'tres')], '[Respondo]');
  assert.equal(t.hay().length, 1); assert(t.enCamino()); await hasta(() => t.dichos.length);
  assert.deepEqual(t.dichos, [{ t: 'texto', id: 'c', s: '[Respondo]\nuno\n/r/1\n\n/r/2\n\ntres\n/r/3', ya: true }]);
  assert.equal(t.hay()[0].estado, 'enviado'); assert(!t.enCamino()); await z(1500); assert.equal(t.hay().length, 0);
  assert.equal(t.mensaje({ cabeza: '', cosas: [{ com: '', ruta: 'a' }, { com: '', ruta: 'b' }] }), 'a\nb');
  console.log('✓ cada comentario con su archivo, y sale solo una vez');

  t = nuevo(); t.con.sesiones[0].estado = 'waiting'; t.mandar('c', [x('1')], ''); await hasta(() => t.hay()[0].estado === 'espera'); assert.match(t.hay()[0].msg, /contestes/);
  assert.equal(t.dichos.length, 0); t.llega(); assert.equal(t.dichos.length, 0);
  t.con.sesiones[0].estado = 'busy'; t.llega(); t.llega(); assert.equal(t.dichos.length, 1);
  console.log('✓ con una pregunta abierta espera, y luego sale una sola vez');

  t = nuevo(); t.mandar('c', [x('1'), x('2')], ''); await hasta(() => t.subidas.length === 2); t.con.estado = 'conectando'; await hasta(() => t.hay()[0].msg);
  assert.equal(t.dichos.length, 0); assert.match(t.hay()[0].msg, /Sin conexión/); t.con.estado = 'listo'; t.llega(); await hasta(() => t.dichos.length);
  assert.equal(t.dichos.length, 1); assert.deepEqual(t.subidas, ['1@A', '2@A', '2@A']);
  console.log('✓ si se corta sigue al volver, sin repetir lo que ya subió');

  t = nuevo(); t.mandar('c', [x('1')], ''); await hasta(() => t.hay()[0].cosas[0].p); t.con.sala = 'B'; await z(QUIETO); t.llega(); await z(QUIETO);
  assert.deepEqual(t.subidas, ['1@A']); assert.equal(t.dichos.length, 0); assert(!t.enCamino()); assert.equal(t.hay().length, 0);
  t.con.sala = 'A'; t.llega(); await hasta(() => t.dichos.length); assert.equal(t.dichos.length, 1);
  console.log('✓ al pasar a otro PC no sube nada allá, y sigue al volver');

  t = nuevo(); t.falla['1'] = 'Pesa mucho'; t.mandar('c', [x('1', 'hola')], ''); t.mandar('c', [x('2')], ''); await hasta(() => t.dichos.length);
  assert.deepEqual(t.dichos.map((d) => d.s), ['/r/2']); const v = t.hay().find((e) => e.estado === 'falla'); assert.equal(v.msg, 'Pesa mucho');
  t.reintentar(v.n); await hasta(() => t.dichos.length === 2); assert.equal(t.dichos[1].s, 'hola\n/r/1');
  console.log('✓ uno que falla no frena a los demás, y se puede reintentar');

  t = nuevo(); t.mandar('c', [x('1'), x('2')], ''); let e = t.hay()[0]; t.quitar(e.n, e.cosas[0].n); await hasta(() => t.dichos.length); assert.equal(t.dichos[0].s, '/r/2');
  t = nuevo(); t.mandar('c', [x('1')], ''); e = t.hay()[0]; t.quitar(e.n, e.cosas[0].n); await z(QUIETO); assert.equal(t.dichos.length, 0); assert.equal(t.hay().length, 0);
  t = nuevo(); t.mandar('otro', [x('1')], ''); await z(QUIETO); assert.equal(t.dichos.length, 0); t.llega(); assert(!t.enCamino());
  console.log('✓ quitar uno, cancelar todo, y un chat que ya se cerró');
})().catch((e) => { console.error('✗', e); process.exit(1); });

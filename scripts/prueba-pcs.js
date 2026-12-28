// Los PC vinculados: pasar del guardado viejo, agregar, repetir, vincular de nuevo, quitar y las llaves de administrador. node scripts/prueba-pcs.js
const fs = require('fs'), path = require('path'), assert = require('assert'), ts = require('typescript');
const nuevo = (guardado = {}, falla = {}) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/pcs.ts'), 'utf8'), { compilerOptions: { module: 'CommonJS', target: 'ES2022' } }).outputText;
  const m = { exports: {} }, S = {
    getItemAsync: async (k) => { if (falla.leer) throw new Error('bloqueado'); return guardado[k] ?? null; },
    setItemAsync: async (k, v) => { await new Promise((r) => setTimeout(r, falla.lento ? Math.random() * 20 : 0)); if (falla.guardar === k) throw new Error('sin espacio'); assert(/^[\w.-]+$/.test(k), 'llave inválida ' + k); guardado[k] = v; },
    deleteItemAsync: async (k) => { delete guardado[k]; },
  };
  new Function('require', 'module', 'exports', js)((n) => (n === 'expo-secure-store' ? S : { noAvisar() {} }), m, m.exports);
  return { ...m.exports, guardado, falla };
};
const v = (c) => ({ r: 'wss://x.co', s: c.repeat(40), k: c.repeat(64) });
(async () => {
  const [A, B, D] = [v('a'), v('b'), v('d')];
  let p = nuevo({ vinculo: JSON.stringify(A), admin: 'LLAVE-A' }), x = await p.cargarPcs();
  assert.equal(p.elegido(x).s, A.s); assert.equal(p.guardado[p.llaveAdmin(A.s)], 'LLAVE-A'); assert(!p.guardado.vinculo);
  assert.deepEqual(await p.cargarPcs(), x);
  p = nuevo({ vinculo: JSON.stringify(A) }, { guardar: 'pcs' });
  await assert.rejects(p.cargarPcs()); assert(p.guardado.vinculo); p.falla.guardar = ''; assert.equal((await p.cargarPcs()).cual, A.s);
  p = nuevo({ vinculo: JSON.stringify(A) }, { leer: true });
  await assert.rejects(p.cargarPcs()); assert(p.guardado.vinculo);
  assert.deepEqual(await nuevo().cargarPcs(), { lista: [], cual: '' });
  console.log('✓ el PC que ya estaba sigue vinculado, y no se pierde si algo falla a la mitad');

  x = p.cambiarPc(p.agregar({ lista: [], cual: '' }, A), A.s, { n: 'Casa', h: 'PC-A' });
  x = p.agregar(x, B); assert.equal(x.lista.length, 2); assert.equal(x.cual, B.s);
  assert.equal(p.nombrePc(p.elegido(x)), 'PC nuevo');
  const rep = p.agregar(x, { ...A, k: 'c'.repeat(64) }); assert.equal(rep.lista.length, 2); assert.equal(rep.cual, A.s); assert.equal(rep.lista[0].n, 'Casa'); assert.equal(rep.lista[0].k[0], 'c');
  console.log('✓ agregar otro, y uno repetido no sale dos veces');

  let y = p.agregar(x, D, A.s); assert.deepEqual(y.lista.map((q) => q.s), [D.s, B.s]); assert.equal(y.lista[0].n, 'Casa'); assert.equal(y.cual, D.s);
  y = p.agregar(x, B, A.s); assert.deepEqual(y.lista.map((q) => q.s), [B.s]); assert.equal(y.cual, B.s);
  p = nuevo({ [p.llaveAdmin(A.s)]: 'LLAVE-A', [p.llaveAdmin(B.s)]: 'LLAVE-B' });
  await p.moverAdmin(p.llaveAdmin(A.s), p.llaveAdmin(D.s)); assert.equal(p.guardado[p.llaveAdmin(D.s)], 'LLAVE-A');
  await p.moverAdmin(p.llaveAdmin(A.s), p.llaveAdmin(B.s)); assert.equal(p.guardado[p.llaveAdmin(B.s)], 'LLAVE-B');
  console.log('✓ vincular de nuevo conserva nombre y administrador, sin tocar los de otro PC');

  assert.equal(p.quitar(x, B.s).cual, A.s); assert.equal(p.quitar(x, A.s).cual, B.s);
  const nada = p.quitar(p.quitar(x, A.s), B.s); assert.equal(p.elegido(nada), null);
  assert.equal(p.elegido({ ...x, cual: 'otro' }).s, A.s);
  assert.equal(p.porDireccion(x, `${B.r}/cel/${B.s}`).s, B.s); assert.equal(p.porDireccion(x, 'wss://x.co/cel/zz'), undefined);
  p = nuevo({ vinculo: JSON.stringify(A) }); await p.guardarPcs(nada); assert.deepEqual((await p.cargarPcs()).lista, []);
  console.log('✓ quitar: sigue otro, y si no queda ninguno no reaparece el viejo');

  p = nuevo({}, { lento: true });
  for (const c of ['a', 'b', 'd', 'a', 'b']) p.guardarPcs({ ...x, cual: v(c).s });
  await p.guardarPcs({ ...x, cual: A.s }); assert.equal(JSON.parse(p.guardado.pcs).cual, A.s);
  console.log('✓ cambios seguidos: queda guardado el último');
})().catch((e) => { console.error('✗', e); process.exit(1); });

// node pc/prueba-credenciales.js: el recorrido de unas credenciales, sin tocar Windows ni el relé.
const assert = require('assert');
const cred = require('./credenciales');
const pausa = () => new Promise((r) => setTimeout(r, 20));
(async () => {
  const visto = [], difundido = [], escrito = [];
  let destino = 'https://a.com';
  cred.simular(async (modo, ventana, d) => {
    if (modo === 'mirar') return { programa: 'chrome', sitio: destino };
    escrito.push(d);
    return d.sitio === destino ? { ok: true } : { error: 'otro sitio' };
  });
  const cel = { enviar: (o) => visto.push(o) };
  const pedir = (campos, id = 'x') => { let ok; const r = new Promise((f) => { ok = f; }); const cancelar = cred.pedir({ id, sitio: 'Netflix', campos, titulo: 'chat' }, ok, (o) => difundido.push(o), () => {}); return { r, cancelar }; };

  let p = pedir(['correo', 'clave']); await pausa();
  assert.equal(cred.pregunta('x'), '¿Quieres poner las credenciales de Netflix?');
  assert.equal(difundido[0].destino, 'https://a.com', 'la dirección sale de la ventana');
  cred.delCelular(cel, { t: 'puedo' }); assert.equal(visto.pop().n, difundido[0].n, 'al conectarse le llega lo pendiente');
  assert.match((await pedir(['clave']).r).error, /ya está esperando/);
  cred.delCelular(cel, { t: 'cred-si', n: difundido[0].n, v: { correo: 'a@b.c', clave: 'uno\ndos' } });
  assert.match(visto.pop().msg, /contraseña/); assert.ok(cred.pendiente('x'), 'mal escrito: sigue abierto');
  cred.delCelular(cel, { t: 'cred-si', n: difundido[0].n, v: { correo: 'a@b.c', clave: 's3creta ñ' } });
  const r = await p.r;
  assert.ok(r.ok && !/s3creta|a@b\.c/.test(JSON.stringify(r)), 'Claude no recibe lo escrito');
  assert.ok(!/s3creta|a@b\.c/.test(JSON.stringify(difundido))); assert.equal(cred.pregunta('x'), undefined);
  console.log('✓ se pide, se corrige y llega sin que Claude lo vea');

  let e = await cred.escribir({ id: 'x', campo: 'clave' });
  assert.ok(e.ok && !/s3creta/.test(JSON.stringify(e))); assert.deepEqual(escrito.pop(), { texto: 's3creta ñ', programa: 'chrome', sitio: 'https://a.com', clave: true });
  await cred.escribir({ id: 'x', campo: 'correo' }); assert.equal(escrito.pop().clave, false);
  destino = 'https://otra.com'; assert.match((await cred.escribir({ id: 'x', campo: 'clave' })).error, /otro sitio/); assert.equal(escrito.pop().sitio, 'https://a.com', 'queda atada al sitio aprobado');
  assert.match((await cred.escribir({ id: 'y', campo: 'clave' })).error, /no ha dado/); assert.equal(escrito.length, 0);
  console.log('✓ solo en el sitio aprobado y solo para ese chat');

  p = pedir(['codigo']); await pausa(); cred.delCelular(cel, { t: 'cred-si', n: difundido.at(-1).n, v: { codigo: '123456' } }); await p.r;
  assert.ok((await cred.escribir({ id: 'x', campo: 'codigo' })).ok); assert.match((await cred.escribir({ id: 'x', campo: 'codigo' })).error, /no ha dado/);
  p = pedir(['clave']); await pausa(); cred.delCelular(cel, { t: 'cred-no', n: difundido.at(-1).n }); assert.match((await p.r).error, /no quiso/);
  p = pedir(['clave']); await pausa(); p.cancelar(); assert.equal((await p.r).error, 'Cancelado'); assert.equal(difundido.at(-1).t, 'cred-fin');
  cred.olvidar('x'); assert.match((await cred.escribir({ id: 'x', campo: 'codigo' })).error, /no ha dado/);
  console.log('✓ código de un solo uso, rechazar, cancelar y olvidar');
})().catch((e) => { console.error(e); process.exit(1); }).then(() => process.exit());

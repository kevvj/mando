// Cuadros reales de Claude Code 2.1.358: cuáles se contestan con sí o no.   node pc/prueba-pregunta.js
const assert = require('assert');
const { leer, cierre } = require('./pregunta');
const B = '─'.repeat(110), P = '╌'.repeat(110), PIE = ' tab to amend · ctrl+x r to report unwanted prompt · esc to cancel';
const permiso = (cuerpo, ops = [' ❯ 1. Yes', "   2. Yes, and don't ask again for x commands in", '      C:\\Users', '   3. Yes, and switch to auto mode', '   4. No']) =>
  ['  algo antes', B, ...cuerpo, P, '', ' Do you want to proceed?', ...ops, '', PIE, ''];
const bash = (cmd) => [' Bash command', ' Borra la carpeta', '', P, ...cmd.map((x) => ' ' + x)];
const ask = (ops, pie = '  ↑/↓ to navigate · enter to select · esc to cancel') => [B, '  Ask · Carpeta', '', '  ¿Borro la carpeta vieja?', ...ops, '', pie];

const a = leer(permiso(bash(['rm -r vieja'])));
assert.deepEqual([a.si, a.no, a.texto], ['1', '4', 'Bash command\nBorra la carpeta\nrm -r vieja']);
const movido = leer(permiso(bash(['rm -r vieja']), ['   1. Yes', "   2. Yes, and don't ask again for x commands in C:\\Users", ' ❯ 3. Yes, and switch to auto mode', '   4. No']));
assert.equal(movido.id, leer(permiso(bash(['rm -r vieja']), ['   1. Yes', "   2. Yes, and don't ask again for x commands in C:\\Users", '   3. Yes, and switch to auto mode', ' ❯ 4. No'])).id, 'mover la flecha no cambia la pregunta');
assert.notEqual(a.id, leer(permiso(bash(['rm -r nueva']))).id);
assert.equal(leer(permiso(bash(Array(30).fill('echo algo largo')))), null, 'un comando que no cabe no se aprueba a ciegas');
assert(leer(permiso(bash(['echo', B, 'rm x']))).texto.startsWith('Bash command'), 'una raya del comando no esconde lo de arriba');
assert(leer(permiso(bash(['echo', ' 1. Yes', ' 2. No']))).texto.includes('1. Yes'));
assert.equal(leer(permiso(bash(['x'])).slice(2)), null, 'cuadro cortado');
const largo = leer([B, ' Create file', ' a.txt', P, ...Array(20).fill('  1 algo'), P, ' Do you want to create a.txt?', ' ❯ 1. Yes', '   2. Yes, and switch to accept edits', '   3. No', '', PIE]);
assert(/^Create file\na\.txt\nDo you want to create a\.txt\?\n/.test(largo.texto) && largo.no === '3');

const s = leer(ask(['  ❯ 1. Sí', '       Borrarla.', '    2. No', '    3. Type something else']));
assert.deepEqual([s.si, s.no, s.texto], ['1', '2', '¿Borro la carpeta vieja?\n• Sí: Borrarla.']);
const inv = leer(ask(['  ❯ 1. No, dejarla', '    2. Sí, borrarla', '    3. Type something else']));
assert.deepEqual([inv.si, inv.no], ['2', '1']);
for (const ops of [['  ❯ 1. Rojo', '    2. Azul'], ['  ❯ 1. Sí', '    2. No', '    3. Más tarde'], ['  ❯ 1. Sí, toda', '    2. Sí, parte', '    3. No'], ['  ❯ 1. Siempre', '    2. Nota']]) {
  const x = leer(ask([...ops, `    ${ops.length + 1}. Type something else`]));
  assert.deepEqual([x.si, x.otra, x.opciones.length], [undefined, String(ops.length + 1), ops.length], ops.join());
  assert(x.texto.includes('1. '));
}
assert.equal(leer(ask(['  ❯ 1. [ ] Sí', '    2. [ ] No'])), null, 'casillas');
assert.equal(leer(ask(['  ❯ 1. Sí', '    2. No'], '  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel')), null, 'varias preguntas');
assert.equal(leer([B, ' Ready to code?', ' ❯ 1. Yes, and use auto mode', '   2. Yes, manually approve edits', '   3. No, keep planning', PIE]), null, 'plan');
assert.equal(leer(['❯ ', B, '  ⏸ manual mode on']), null);
for (const [txt, s, sino] of [
  ['Listo.\n\n¿Lo publico?', '¿Lo publico?', true], ['Hecho. ¿Quieres que lo suba a **main**? Dime y lo hago.', '¿Quieres que lo suba a main?', true],
  ['¿Lo dejo o no?', '¿Lo dejo o no?', true], ['¿Rojo o azul?', '¿Rojo o azul?', false], ['¿Cuál prefieres?', '¿Cuál prefieres?', false],
  ['¿Subo? ¿O borro?', '¿O borro?', false], ['Should I push it?', 'Should I push it?', true],
]) assert.deepEqual(cierre(txt), { s, sino }, txt);
assert.equal(cierre('¿Por qué fallaba? Por esto.\n\nYa quedó.'), null);
console.log('✓ preguntas de la pantalla y de cierre');

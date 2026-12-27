// Correo y contraseña que el usuario pone desde el celular: Mando los escribe en el campo donde está el cursor y Claude nunca los ve.
// Solo viven en la memoria de este programa, unos minutos. No se anotan en ningún registro ni salen por la orden que usa Claude.
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const CAMPOS = { correo: 'correo o usuario', clave: 'contraseña', codigo: 'código' };
const DURA = 10 * 60e3, ESPERA = 60 * 60e3, MAX = 500;
const ORDEN = `node '${path.join(__dirname, 'pestana.js').replace(/\\/g, '/')}' credenciales`;
const pedidos = new Map(); // n -> lo que espera respuesta del celular
const dadas = new Map(); // chat -> { sitio, programa, valores, reloj }

/** El que mira y escribe en Windows. Lo secreto va por la entrada, nunca en la línea de comandos (que otros programas pueden ver). */
let windows = (modo, ventana, datos) => new Promise((ok) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'escribir.ps1'), '-Modo', modo, ...(ventana ? ['-Ventana', ventana] : [])],
    { windowsHide: true, timeout: 45000, env: { ...process.env, PSModulePath: '' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let r = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { r += d; });
  p.on('error', () => ok({ error: 'No se pudo mirar la pantalla.' }));
  p.on('close', () => { try { ok(JSON.parse(r)); } catch { ok({ error: 'No se pudo mirar la pantalla.' }); } });
  p.stdin.on('error', () => {});
  p.stdin.end(datos ? Buffer.from(JSON.stringify(datos)).toString('base64') + '\n' : '');
});

const para = ({ n, sitio, programa, destino, titulo, campos }) => ({ t: 'cred', n, sitio, programa, destino, titulo, campos });
const pendiente = (id) => [...pedidos.values()].find((p) => p.id === id);
const pregunta = (id) => { const p = pendiente(id); return p && `¿Quieres poner las credenciales de ${p.sitio}?`; };
function olvidar(id) { const d = dadas.get(id); if (d) { clearTimeout(d.reloj); d.valores = {}; dadas.delete(id); } }

/** Pregunta en el celular. El programa y el sitio son los que Windows dice que tienen el cursor, no los que diga Claude. */
function pedir({ id, sitio, campos, ventana, titulo }, responder, difunde, cambio) {
  let hecho = false;
  const p = { n: crypto.randomInt(2 ** 40), // al azar: tras un reinicio, lo que quedó escrito en el celular no puede irse a otro pedido
    id, sitio: String(sitio || '').replace(/\s+/g, ' ').trim().slice(0, 60), titulo, campos: [...new Set(campos)] };
  const fin = (r) => {
    if (hecho) return;
    hecho = true;
    clearTimeout(p.reloj);
    if (pedidos.delete(p.n)) { difunde({ t: 'cred-fin', n: p.n }); cambio(); }
    responder(r);
  };
  p.fin = fin;
  if (!p.sitio || !p.campos.length || p.campos.some((c) => !CAMPOS[c])) fin({ error: `Falta el sitio o los campos (${Object.keys(CAMPOS).join(', ')}).` });
  else if (pendiente(id)) fin({ error: 'Este chat ya está esperando unas credenciales.' });
  else windows('mirar', ventana).then((d) => {
    if (hecho) return;
    if (d.error) return fin({ error: d.error });
    p.programa = d.programa; p.destino = d.sitio;
    p.reloj = setTimeout(() => fin({ error: 'Nadie contestó en una hora.' }), ESPERA);
    pedidos.set(p.n, p);
    difunde(para(p));
    cambio();
  });
  return () => fin({ error: 'Cancelado' });
}

async function escribir({ id, campo, ventana }) {
  const d = dadas.get(id), texto = d?.valores[campo];
  if (!CAMPOS[campo]) return { error: `Ese campo no existe (${Object.keys(CAMPOS).join(', ')}).` };
  if (!texto) return { error: 'El usuario no ha dado eso, o ya pasaron 10 minutos. Pídelo con: credenciales pedir' };
  const r = await windows('escribir', ventana, { texto, programa: d.programa, sitio: d.destino, clave: campo === 'codigo' ? null : campo === 'clave' }); // hay códigos en campos de los dos tipos
  if (r.ok && campo === 'codigo') delete d.valores.codigo; // sirve una sola vez
  return r.ok ? { ok: `Escrito: ${CAMPOS[campo]}.` } : { error: r.error };
}

function delCelular(cel, m) {
  if (m.t === 'puedo') { cel.cred = true; for (const p of pedidos.values()) cel.enviar(para(p)); return; }
  const p = pedidos.get(m.n);
  if (!p) return m.t === 'cred-si' && cel.enviar({ t: 'error', msg: 'Ese pedido ya se cerró. No se usó lo que escribiste.' });
  if (m.t === 'cred-no') return p.fin({ error: 'El usuario no quiso poner las credenciales. No insistas ni se las pidas por el chat.' });
  const valores = {};
  for (const c of p.campos) {
    const v = m.v?.[c];
    // Sin saltos de línea ni tabulaciones: enviarían el formulario o cambiarían de campo.
    if (typeof v !== 'string' || !v || v.length > MAX || /[\x00-\x1f\x7f]/.test(v)) return cel.enviar({ t: 'error', msg: `Revisa: ${CAMPOS[c]}` });
    valores[c] = v;
  }
  olvidar(p.id);
  dadas.set(p.id, { programa: p.programa, destino: p.destino, valores, reloj: setTimeout(() => olvidar(p.id), DURA) });
  p.fin({ ok: `El usuario puso: ${p.campos.map((c) => CAMPOS[c]).join(', ')}. Sirve 10 minutos en ${p.programa} ${p.destino}. Con el cursor en cada campo: credenciales escribir ${p.campos.join(' | ')}` });
}

/** Lo que se le explica a Claude en cada chat. */
const aviso = () => `Si para lo que pidió el usuario hay que iniciar sesión, no le pidas la contraseña por el chat ni le digas que vaya al PC: la pone en su celular y Mando la escribe en el campo sin que tú la veas.
1. Abre la página o app de inicio de sesión en el PC y deja el cursor dentro del campo del correo (o del primero que haya).
2. Herramienta Bash en segundo plano (puede tardar hasta una hora): ${ORDEN} pedir 'NOMBRE DEL SITIO O APP' correo,clave --ventana 'PARTE DEL TÍTULO DE LA VENTANA'
3. Cuando responda, con el cursor en cada campo (vacío): ${ORDEN} escribir correo --ventana '…' y luego ${ORDEN} escribir clave --ventana '…'. Los botones los pulsas tú.
Si después piden un código de verificación, pídelo igual, con «codigo» en vez de «correo,clave». --ventana trae esa ventana al frente; el PC no puede estar bloqueado.
Solo escribe en el sitio que el usuario aprobó; si la página cambia de dirección, vuelve a pedir. Nunca intentes ver ni leer lo escrito (botón de mostrar contraseña, valor del campo, portapapeles). Si no quiere, no insistas.`;

module.exports = { pedir, escribir, olvidar, pendiente, pregunta, delCelular, aviso, ORDEN, CAMPOS, simular: (f) => { windows = f; } };

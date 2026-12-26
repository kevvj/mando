// Lo que Claude le manda al celular: `mando enviar RUTA…`. Se guarda una copia y se imprime una marca; el celular la ve en la
// conversación (historial.js la reconoce) y baja el archivo por partes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { DIR } = require('./config');

const CARPETA = path.join(DIR, 'enviados'), MAX = 50 * 1024 * 1024, PARTE = 192 * 1024, LIVIANA = 60 * 1024, DIAS = 30;
const MARCA = /\[mando-enviado ([0-9a-f]{16})\]/g;
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html', zip: 'application/zip', apk: 'application/vnd.android.package-archive',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const tipo = (n) => MIME[path.extname(n).slice(1).toLowerCase()] || 'application/octet-stream';

/** La vista previa (de un video, o la versión liviana de una imagen) es otro archivo, con un número que sale del suyo. */
const vistaDe = (id) => crypto.createHash('sha256').update('vista ' + id).digest('hex').slice(0, 16);
function sacarVista(id, video) {
  const d = path.join(CARPETA, `${vistaDe(id)}-vista.jpg`);
  // Sin ffmpeg, o si falla, el video se manda igual y sale sin vista previa.
  const x = spawnSync('ffmpeg', ['-loglevel', 'error', '-nostdin', '-y', '-i', video, '-vf', "thumbnail,scale='min(720,iw)':-2", '-frames:v', '1', '-q:v', '5', d], { timeout: 20000, windowsHide: true, stdio: 'ignore' });
  if (x.status !== 0) try { fs.unlinkSync(d); } catch {}
}
/** Las imágenes pesadas se ven en el chat con una copia liviana; la original se baja al abrirla o guardarla. */
function sacarLiviana(id, imagen, z) {
  const d = path.join(CARPETA, `${vistaDe(id)}-vista.webp`);
  const x = spawnSync('ffmpeg', ['-loglevel', 'error', '-nostdin', '-y', '-i', imagen, '-vf', "scale='min(1080,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', d], { timeout: 20000, windowsHide: true, stdio: 'ignore' });
  let pesa = Infinity;
  try { pesa = fs.statSync(d).size; } catch {}
  if (x.status !== 0 || !pesa || pesa > z * 0.7) try { fs.unlinkSync(d); } catch {}
}

/** Copia el archivo y devuelve su número. La copia queda aunque después se borre o cambie el original. */
function guardar(ruta) {
  const r = path.resolve(ruta);
  let st;
  try { st = fs.statSync(r); } catch { throw new Error(`No existe: ${r}`); }
  if (!st.isFile()) throw new Error(`No es un archivo: ${r}`);
  if (!st.size) throw new Error(`Está vacío: ${r}`);
  if (st.size > MAX) throw new Error(`Pesa ${Math.ceil(st.size / 1048576)} MB y el máximo es 50 MB: ${r}`);
  const id = crypto.randomBytes(8).toString('hex');
  const nombre = path.basename(r).normalize('NFC').replace(/[^\p{L}\p{N} ._()-]+/gu, '_').slice(-80);
  fs.mkdirSync(CARPETA, { recursive: true });
  const d = path.join(CARPETA, `${id}-${nombre}`);
  fs.copyFileSync(r, d);
  fs.utimesSync(d, new Date(), new Date()); // Windows copia también la fecha vieja
  if (tipo(nombre).startsWith('video/')) sacarVista(id, d);
  else if (/^image\/(png|jpeg|webp|bmp)$/.test(tipo(nombre)) && st.size > LIVIANA) sacarLiviana(id, d, st.size);
  return { id, nombre };
}

const sabidos = new Map();
/** { f: número, n: nombre, z: tamaño, m: tipo, ruta, v: vista previa si es video o imagen pesada }, o null si no existe o ya se borró. */
function buscar(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return null;
  const ya = sabidos.get(id);
  if (ya) return ya;
  try {
    const a = fs.readdirSync(CARPETA).find((x) => x.startsWith(id + '-'));
    if (!a) return null;
    const ruta = path.join(CARPETA, a), n = a.slice(17);
    const r = { f: id, n, z: fs.statSync(ruta).size, m: tipo(n), ruta };
    if (/^(video|image)\//.test(r.m)) { const v = buscar(vistaDe(id)); if (v) r.v = { f: v.f, n: v.n, z: v.z, m: v.m }; }
    sabidos.set(id, r);
    return r;
  } catch { return null; }
}

/** Los archivos que aparecen en la salida de un comando, para la conversación. */
const enTexto = (s) => [...s.matchAll(MARCA)].map((x) => buscar(x[1])).filter(Boolean).map(({ ruta, ...a }) => ({ r: 'f', s: `Archivo: ${a.n}`, a }));

async function trozo(id, desde) {
  const a = buscar(id);
  if (!a || !Number.isInteger(desde) || desde < 0 || desde >= a.z) throw new Error('Ese archivo ya no está en el PC');
  const h = await fs.promises.open(a.ruta);
  try {
    const b = Buffer.alloc(Math.min(PARTE, a.z - desde));
    const { bytesRead } = await h.read(b, 0, b.length, desde);
    return { desde, total: a.z, datos: b.subarray(0, bytesRead) };
  } finally { await h.close(); }
}

function limpiar() {
  let l = [];
  try { l = fs.readdirSync(CARPETA); } catch {}
  for (const n of l) { const r = path.join(CARPETA, n); try { if (Date.now() - fs.statSync(r).mtimeMs > DIAS * 864e5) fs.unlinkSync(r); } catch {} }
}

const ORDEN = `node '${path.join(__dirname, 'pestana.js').replace(/\\/g, '/')}' enviar`;
/** Lo que se le explica a Claude en cada chat. */
const aviso = () => `El usuario suele leer este chat desde el celular, donde no puede abrir archivos del PC. Cuando crees algo para que lo vea (imagen, diagrama, gráfica, video, PDF, documento) o te pida un archivo, mándaselo con la herramienta Bash, en primer plano:
${ORDEN} 'RUTA' ['OTRA RUTA']
Hazlo antes de tu respuesta final aunque no te lo pida, y también si antes en este chat solo dabas la ruta: desde el celular la ruta no le sirve.
Le aparece en la conversación: las imágenes se ven ahí mismo, los videos se reproducen y lo demás se abre o se guarda. Máximo 50 MB cada uno. Los diagramas y gráficas mándalos como PNG con letra grande, legible en una pantalla angosta; los videos, en MP4 (H.264). No mandes código ni archivos que no pidió, ni nada con claves o datos privados sin que lo pida.
Cuando el usuario responde a algo desde el celular, su mensaje empieza con [Respondo a …: «…»]: ese renglón lo pone la app y dice a cuál mensaje, imagen o archivo se refiere lo que escribe debajo. Si trae (mando-enviado NÚMERO), es ese archivo que le mandaste; si necesitas verlo de nuevo, la copia es '${CARPETA.replace(/\\/g, '/')}/NÚMERO-nombre'.`;

module.exports = { CARPETA, guardar, enTexto, trozo, limpiar, aviso, ORDEN };

import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Mando } from '../modules/mando-native/src';
import { con } from './conexion';

const PARTE = 192 * 1024; // múltiplo de 3: cada parte es base64 completo
const MAX = 50 * 1024 * 1024;
let sig = Date.now();
export const nuevoN = () => ++sig;

export async function elegir(): Promise<File[]> {
  const r = await File.pickFileAsync({ multipleFiles: true });
  return r.canceled ? [] : r.result;
}

const EXT: Record<string, string> = { jpeg: 'jpg', plain: 'txt', 'svg+xml': 'svg', quicktime: 'mov', mpeg: 'mp3', markdown: 'md', 'vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx' };
/** Android a veces solo da un número ("image:1234"): se completa con el tipo. */
export function nombreDe(f: File) {
  try { const real = Mando?.nombreArchivo?.(f.uri); if (real) return real; } catch {}
  let s = f.uri.split('/').pop() ?? '';
  try { s = decodeURIComponent(s); } catch {}
  s = s.split('/').pop()!.replace(/:/g, '-') || 'archivo';
  const sub = (f.type || '').split('/')[1];
  return /\.[a-z0-9]{1,8}$/i.test(s) || !sub || sub === 'octet-stream' ? s : `${s}.${EXT[sub] ?? sub}`;
}

const raiz = () => new Directory(Paths.cache, 'vista');
/** Una carpeta por vez: lo de la anterior puede estar subiendo todavía. Lo de hace más de un día se borra. */
export function carpetaNueva() {
  const r = raiz();
  if (!r.exists) r.create({ intermediates: true, idempotent: true });
  for (const d of r.list()) if (Date.now() - Number(d.name) > 24 * 3600_000) try { d.delete(); } catch {}
  const d = new Directory(r, String(Date.now()));
  d.create({ intermediates: true, idempotent: true });
  return d;
}

class Corte extends Error {}

function base64(u: Uint8Array) {
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
}

/** Manda una parte y espera a que el PC la confirme. */
function parte(n: number, m: object) {
  return new Promise<{ ruta?: string }>((ok, mal) => {
    const fin = () => { clearTimeout(r); quitar(); dejar(); };
    const error = (s: string, corte = true) => { fin(); mal(corte ? new Corte(s) : new Error(s)); };
    const r = setTimeout(() => error('El PC no respondió'), 45000);
    const quitar = con.oir((x) => {
      if (x.t === 'recibido' && x.n === n) { fin(); ok(x); } else if (x.t === 'error' && x.n === n) error(x.msg, false);
    });
    const dejar = con.alCambiar(() => { if (con.estado !== 'listo') error('Se perdió la conexión'); });
    if (!con.enviar({ t: 'archivo', n, ...m })) error('Sin conexión con el PC');
  });
}

const conectado = () => con.estado === 'listo' || new Promise<void>((ok, mal) => {
  const fin = () => { clearTimeout(r); dejar(); };
  const r = setTimeout(() => { fin(); mal(new Error('Sin conexión con el PC')); }, 30000);
  const dejar = con.alCambiar(() => { if (con.estado === 'listo') { fin(); ok(); } });
});

/** Devuelve la ruta en el PC, o null si se canceló. Al volver del selector la conexión suele renovarse: se reintenta. */
export async function subir(f: File, nombre: string, avance: (p: number) => void, sigue: () => boolean): Promise<string | null> {
  for (let intento = 1; ; intento++) {
    await conectado();
    try { return await mandar(f, nuevoN(), nombre, avance, sigue); } catch (e) {
      if (intento === 3 || !(e instanceof Corte)) throw e;
    }
  }
}
async function mandar(f: File, n: number, nombre: string, avance: (p: number) => void, sigue: () => boolean): Promise<string | null> {
  const h = f.open(FileMode.ReadOnly);
  try {
    const total = h.size ?? f.size;
    if (total > MAX) throw new Error('El archivo pesa más de 50 MB');
    for (let desde = 0; ;) {
      const u = await h.readBytes(PARTE);
      const fin = desde + u.length >= total || !u.length;
      if (!sigue()) { con.enviar({ t: 'archivo', n, cancelar: true }); return null; }
      const r = await parte(n, { nombre, desde, fin, b64: base64(u) });
      desde += u.length;
      avance(total ? desde / total : 1);
      if (fin) return r.ruta ?? null;
    }
  } finally { h.close(); }
}

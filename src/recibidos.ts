// Lo que Claude manda al celular: se baja del PC por partes y queda en cache.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Mando } from '../modules/mando-native/src';
import { con, type Archivo } from './conexion';

const carpeta = () => new Directory(Paths.cache, 'recibidos');
const local = (a: Archivo) => new File(carpeta(), `${a.f}-${a.n}`);
const listo = (a: Archivo) => { const f = local(a); return f.exists && f.size === a.z; };
const bytes = (b64: string) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

function parte(f: string, desde: number) {
  return new Promise<{ total: number; b64: string }>((ok, mal) => {
    const fin = () => { clearTimeout(r); quitar(); dejar(); };
    const error = (s: string) => { fin(); mal(new Error(s)); };
    const r = setTimeout(() => error('El PC no respondió'), 30000);
    const quitar = con.oir((x) => {
      if (x.t !== 'trozo' || x.f !== f || (x.desde !== undefined && x.desde !== desde)) return;
      if (x.error || x.b64 === undefined) error(x.error ?? 'No se pudo bajar'); else { fin(); ok({ total: x.total ?? 0, b64: x.b64 }); }
    });
    const dejar = con.alCambiar(() => { if (con.estado !== 'listo') error('Se perdió la conexión'); });
    if (!con.enviar({ t: 'bajar', f, desde })) error('Sin conexión con el PC');
  });
}

async function bajar(a: Archivo, avance: (p: number) => void) {
  const d = carpeta();
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  // Si se cortó antes, sigue donde iba.
  const tmp = new File(d, `${a.f}.parcial`);
  if (!tmp.exists) tmp.create();
  const h = tmp.open(FileMode.ReadWrite);
  try {
    let van = h.size ?? 0;
    if (van > a.z) van = 0;
    h.offset = van;
    while (van < a.z) {
      const u = bytes((await parte(a.f, van)).b64);
      if (!u.length) throw new Error('No se pudo bajar');
      h.writeBytesSync(u);
      van += u.length;
      avance(van / a.z);
    }
  } finally { h.close(); }
  const f = local(a);
  if (f.exists) f.delete();
  tmp.moveSync(f);
}

const bajando = new Map<string, Promise<void>>();
let cola: Promise<unknown> = Promise.resolve();
/** Uno a la vez, y nunca el mismo dos veces. */
export async function tener(a: Archivo, avance: (p: number) => void = () => {}) {
  if (!/^[0-9a-f]{16}$/.test(a.f) || /[\\/]/.test(a.n)) throw new Error('Archivo inválido');
  if (listo(a)) return local(a);
  let p = bajando.get(a.f);
  if (!p) {
    p = cola.then(() => bajar(a, avance)).finally(() => bajando.delete(a.f));
    bajando.set(a.f, p);
    cola = p.catch(() => {});
  }
  await p;
  return local(a);
}

/** Para mostrarla en la página del chat. */
export async function comoImagen(a: Archivo) {
  const u = await (await tener(a)).bytes();
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return `data:${a.m};base64,${btoa(s)}`;
}
/** Con el visor de fotos, el reproductor o la app que corresponda. */
export async function abrir(a: Archivo, avance: (p: number) => void) {
  const f = await tener(a, avance);
  if (!Mando?.verArchivo) throw new Error('Falta actualizar la app');
  if (!Mando.verArchivo(f.contentUri, a.m)) throw new Error('No hay una app para abrirlo. Puedes guardarlo');
}
export async function guardar(a: Archivo, avance: (p: number) => void) {
  const f = await tener(a, avance);
  if (!Mando?.guardarArchivo) throw new Error('Falta actualizar la app');
  await Mando.guardarArchivo(f.uri, a.n, a.m);
}

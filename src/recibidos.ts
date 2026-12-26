// Lo que Claude manda al celular: se baja del PC por partes y queda en cache.
import { AESEncryptionKey, AESSealedData, aesDecryptAsync } from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Mando } from '../modules/mando-native/src';
import { con, type Archivo } from './conexion';

const carpeta = () => new Directory(Paths.cache, 'recibidos');
const local = (a: Archivo) => new File(carpeta(), `${a.f}-${a.n}`);
const listo = (a: Archivo) => { const f = local(a); return f.exists && f.size === a.z; };
const bytes = (b64: string) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

type Trozo = { b64?: string; aes?: string; cuerpo?: Uint8Array };
/** Lo descifra Android (AES); en JavaScript cada parte tardaba más de un segundo. b64: un PC sin actualizar. */
async function abrirParte(x: Trozo) {
  if (!x.aes || !x.cuerpo) return bytes(x.b64 ?? '');
  return aesDecryptAsync(AESSealedData.fromCombined(x.cuerpo), await AESEncryptionKey.import(x.aes, 'hex'));
}
function parte(f: string, desde: number) {
  return new Promise<Trozo>((ok, mal) => {
    const fin = () => { clearTimeout(r); quitar(); dejar(); };
    const error = (s: string) => { fin(); mal(new Error(s)); };
    const r = setTimeout(() => error('El PC no respondió'), 30000);
    const quitar = con.oir((x) => {
      if (x.t !== 'trozo' || x.f !== f || (x.desde !== undefined && x.desde !== desde)) return;
      if (x.error || (x.b64 === undefined && !x.cuerpo)) error(x.error ?? 'No se pudo bajar'); else { fin(); ok(x); }
    });
    const dejar = con.alCambiar(() => { if (con.estado !== 'listo') error('Se perdió la conexión'); });
    if (!con.enviar({ t: 'bajar', f, desde, aes: 1 })) error('Sin conexión con el PC');
  });
}

const PARTE = 192 * 1024, JUNTAS = 3; // PARTE: la misma de pc/enviar.js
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
    // Se piden varias a la vez, para no esperar la ida y vuelta de cada una.
    const pedidas: Promise<Trozo>[] = [];
    let pide = van;
    while (van < a.z) {
      for (; pedidas.length < JUNTAS && pide < a.z; pide += PARTE) { const p = parte(a.f, pide); p.catch(() => {}); pedidas.push(p); }
      const u = await abrirParte(await pedidas.shift()!);
      if (u.length !== Math.min(PARTE, a.z - van)) throw new Error('No se pudo bajar');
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
const espera: (() => Promise<void>)[] = [];
let ocupado = false;
async function seguir() {
  if (ocupado) return;
  ocupado = true;
  for (let f = espera.pop(); f; f = espera.pop()) await f();
  ocupado = false;
}
/** Uno a la vez (primero lo último que se pidió: lo más nuevo o lo que se tocó), y nunca el mismo dos veces. */
export async function tener(a: Archivo, avance: (p: number) => void = () => {}) {
  if (!/^[0-9a-f]{16}$/.test(a.f) || /[\\/]/.test(a.n)) throw new Error('Archivo inválido');
  if (listo(a)) return local(a);
  let p = bajando.get(a.f);
  if (!p) {
    p = new Promise<void>((ok, mal) => { espera.push(() => bajar(a, avance).then(ok, mal)); }).finally(() => bajando.delete(a.f));
    bajando.set(a.f, p);
    setTimeout(seguir, 0); // al abrir un chat llegan todas juntas: que empiece por la última
  }
  await p;
  return local(a);
}

/** Con la app que corresponda. */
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

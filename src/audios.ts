// Audios enviados desde el celular: a Claude le llega el texto, pero aquí se muestran como audio.
// Se guardan en el celular (Documentos/audios) con su texto, duración y ondas; se borran a los 30 días.
import { Directory, File, Paths } from 'expo-file-system';

export type Audio = { k: string; chat: string; s: string; dur: number; ondas: number[]; t: number };
const DIAS = 30;
const carpeta = () => new Directory(Paths.document, 'audios');
const indice = () => new File(Paths.document, 'audios.json');
let todos: Audio[] | null = null;

function cargar(): Audio[] {
  if (todos) return todos;
  try { todos = indice().exists ? (JSON.parse(indice().textSync()) as Audio[]) : []; } catch { todos = []; }
  const viejo = Date.now() - DIAS * 864e5;
  const quedan = todos.filter((a) => a.t > viejo);
  if (quedan.length !== todos.length) {
    for (const a of todos) if (a.t <= viejo) try { archivo(a.k).delete(); } catch {}
    todos = quedan;
    escribir();
  }
  return todos;
}
const escribir = () => { try { indice().writeSync(JSON.stringify(todos ?? [])); } catch {} };
export const archivo = (k: string) => new File(carpeta(), `${k}.wav`);

/** 32 barras de 0 a 1 a partir de los volúmenes que dio el micrófono. */
function ondas(niveles: number[]): number[] {
  const n = 32, r: number[] = [];
  for (let i = 0; i < n; i++) {
    const parte = niveles.slice(Math.floor((i * niveles.length) / n), Math.floor(((i + 1) * niveles.length) / n));
    const m = parte.length ? Math.max(...parte) : 0;
    r.push(Math.round(Math.min(1, Math.max(0.12, m / 10)) * 100) / 100);
  }
  return r;
}

/** Guarda el audio recién enviado (mueve el archivo grabado a la carpeta de audios). */
export function guardarAudio(chat: string, s: string, uri: string | null, dur: number, niveles: number[]): Audio {
  const a: Audio = { k: String(Date.now()), chat, s, dur: Math.max(1, Math.round(dur / 1000)), ondas: ondas(niveles), t: Date.now() };
  if (uri) {
    try {
      const d = carpeta();
      if (!d.exists) d.create({ intermediates: true, idempotent: true });
      new File(uri).moveSync(archivo(a.k));
    } catch {}
  }
  cargar().push(a);
  escribir();
  return a;
}
export const borrarGrabacion = (uri: string | null) => { if (uri) try { new File(uri).delete(); } catch {} };

/** Los de un chat, sin la ruta (para la página del chat). */
export const audiosDe = (chat: string) => cargar().filter((a) => a.chat === chat).map(({ k, s, dur, ondas: o }) => ({ k, s, dur, ondas: o, hay: archivo(k).exists }));

/** El audio en base64 para reproducirlo en la página del chat. */
export async function audioBase64(k: string): Promise<string | null> {
  try {
    const b = await archivo(k).bytes();
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  } catch { return null; }
}

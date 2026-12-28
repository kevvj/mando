// Lo que se manda con archivos: sube por detrás, aunque se salga del chat, y sale como mensaje cuando todo subió.
import type { File } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { nuevoN, subir } from './archivos';
import { con } from './conexion';

/** com: su propio comentario. mini: su miniatura (data:). */
export type Salida = { f: File; nombre: string; com: string; mini?: string };
export type Cosa = Salida & { n: number; p: number; ruta?: string };
/** sube · espera: ya subió y falta poder mandarlo · falla: hay que tocar Reintentar · enviado: se quita solo. */
export type Envio = { n: number; id: string; sala: string; cabeza: string; cosas: Cosa[]; estado: 'sube' | 'espera' | 'falla' | 'enviado'; msg: string };

let lista: Envio[] = [], corriendo = false;
const oyentes = new Set<() => void>();
const poner = (l: Envio[]) => { lista = l; for (const f of [...oyentes]) f(); };
const cual = (n: number) => lista.find((e) => e.n === n);
const cambia = (n: number, c: Partial<Envio>) => poner(lista.map((e) => (e.n === n ? { ...e, ...c } : e)));
const cambiaCosa = (n: number, k: number, c: Partial<Cosa>) => poner(lista.map((e) => (e.n === n ? { ...e, cosas: e.cosas.map((x) => (x.n === k ? { ...x, ...c } : x)) } : e)));
const conectado = (e: Envio) => con.estado === 'listo' && con.sala === e.sala;

/** Cada comentario va encima de su archivo; con varios, un renglón vacío deja claro cuál es de cuál. */
export const mensaje = (e: Pick<Envio, 'cabeza'> & { cosas: { com: string; ruta?: string }[] }) =>
  [e.cabeza, e.cosas.map((x) => [x.com, x.ruta].filter(Boolean).join('\n')).join(e.cosas.some((x) => x.com) ? '\n\n' : '\n')].filter(Boolean).join('\n');

/** seguro: la lista de chats acaba de llegar; si no está, es que se cerró. */
function salir(n: number, seguro = false) {
  const e = cual(n);
  if (!e || !conectado(e)) return;
  const s = con.sesiones.find((x) => x.id === e.id);
  if (!s) { if (seguro) cambia(n, { estado: 'falla', msg: 'Ese chat se cerró' }); return; }
  // Con una pregunta abierta no: el Enter la contestaría.
  if (s.estado === 'waiting') { if (e.msg !== PREGUNTA) cambia(n, { msg: PREGUNTA }); return; }
  const t = mensaje(e);
  if (!con.enviar({ t: 'texto', id: e.id, s: t, ya: !t.startsWith('/') })) return;
  cambia(n, { estado: 'enviado', msg: '' });
  setTimeout(() => poner(lista.filter((x) => x.n !== n)), 1500);
}
const PREGUNTA = 'Sale cuando contestes lo que pregunta Claude';

async function correr() {
  if (corriendo) return;
  corriendo = true;
  try {
    for (let e; (e = lista.find((x) => x.estado === 'sube' && conectado(x)));) {
      const { n, sala } = e, x = e.cosas.find((c) => !c.ruta);
      if (!x) { cambia(n, { estado: 'espera', msg: '' }); salir(n); continue; }
      if (e.msg) cambia(n, { msg: '' });
      // Al pasar a otro PC se detiene: nada de este puede subir al otro. Sigue al volver.
      const sigue = () => con.sala === sala && !!cual(n)?.cosas.some((c) => c.n === x.n);
      try {
        const ruta = await subir(x.f, x.nombre, (p) => { if (sigue()) cambiaCosa(n, x.n, { p }); }, sigue);
        if (!sigue()) { if (cual(n)) cambiaCosa(n, x.n, { p: 0 }); }
        else if (ruta) cambiaCosa(n, x.n, { p: 1, ruta }); else throw new Error('El PC no guardó el archivo');
      } catch (err) {
        if (!cual(n)) continue;
        cambiaCosa(n, x.n, { p: 0 });
        cambia(n, conectado(e) ? { estado: 'falla', msg: (err as Error).message } : { msg: 'Sin conexión: sigue al volver' });
      }
    }
  } finally { corriendo = false; }
}
con.oir((m) => {
  if (m.t !== 'sesiones') return;
  for (const e of lista) if (e.estado === 'espera') salir(e.n, true);
  correr();
});

export function mandar(id: string, cosas: Salida[], cabeza: string) {
  if (!cosas.length) return;
  poner([...lista, { n: nuevoN(), id, sala: con.sala, cabeza, cosas: cosas.map((x) => ({ ...x, n: nuevoN(), p: 0 })), estado: 'sube', msg: '' }]);
  correr();
}
/** Quita uno; sin ninguno, se cancela todo el mensaje. */
export function quitar(n: number, k: number) {
  const e = cual(n);
  if (!e || e.estado === 'enviado') return;
  const cosas = e.cosas.filter((x) => x.n !== k);
  if (cosas.length) cambia(n, { cosas }); else poner(lista.filter((x) => x.n !== n));
}
export function reintentar(n: number) { cambia(n, { estado: 'sube', msg: '' }); correr(); }
/** Hay algo en camino: la app no se puede recargar. */
export const enCamino = () => lista.some((e) => e.sala === con.sala && (e.estado === 'sube' || e.estado === 'espera'));

export function useEnvios(id: string) {
  const [, ver] = useState(0);
  useEffect(() => { const f = () => ver((x) => x + 1); oyentes.add(f); f(); return () => { oyentes.delete(f); }; }, []);
  return lista.filter((e) => e.id === id && e.sala === con.sala);
}

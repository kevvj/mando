// Los PC vinculados y cuál está elegido. La app se conecta a uno a la vez.
import * as SecureStore from 'expo-secure-store';
import { noAvisar } from './avisos';

export type Vinculo = { r: string; s: string; k: string };
/** n: el nombre que le puso el usuario; h: el que dice el propio PC. */
export type Pc = Vinculo & { n: string; h: string };
export type Pcs = { lista: Pc[]; cual: string }; // cual: la sala (s) del elegido
const LLAVE = 'pcs', VIEJA = 'vinculo';

export const nombrePc = (p?: Pc | null) => p?.n || p?.h || 'PC nuevo';
export const elegido = (x: Pcs) => x.lista.find((p) => p.s === x.cual) ?? x.lista[0] ?? null;
/** Cada PC tiene su propia llave de administrador: con una sola, activar el segundo dejaba sin permiso al primero. */
export const llaveAdmin = (s: string) => `admin-${s.slice(0, 20)}`;
const direccion = (v: Vinculo) => `${v.r}/cel/${v.s}`;
/** El PC del que salió una notificación. */
export const porDireccion = (x: Pcs, url: string) => x.lista.find((p) => direccion(p) === url);

/** Con uno que ya estaba (misma sala) se actualiza en vez de repetirse. reemplaza: la sala vieja de un PC que se vincula de nuevo; conserva su nombre. */
export function agregar(x: Pcs, v: Vinculo, reemplaza = ''): Pcs {
  const viejo = x.lista.find((p) => p.s === v.s) ?? x.lista.find((p) => p.s === reemplaza);
  const nuevo: Pc = { r: v.r, s: v.s, k: v.k, n: viejo?.n ?? '', h: viejo?.h ?? '' };
  const lista = viejo ? x.lista.map((p) => (p === viejo ? nuevo : p)).filter((p) => p === nuevo || (p.s !== v.s && p.s !== reemplaza)) : [...x.lista, nuevo];
  return { lista, cual: v.s };
}
/** Si se quita el elegido, sigue el primero que quede. */
export function quitar(x: Pcs, s: string): Pcs {
  const lista = x.lista.filter((p) => p.s !== s);
  return { lista, cual: x.cual === s ? lista[0]?.s ?? '' : x.cual };
}
export const cambiarPc = (x: Pcs, s: string, c: Partial<Pick<Pc, 'n' | 'h'>>): Pcs => ({ ...x, lista: x.lista.map((p) => (p.s === s ? { ...p, ...c } : p)) });

// De a una: dos cambios seguidos no pueden quedar guardados al revés.
let turno: Promise<unknown> = Promise.resolve();
const enTurno = <T,>(f: () => Promise<T>) => { const p = turno.then(f); turno = p.catch(() => {}); return p; };
export const guardarPcs = (x: Pcs) => enTurno(() => SecureStore.setItemAsync(LLAVE, JSON.stringify(x)));

/** La llave de administrador pasa a la sala nueva. */
export async function moverAdmin(de: string, a: string) {
  const g = await SecureStore.getItemAsync(de);
  if (g && !(await SecureStore.getItemAsync(a))) await SecureStore.setItemAsync(a, g);
}
export const cargarPcs = () => enTurno(async (): Promise<Pcs> => {
  const x = await SecureStore.getItemAsync(LLAVE);
  if (x) {
    const d = JSON.parse(x) as Pcs;
    return { lista: d.lista, cual: elegido(d)?.s ?? '' };
  }
  // Antes solo cabía un PC: sigue vinculado. Lo viejo se borra al final, cuando lo nuevo ya quedó guardado.
  const v = JSON.parse((await SecureStore.getItemAsync(VIEJA)) ?? 'null') as Vinculo | null;
  if (!v) return { lista: [], cual: '' };
  const d = agregar({ lista: [], cual: '' }, v);
  await moverAdmin('admin', llaveAdmin(v.s));
  await SecureStore.setItemAsync(LLAVE, JSON.stringify(d));
  await SecureStore.deleteItemAsync(VIEJA).catch(() => {});
  return d;
});
/** Al dejar un PC, el servicio de avisos deja de vigilarlo. */
export const dejarDeAvisar = noAvisar;

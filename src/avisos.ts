import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { Mando } from '../modules/mando-native/src';

type Lista = { id: string; titulo: string; estado: string; ruta?: string }[];
let pidiendo = false;
/** Mientras Claude trabaja, un servicio de Android sigue atento aunque se cierre la app, y avisa al terminar. */
export async function avisarAlTerminar(v: { r: string; s: string; k: string }, antes: Lista, lista: Lista) {
  // Android solo deja arrancar el servicio con la app a la vista.
  if (!Mando?.vigilar || pidiendo || AppState.currentState !== 'active' || !lista.some((s) => ['busy', 'shell', 'waiting'].includes(s.estado))) return;
  pidiendo = true;
  try {
    if (Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
    // Con el estado anterior, el servicio nota también un cambio que acaba de pasar.
    const estado = (s: Lista[0]) => { const e = antes.find((a) => a.id === s.id)?.estado ?? s.estado; return e === 'shell' ? 'busy' : e; };
    Mando.vigilar(`${v.r}/cel/${v.s}`, v.k, JSON.stringify(lista.map((s) => ({ id: s.id, titulo: s.titulo, ruta: s.ruta, estado: estado(s) }))));
  } catch {} finally { pidiendo = false; }
}
/** El chat que está en pantalla (o ninguno): de ese no se avisa, y su aviso se quita. */
export const viendoChat = (id: string) => { try { Mando?.viendo?.(id); } catch {} };
/** Llama a f con el chat (o la carpeta, si ya se cerró) de la notificación que se toque, también la que abrió la app. */
export function alTocarAviso(f: (d: { id: string; titulo: string; ruta: string; pc?: string }) => void) {
  if (!Mando?.destino) return () => {};
  const mirar = () => { try { const d = Mando?.destino?.(); if (d) f(d); } catch {} };
  mirar();
  const s = Mando.addListener('tocada', mirar);
  return () => s.remove();
}
/** Avisos sin sonido ni vibración; null si la app instalada todavía no lo sabe hacer. */
export const avisosCallados = () => { try { return Mando?.callados?.() ?? null; } catch { return null; } };
export const callarAvisos = (si: boolean) => { try { Mando?.callar?.(si); } catch {} };
export const noAvisar = () => { try { Mando?.dejar?.(); } catch {} };

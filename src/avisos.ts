import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { Mando } from '../modules/mando-native/src';

type Lista = { id: string; titulo: string; estado: string }[];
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
    Mando.vigilar(`${v.r}/cel/${v.s}`, v.k, JSON.stringify(lista.map((s) => ({ id: s.id, titulo: s.titulo, estado: estado(s) }))));
  } catch {} finally { pidiendo = false; }
}
/** El chat que está en pantalla (o ninguno): de ese no se avisa, y su aviso se quita. */
export const viendoChat = (id: string) => { try { Mando?.viendo?.(id); } catch {} };
export const noAvisar = () => { try { Mando?.dejar?.(); } catch {} };

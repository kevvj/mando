import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { Mando } from '../modules/mando-native/src';

type Lista = { id: string; titulo: string; estado: string }[];
let pidiendo = false;
/** Mientras Claude trabaja, un servicio de Android sigue atento aunque se cierre la app, y avisa al terminar. */
export async function avisarAlTerminar(v: { r: string; s: string; k: string }, antes: Lista, lista: Lista) {
  // Android solo deja arrancar el servicio con la app a la vista.
  if (!Mando?.vigilar || pidiendo || AppState.currentState !== 'active' || !lista.some((s) => s.estado === 'busy' || s.estado === 'waiting')) return;
  pidiendo = true;
  try {
    if (Number(Platform.Version) >= 33) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
    // Con el estado anterior, el servicio nota también un cambio que acaba de pasar.
    Mando.vigilar(`${v.r}/cel/${v.s}`, v.k, JSON.stringify(lista.map(({ id, titulo, estado }) => ({ id, titulo, estado: antes.find((a) => a.id === id)?.estado ?? estado }))));
  } catch {} finally { pidiendo = false; }
}
/** El chat que está en pantalla (o ninguno): de ese no se avisa, y su aviso se quita. */
export const viendoChat = (id: string) => { try { Mando?.viendo?.(id); } catch {} };
export const noAvisar = () => { try { Mando?.dejar?.(); } catch {} };

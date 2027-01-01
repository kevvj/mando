// Lo último de la galería del celular, para la tira de abajo de la cámara.
import { PermissionsAndroid, Platform } from 'react-native';
import { Mando } from '../modules/mando-native/src';

/** ms: lo que dura, si es video. */
export type Medio = { uri: string; clave: string; video: boolean; ms: number; tam: number };
const P = PermissionsAndroid.PERMISSIONS;
const api = Number(Platform.Version);
// Desde Android 14 se puede dar permiso solo a algunas fotos: también sirve.
const PIDE = api >= 34 ? [P.READ_MEDIA_IMAGES, P.READ_MEDIA_VIDEO, P.READ_MEDIA_VISUAL_USER_SELECTED] : api >= 33 ? [P.READ_MEDIA_IMAGES, P.READ_MEDIA_VIDEO] : [P.READ_EXTERNAL_STORAGE];

export const hayGaleria = () => !!Mando?.galeria;
export async function puedeGaleria() {
  for (const p of PIDE) if (await PermissionsAndroid.check(p)) return true;
  return false;
}
/** nunca: Android ya no vuelve a preguntar; solo se cambia en Ajustes. */
export async function pedirGaleria(): Promise<'si' | 'no' | 'nunca'> {
  const r = Object.values(await PermissionsAndroid.requestMultiple(PIDE));
  if (r.includes('granted')) return 'si';
  return r.includes('never_ask_again') ? 'nunca' : 'no';
}
export const ultimos = async (): Promise<Medio[]> => (await Mando?.galeria?.(80)) ?? [];
export const miniatura = async (m: Medio) => (await Mando?.miniatura?.(m.uri, m.clave)) ?? m.uri;

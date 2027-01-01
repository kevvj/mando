// Lo último de la galería del celular: la tira de la cámara y la cuadrícula.
import { File } from 'expo-file-system';
import { PermissionsAndroid, Platform, ToastAndroid } from 'react-native';
import { Mando } from '../modules/mando-native/src';
import { carpetaNueva } from './archivos';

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
export const ultimos = async (cuantos = 80): Promise<Medio[]> => (await Mando?.galeria?.(cuantos)) ?? [];
export const miniatura = async (m: Medio) => (await Mando?.miniatura?.(m.uri, m.clave)) ?? m.uri;

export const MAX = 50 * 1024 * 1024; // lo mismo que deja subir archivos.ts
export const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
/** Se copian a la app: expo-file-system no abre bien las direcciones de la galería. */
export async function copiar(l: Medio[]) {
  const g = l.filter((m) => m.tam <= MAX), r: File[] = [];
  if (g.length < l.length) ToastAndroid.show('Lo que pesa más de 50 MB no se puede enviar', ToastAndroid.SHORT);
  if (!g.length) return r;
  const d = carpetaNueva();
  for (const m of g) {
    const n = (Mando?.nombreArchivo?.(m.uri) || `${m.clave}.${m.video ? 'mp4' : 'jpg'}`).replace(/[\\/:*?"<>|%#]/g, '-');
    const f = new File(d, r.some((x) => x.name === n) ? `${r.length}-${n}` : n);
    await Mando!.copiarArchivo!(m.uri, f.uri);
    r.push(f);
  }
  return r;
}

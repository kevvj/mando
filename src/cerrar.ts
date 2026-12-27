import { ToastAndroid } from 'react-native';
import { con } from './conexion';
import { confirmarCierre } from './ui';

const MOTIVO: Record<string, string> = { busy: 'está trabajando', waiting: 'te necesita', shell: 'tiene algo en segundo plano' };
/** Por qué no se puede cerrar ahora; vacío si está en verde (lista). */
const motivo = (id: string) => {
  const estado = con.sesiones.find((s) => s.id === id)?.estado;
  return !estado || estado === 'idle' ? '' : MOTIVO[estado] ?? 'está ocupada';
};
/** Opción del menú: bloqueada mientras el chat no esté en verde. Se mira otra vez al confirmar, por si empezó a trabajar. */
export function cerrarPestana(id: string) {
  const m = motivo(id);
  return {
    label: m ? `Cerrar pestaña · ${m}` : 'Cerrar pestaña', peligro: true, bloqueada: !!m,
    onPress: () => confirmarCierre(() => {
      const ya = motivo(id);
      if (ya) ToastAndroid.show(`No se cerró: ${ya}`, ToastAndroid.SHORT); else con.enviar({ t: 'cerrar', id });
    }),
  };
}

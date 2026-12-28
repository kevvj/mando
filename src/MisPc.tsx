import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import type { Estado } from './conexion';
import { nombrePc, type Pc, type Pcs } from './pcs';
import { Btn, C, Hoja, Icono, Largo, Menu, Pedir } from './ui';

const COMO: Record<Estado, [string, string]> = { listo: ['Conectado', C.ok], conectando: ['Conectando…', C.dim], 'sin-pc': ['Apagado, suspendido o sin internet', C.aviso], rechazado: ['Hay que vincularlo de nuevo', C.mal] };
type Props = { pcs: Pcs; estado: Estado; cerrar: () => void; elegir: (s: string) => void; agregar: () => void; nombrar: (s: string, n: string) => void; quitar: (s: string) => void };
/** Los PC vinculados: se toca uno para pasar a ese. */
export default function MisPc({ pcs, estado, cerrar, elegir, agregar, nombrar, quitar }: Props) {
  const [de, setDe] = useState<Pc | null>(null);
  const [nombre, setNombre] = useState<Pc | null>(null);
  const preguntar = (p: Pc) => Alert.alert(`¿Quitar «${nombrePc(p)}»?`, 'Lo que esté abierto en ese PC sigue igual. Para volver a entrar tendrás que escanear su código otra vez.', [
    { text: 'Cancelar', style: 'cancel' }, { text: 'Quitar', style: 'destructive', onPress: () => quitar(p.s) },
  ]);
  return (<>
    <Hoja atras={cerrar}>
      <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>Mis PC</Text>
      <Largo contentContainerStyle={{ gap: 8 }}>
        {pcs.lista.map((p) => {
          const este = p.s === pcs.cual, [dice, color] = COMO[estado];
          return (
            <Pressable key={p.s} onPress={() => { cerrar(); if (!este) elegir(p.s); }} accessibilityState={{ selected: este }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.panel2, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1, borderColor: este ? C.claude : C.panel2, opacity: pressed ? 0.6 : 1 })}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: este ? '700' : '400' }} numberOfLines={1}>{nombrePc(p)}</Text>
                <Text style={{ color: este ? color : C.dim, fontSize: 13, marginTop: 2 }} numberOfLines={1}>{este ? dice : p.n && p.h && p.n !== p.h ? p.h : 'Toca para usarlo'}</Text>
              </View>
              <Pressable onPress={() => setDe(p)} hitSlop={14} accessibilityLabel={`Opciones de ${nombrePc(p)}`}><Icono n="puntos" size={20} color={C.dim} /></Pressable>
            </Pressable>
          );
        })}
      </Largo>
      {pcs.lista.length > 1 && <Text style={{ color: C.dim, fontSize: 13, lineHeight: 18 }}>Las notificaciones llegan solo del PC elegido.</Text>}
      <Btn primary label="Agregar otro PC" onPress={() => { cerrar(); agregar(); }} />
    </Hoja>
    {de && <Menu onClose={() => setDe(null)} items={[{ label: 'Cambiar nombre', onPress: () => setNombre(de) }, { label: 'Quitar este PC', peligro: true, onPress: () => preguntar(de) }]} />}
    {nombre && <Pedir titulo="Nombre del PC" valor={nombrePc(nombre)} onClose={() => setNombre(null)} onOk={(n) => nombrar(nombre.s, n)} />}
  </>);
}

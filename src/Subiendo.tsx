import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { quitar, reintentar, useEnvios } from './envios';
import { C, Icono } from './ui';

/** Lo que se está mandando: fijo debajo de la conversación hasta que sale, con su carga a la vista. */
export default function Subiendo({ id, listo: hay }: { id: string; listo: boolean }) {
  const l = useEnvios(id);
  if (!l.length) return null;
  return (
    <ScrollView style={e.todo} contentContainerStyle={{ gap: 6, paddingHorizontal: 10, paddingVertical: 6 }} keyboardShouldPersistTaps="always">
      {l.map((v) => (
        <View key={v.n} style={e.globo}>
          {v.cosas.map((x) => {
            const listo = !!x.ruta, pct = Math.round(x.p * 100);
            return (
              <View key={x.n} style={e.fila} accessibilityLabel={`${x.nombre}, ${listo ? 'subido' : `${pct} %`}`}>
                {x.mini ? <Image source={{ uri: x.mini }} style={e.mini} /> : <View style={[e.mini, e.doc]}><Icono n="clip" size={22} color={C.dim} /></View>}
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={{ color: x.com ? C.text : C.dim, fontSize: 15 }} numberOfLines={2} ellipsizeMode={x.com ? 'tail' : 'middle'}>{x.com || x.nombre}</Text>
                  <View style={e.barra}><View style={{ width: `${listo ? 100 : pct}%`, height: 4, borderRadius: 2, backgroundColor: listo ? C.ok : C.claude }} /></View>
                </View>
                <Text style={e.pct}>{listo ? '✓' : `${pct}%`}</Text>
                {v.estado !== 'enviado' && <Pressable onPress={() => quitar(v.n, x.n)} hitSlop={12} accessibilityLabel={`No mandar ${x.nombre}`}><Icono n="cerrar" size={18} color={C.dim} /></Pressable>}
              </View>
            );
          })}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 14 }}>
            <Text style={{ flexShrink: 1, color: v.estado === 'falla' ? C.mal : v.estado === 'enviado' ? C.ok : C.dim, fontSize: 12 }}>{v.estado === 'enviado' ? 'Enviado' : !hay && v.estado !== 'falla' ? 'Sin conexión: sigue al volver' : v.msg || 'Enviando…'}</Text>
            {v.estado === 'falla' && <Pressable onPress={() => reintentar(v.n)} hitSlop={12} accessibilityRole="button"><Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>Reintentar</Text></Pressable>}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}
const e = StyleSheet.create({
  todo: { flexGrow: 0, maxHeight: 210 },
  globo: { alignSelf: 'flex-end', width: '88%', backgroundColor: C.panel2, borderRadius: 16, padding: 10, gap: 8 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mini: { width: 48, height: 48, borderRadius: 8, backgroundColor: C.panel },
  doc: { alignItems: 'center', justifyContent: 'center' },
  barra: { height: 4, borderRadius: 2, backgroundColor: '#3a3a3a', overflow: 'hidden' },
  pct: { color: C.dim, fontSize: 13, minWidth: 34, textAlign: 'right', fontVariant: ['tabular-nums'] },
});

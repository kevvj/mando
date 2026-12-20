import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { con, type Carpeta, type Sesion } from './conexion';
import { Btn, C, Icono, Menu } from './ui';
import { appVersion } from './update';

const hace = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  return m < 2880 ? 'ayer' : `hace ${Math.round(m / 1440)} días`;
};
export const ESTADO: Record<string, [string, string]> = { busy: ['Trabajando', C.aviso], waiting: ['Te necesita', C.mal], idle: ['Lista', C.ok] };
const cache = new Map<string, Carpeta>();

type Props = {
  ruta: string; sesiones: Sesion[]; listo: boolean; abriendo: boolean;
  ir: (r: string) => void; atras: () => void; verChat: (id: string, titulo: string) => void;
  abrir: (ruta: string, sid?: string, titulo?: string) => void; olvidar: () => void;
};
export default function Explorador({ ruta, sesiones, listo, ir, atras, verChat, abrir, abriendo, olvidar }: Props) {
  const [d, setD] = useState<Carpeta | undefined>(cache.get(ruta));
  const [cargando, setCargando] = useState(false);
  const [archivos, setArchivos] = useState(false);
  const [menu, setMenu] = useState(false);
  const pedir = useCallback(() => { if (con.enviar({ t: 'dir', ruta })) setCargando(true); }, [ruta]);
  const cuantas = useRef(sesiones.length);

  useEffect(() => con.oir((m) => {
    if (m.t === 'dir') { cache.set(m.ruta, m); if (m.ruta === ruta) { setD(m); setCargando(false); } }
    if (m.t === 'error') setCargando(false);
  }), [ruta]);
  useEffect(() => { if (listo) pedir(); else setCargando(false); }, [listo, pedir]);
  useEffect(() => { if (cuantas.current !== sesiones.length) { cuantas.current = sesiones.length; pedir(); } }, [sesiones.length, pedir]);

  const nombre = ruta ? ruta.split('/').pop()! : 'Proyectos';
  const abiertas = sesiones.filter((s) => !ruta || s.ruta === ruta || s.ruta.startsWith(ruta + '/'));
  const guardadas = (d?.conversaciones ?? []).filter((c) => !sesiones.some((s) => s.sid === c.sid));

  return (
    <View style={{ flex: 1 }}>
      <View style={e.cab}>
        {ruta ? <Pressable onPress={atras} hitSlop={12} accessibilityLabel="Atrás" style={e.ic}><Icono n="atras" /></Pressable> : null}
        <View style={{ flex: 1 }}>
          <Text style={e.titulo} numberOfLines={1}>{nombre}</Text>
          {ruta.includes('/') && <Text style={e.sub} numberOfLines={1}>{ruta}</Text>}
        </View>
        {!ruta && <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={cargando && !!d} onRefresh={pedir} colors={['#000']} />}>
        {!!abiertas.length && <Text style={e.sec}>Abiertas ahora</Text>}
        {abiertas.map((s) => (
          <Fila key={s.id} icono="consola" titulo={s.titulo} sub={`${ESTADO[s.estado]?.[0] ?? 'Abierta'} · ${s.ruta || 'Proyectos'}`} punto={ESTADO[s.estado]?.[1] ?? C.dim} onPress={() => verChat(s.id, s.titulo)} />
        ))}
        {!d && listo && <ActivityIndicator color={C.text} style={{ marginTop: 40 }} />}
        {!!d?.carpetas.length && <Text style={e.sec}>{ruta ? 'Carpetas' : 'Tus proyectos'}</Text>}
        {d?.carpetas.map((c) => <Fila key={c} icono="carpeta" titulo={c} onPress={() => ir(ruta ? `${ruta}/${c}` : c)} />)}
        {!!guardadas.length && <Text style={e.sec}>Conversaciones en {nombre}</Text>}
        {guardadas.map((c) => (
          <Fila key={c.sid} icono="chat" titulo={c.titulo} sub={c.otraConsola ? 'Abierta en otra consola del PC' : hace(c.fecha)} onPress={() => !abriendo && abrir(ruta, c.sid, c.titulo)} />
        ))}
        {!!d?.archivos.length && (
          <Pressable onPress={() => setArchivos(!archivos)}><Text style={e.sec}>{archivos ? 'Ocultar archivos' : `Ver archivos (${d.archivos.length})`}</Text></Pressable>
        )}
        {archivos && d?.archivos.map((a) => <Text key={a} style={e.arch}>{a}</Text>)}
      </ScrollView>
      <View style={e.pie}>
        <Btn primary label={abriendo ? 'Abriendo…' : ruta ? `Nueva conversación en ${nombre}` : 'Nueva conversación'} onPress={() => { if (!abriendo && listo) abrir(ruta); }} style={!listo || abriendo ? { opacity: 0.4 } : undefined} />
      </View>
      {menu && <Menu onClose={() => setMenu(false)} items={[{ label: `PC: ${con.pc || 'sin conexión'} · Mando v${appVersion}`, onPress: () => {} }, { label: 'Desvincular este PC', peligro: true, onPress: olvidar }]} />}
    </View>
  );
}
function Fila({ icono, titulo, sub, punto, onPress }: { icono: 'carpeta' | 'chat' | 'consola'; titulo: string; sub?: string; punto?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [e.fila, pressed && { backgroundColor: C.panel2 }]}>
      <Icono n={icono} size={20} color={C.dim} />
      <View style={{ flex: 1 }}>
        <Text style={e.ft} numberOfLines={2}>{titulo}</Text>
        {!!sub && <Text style={e.sub} numberOfLines={1}>{sub}</Text>}
      </View>
      {punto ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: punto }} /> : <Icono n="ir" size={16} color={C.dim} />}
    </Pressable>
  );
}
const e = StyleSheet.create({
  cab: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, minHeight: 60 },
  ic: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  titulo: { color: C.text, fontSize: 24, fontWeight: '700' },
  sub: { color: C.dim, fontSize: 13, marginTop: 2 },
  sec: { color: C.dim, fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 6, paddingVertical: 4 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.panel, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 8, minHeight: 54 },
  ft: { color: C.text, fontSize: 16 },
  arch: { color: C.dim, fontFamily: 'monospace', fontSize: 13, padding: 4 },
  pie: { padding: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line },
});

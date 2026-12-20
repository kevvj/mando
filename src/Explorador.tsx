import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { activarAdmin } from './Admin';
import { con, type Carpeta, type Limite, type Sesion } from './conexion';
import Muneco from './Muneco';
import { Barra, Btn, C, confirmarCierre, Icono, Menu, Pedir } from './ui';
import { appVersion } from './update';

export const ESTADO: Record<string, [string, string]> = { busy: ['Trabajando', C.aviso], waiting: ['Te necesita', C.mal], idle: ['Lista', C.ok], shell: ['En segundo plano', C.dim] };
const cache = new Map<string, Carpeta>();

type Props = {
  ruta: string; sesiones: Sesion[]; listo: boolean; abriendo: boolean;
  ir: (r: string) => void; atras: () => void; verChat: (id: string, titulo: string) => void;
  abrir: (ruta: string) => void; olvidar: () => void;
};
export default function Explorador({ ruta, sesiones, listo, ir, atras, verChat, abrir, abriendo, olvidar }: Props) {
  const [d, setD] = useState<Carpeta | undefined>(cache.get(ruta));
  const [cargando, setCargando] = useState(false);
  const [archivos, setArchivos] = useState(false);
  const [menu, setMenu] = useState(false);
  const pedir = useCallback(() => { if (con.enviar({ t: 'dir', ruta })) setCargando(true); }, [ruta]);
  const [de, setDe] = useState<Sesion | null>(null);
  const [nombrar, setNombrar] = useState<Sesion | null>(null);

  useEffect(() => con.oir((m) => {
    if (m.t === 'dir') { cache.set(m.ruta, m); if (m.ruta === ruta) { setD(m); setCargando(false); } }
    if (m.t === 'error') setCargando(false);
  }), [ruta]);
  useEffect(() => { if (listo) pedir(); else setCargando(false); }, [listo, pedir]);

  const nombre = ruta ? ruta.split('/').pop()! : 'Proyectos';

  return (
    <View style={{ flex: 1 }}>
      <View style={e.cab}>
        {ruta ? <Pressable onPress={atras} hitSlop={12} accessibilityLabel="Atrás" style={e.ic}><Icono n="atras" /></Pressable> : null}
        <View style={{ flex: 1 }}>
          <Text style={e.titulo} numberOfLines={1}>{nombre}</Text>
          {ruta.includes('/') && <Text style={e.sub} numberOfLines={1}>{ruta}</Text>}
        </View>
        {!ruta && <Muneco alto={36} estado={listo ? ['waiting', 'busy', 'shell'].find((x) => sesiones.some((s) => s.estado === x)) ?? 'idle' : ''} />}
        {!ruta && <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={cargando && !!d} onRefresh={pedir} colors={['#000']} />}>
        {!ruta && <Uso />}
        {!!sesiones.length && <Text style={e.sec}>Abiertas ahora</Text>}
        {sesiones.map((s) => (
          <Fila key={s.id} icono="consola" titulo={s.titulo} sub={`${ESTADO[s.estado]?.[0] ?? 'Abierta'} · ${s.ruta || 'Proyectos'}`} punto={ESTADO[s.estado]?.[1] ?? C.dim} onPress={() => verChat(s.id, s.titulo)} onMas={() => setDe(s)} />
        ))}
        {!d && listo && <ActivityIndicator color={C.text} style={{ marginTop: 40 }} />}
        {!!d?.carpetas.length && <Text style={e.sec}>{ruta ? 'Carpetas' : 'Tus proyectos'}</Text>}
        {d?.carpetas.map((c) => <Fila key={c} icono="carpeta" titulo={c} onPress={() => ir(ruta ? `${ruta}/${c}` : c)} />)}
        {!!d?.archivos.length && (
          <Pressable onPress={() => setArchivos(!archivos)}><Text style={e.sec}>{archivos ? 'Ocultar archivos' : `Ver archivos (${d.archivos.length})`}</Text></Pressable>
        )}
        {archivos && d?.archivos.map((a) => <Text key={a} style={e.arch}>{a}</Text>)}
      </ScrollView>
      <View style={e.pie}>
        <Btn primary label={abriendo ? 'Abriendo…' : ruta ? `Nueva conversación en ${nombre}` : 'Nueva conversación'} onPress={() => { if (!abriendo && listo) abrir(ruta); }} style={!listo || abriendo ? { opacity: 0.4 } : undefined} />
      </View>
      {de && <Menu onClose={() => setDe(null)} items={[
        ...(con.version >= 2 ? [{ label: 'Cambiar nombre', onPress: () => setNombrar(de) }] : []),
        { label: 'Cerrar pestaña', peligro: true, onPress: () => confirmarCierre(() => { con.enviar({ t: 'cerrar', id: de.id }); }) },
      ]} />}
      {nombrar && <Pedir titulo="Nombre de la pestaña" valor={nombrar.titulo} onClose={() => setNombrar(null)} onOk={(s) => { con.enviar({ t: 'nombre', id: nombrar.id, s }); }} />}
      {menu && <Menu onClose={() => setMenu(false)} items={[{ label: `PC: ${con.pc || 'sin conexión'} · Mando v${appVersion}`, onPress: () => {} }, ...(listo && con.version >= 5 ? [{ label: 'Aprobar cosas de administrador', onPress: activarAdmin }] : []), { label: 'Desvincular este PC', peligro: true, onPress: olvidar }]} />}
    </View>
  );
}
/** Lo gastado del plan de Claude. Los datos llegan cada vez que un chat responde. */
function Uso() {
  const u = useSyncExternalStore(con.alCambiar, () => con.uso);
  if (!u.cinco && !u.semana) return null;
  const una = (titulo: string, l: Limite | undefined, conDia: boolean) => {
    if (!l) return null;
    const fin = (l.resets_at ?? 0) * 1000, paso = !!fin && fin < Date.now(), p = paso ? 0 : l.used_percentage, d = new Date(fin);
    const hora = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, dia = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()];
    return (
      <View style={{ flex: 1, gap: 7 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{titulo} · {Math.round(p)}%</Text>
        <Barra p={p / 100} color={p >= 90 ? C.mal : p >= 70 ? C.aviso : C.ok} />
        <Text style={{ color: C.dim, fontSize: 12 }}>{!fin ? ' ' : paso ? 'Ya se reinició' : `Reinicia ${conDia ? dia + ' ' : ''}${hora}`}</Text>
      </View>
    );
  };
  return <View style={{ flexDirection: 'row', gap: 18, backgroundColor: C.panel, borderRadius: 14, padding: 16 }}>{una('5 horas', u.cinco, false)}{una('Semana', u.semana, true)}</View>;
}
function Fila({ icono, titulo, sub, punto, onPress, onMas }: { icono: 'carpeta' | 'consola'; titulo: string; sub?: string; punto?: string; onPress: () => void; onMas?: () => void }) {
  return (
    <Pressable onPress={onPress} onLongPress={onMas} style={({ pressed }) => [e.fila, pressed && { backgroundColor: C.panel2 }]}>
      <Icono n={icono} size={20} color={C.dim} />
      <View style={{ flex: 1 }}>
        <Text style={e.ft} numberOfLines={2}>{titulo}</Text>
        {!!sub && <Text style={e.sub} numberOfLines={1}>{sub}</Text>}
      </View>
      {punto ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: punto }} /> : <Icono n="ir" size={16} color={C.dim} />}
      {onMas && <Pressable onPress={onMas} hitSlop={14} accessibilityLabel="Opciones de la pestaña"><Icono n="puntos" size={20} color={C.dim} /></Pressable>}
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

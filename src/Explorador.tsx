import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, Easing, FlatList, PanResponder, Pressable, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { abrirAdmin } from './Admin';
import { avisosCallados, callarAvisos } from './avisos';
import { con, type Carpeta, type Limite, type Sesion } from './conexion';
import Muneco from './Muneco';
import { cerrarPestana } from './cerrar';
import { Barra, Btn, C, Icono, Menu, Pedir } from './ui';
import { appVersion, avanceFondo } from './update';

export const ESTADO: Record<string, [string, string]> = { busy: ['Trabajando', C.aviso], waiting: ['Te necesita', C.mal], idle: ['Lista', C.ok], shell: ['En segundo plano', C.dim] };
const cache = new Map<string, Carpeta>();
/** Las carpetas son del PC elegido. */
export const olvidarCarpetas = () => cache.clear();

/** Silenciar los avisos o devolverles el sonido. */
function menuSonido() {
  const callados = avisosCallados();
  if (callados === null) return [];
  return [{ label: callados ? 'Activar sonido de notificaciones' : 'Silenciar notificaciones', onPress: () => {
    callarAvisos(!callados);
    ToastAndroid.show(callados ? 'Las notificaciones vuelven a sonar' : 'Las notificaciones ya no suenan', ToastAndroid.SHORT);
  } }];
}

/** Cuándo fue: «14:05» si es de hoy, «ayer» o «3 dic». */
function cuando(ms: number) {
  const d = new Date(ms), hoy = new Date(), ayer = new Date();
  ayer.setDate(hoy.getDate() - 1);
  if (d.toDateString() === hoy.toDateString()) return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === ayer.toDateString()) return 'ayer';
  return `${d.getDate()} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][d.getMonth()]}`;
}

type Props = {
  ruta: string; sesiones: Sesion[]; listo: boolean; abriendo: boolean;
  /** Nombre del PC elegido; varios: hay más de uno. */
  pc: string; varios: boolean; verPcs: () => void;
  ir: (r: string) => void; atras: () => void; verChat: (id: string, titulo: string) => void;
  abrir: (ruta: string, ultima?: Carpeta['ultima']) => void; carga: (si: boolean) => void; halando: (si: boolean) => void;
};
/** Un renglón de la lista. Solo se dibujan los que están cerca de la pantalla. */
type Renglon = { k: string } & ({ t: 'uso' } | { t: 'hueco' } | { t: 'sec'; s: string } | { t: 'ver'; s: string } | { t: 'sesion'; s: Sesion } | { t: 'carpeta'; s: string } | { t: 'archivo'; s: string });
export default function Explorador({ ruta, sesiones, listo, ir, atras, verChat, abrir, abriendo, pc, varios, verPcs, carga, halando }: Props) {
  const [d, setD] = useState<Carpeta | undefined>(cache.get(ruta));
  const [cargando, setCargando] = useState(false);
  const [archivos, setArchivos] = useState(false);
  const [menu, setMenu] = useState(false);
  const pedir = useCallback(() => { if (con.enviar({ t: 'dir', ruta })) setCargando(true); }, [ruta]);
  const [de, setDe] = useState<Sesion | null>(null);
  const [nombrar, setNombrar] = useState<Sesion | null>(null);

  useEffect(() => con.oir((m) => {
    if (m.t === 'dir') { cache.set(m.ruta, m); if (m.ruta === ruta) { setD(m); setCargando(false); contestar(true); } }
    if (m.t === 'error') { setCargando(false); contestar(false); }
  }), [ruta]);
  useEffect(() => { if (listo) pedir(); else setCargando(false); }, [listo, pedir]);

  // Al abrir o cerrar un chat cambia cuál es la última que se puede continuar.
  const abiertas = sesiones.map((s) => s.sid).sort().join(), antes = useRef(abiertas);
  useEffect(() => { if (antes.current !== abiertas) { antes.current = abiertas; if (listo) pedir(); } }, [abiertas]);

  useEffect(() => { carga(cargando); return () => carga(false); }, [cargando]);
  // Recargar al halar: pide la carpeta otra vez y espera la respuesta (máx. 8 s).
  // Dice false si no llegó (sin conexión): la barrita no llega al final.
  const listoR = useRef<((bien: boolean) => void) | null>(null);
  const contestar = (bien: boolean) => { listoR.current?.(bien); listoR.current = null; };
  useEffect(() => () => contestar(false), [ruta]);
  const recargar = () => new Promise<boolean>((r) => {
    if (!con.enviar({ t: 'dir', ruta })) return r(false);
    setCargando(true); listoR.current = r; setTimeout(() => r(false), 8000);
  });

  const renglones = useMemo(() => {
    const r: Renglon[] = [];
    if (!ruta) r.push({ k: 'uso', t: 'uso' });
    if (sesiones.length) r.push({ k: 'sec-s', t: 'sec', s: 'Abiertas ahora' }, ...sesiones.map((s) => ({ k: 's' + s.id, t: 'sesion' as const, s })));
    if (!d) r.push({ k: 'sec-c', t: 'sec', s: ruta ? 'Carpetas' : 'Tus proyectos' }, ...[0, 1, 2, 3, 4, 5].map((i) => ({ k: 'h' + i, t: 'hueco' as const })));
    if (d?.carpetas.length) r.push({ k: 'sec-c', t: 'sec', s: ruta ? 'Carpetas' : 'Tus proyectos' }, ...d.carpetas.map((s) => ({ k: 'c' + s, t: 'carpeta' as const, s })));
    if (d?.archivos.length) r.push({ k: 'ver', t: 'ver', s: archivos ? 'Ocultar archivos' : `Ver archivos (${d.archivos.length})` });
    if (archivos && d) r.push(...d.archivos.map((s) => ({ k: 'a' + s, t: 'archivo' as const, s })));
    return r;
  }, [ruta, sesiones, d, archivos]);
  const pinta = ({ item: x }: { item: Renglon }) => {
    switch (x.t) {
      case 'uso': return <Uso />;
      case 'hueco': return <View style={[e.fila, { opacity: 0.6 }]}><View style={[e.relleno, { width: 20 }]} /><View style={[e.relleno, { width: '45%' }]} /></View>;
      case 'sec': return <Text style={e.sec}>{x.s}</Text>;
      case 'ver': return <Pressable onPress={() => setArchivos(!archivos)}><Text style={e.sec}>{x.s}</Text></Pressable>;
      case 'archivo': return <Text style={e.arch}>{x.s}</Text>;
      case 'carpeta': return <Fila icono="carpeta" titulo={x.s} onPress={() => ir(ruta ? `${ruta}/${x.s}` : x.s)} />;
      case 'sesion': return <Fila icono="consola" titulo={x.s.titulo} sub={`${ESTADO[x.s.estado]?.[0] ?? 'Abierta'} · ${x.s.ruta || 'Proyectos'}`} punto={ESTADO[x.s.estado]?.[1] ?? C.dim} onPress={() => verChat(x.s.id, x.s.titulo)} onMas={() => setDe(x.s)} />;
    }
  };

  // En la carpeta principal, solo el botón de siempre.
  const ultima = ruta ? d?.ultima : undefined, apagado = !listo || abriendo ? { opacity: 0.4 } : undefined;
  const toca = (u?: Carpeta['ultima']) => { if (!abriendo && listo) abrir(ruta, u); };
  const nombre = ruta ? ruta.split('/').pop()! : 'Proyectos';

  return (
    <View style={{ flex: 1 }}>
      <View style={e.cab}>
        {ruta ? <Pressable onPress={atras} hitSlop={12} accessibilityLabel="Atrás" style={e.ic}><Icono n="atras" /></Pressable> : null}
        <View style={{ flex: 1 }}>
          <Text style={e.titulo} numberOfLines={1}>{nombre}</Text>
          {ruta.includes('/') && <Text style={e.sub} numberOfLines={1}>{ruta}</Text>}
          {!ruta && varios && <Text onPress={verPcs} accessibilityRole="button" accessibilityLabel={`En ${pc}. Cambiar de PC`} style={[e.sub, { paddingBottom: 4 }]} numberOfLines={1}>{pc} ▾</Text>}
        </View>
        {!ruta && <Muneco alto={36} estado={listo ? ['waiting', 'busy', 'shell'].find((x) => sesiones.some((s) => s.estado === x)) ?? 'idle' : ''} />}
        {!ruta && <Pressable onPress={() => setMenu(true)} hitSlop={12} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>}
      </View>
      <Halar recargar={recargar} halando={halando}>
        {(p) => (
          <FlatList
            {...p} data={renglones} renderItem={pinta} keyExtractor={(x) => x.k} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 24 }}
            initialNumToRender={14} maxToRenderPerBatch={12} windowSize={7} overScrollMode="never" scrollEventThrottle={16}
          />
        )}
      </Halar>
      <View style={e.pie}>
        {ultima ? (
          <>
            <Text style={[e.sub, { marginTop: 0, marginBottom: 10 }]} numberOfLines={1}>Última ({cuando(ultima.fecha)}): {ultima.titulo}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Nueva" onPress={() => toca()} style={{ flex: 1, ...apagado }} />
              <Btn primary label={abriendo ? 'Abriendo…' : 'Continuar'} onPress={() => toca(ultima)} style={{ flex: 1, ...apagado }} />
            </View>
          </>
        ) : <Btn primary label={abriendo ? 'Abriendo…' : ruta ? `Nueva conversación en ${nombre}` : 'Nueva conversación'} onPress={() => toca()} style={apagado} />}
      </View>
      {de && <Menu onClose={() => setDe(null)} items={[
        ...(con.version >= 2 ? [{ label: 'Cambiar nombre', onPress: () => setNombrar(de) }] : []),
        cerrarPestana(de.id),
      ]} />}
      {nombrar && <Pedir titulo="Nombre de la pestaña" valor={nombrar.titulo} onClose={() => setNombrar(null)} onOk={(s) => { con.enviar({ t: 'nombre', id: nombrar.id, s }); }} />}
      {menu && <Menu onClose={() => setMenu(false)} items={[{ label: varios ? `Mis PC · ${pc}` : 'Mis PC', onPress: verPcs }, ...(listo && con.version >= 5 ? [{ label: con.ajustes.sinPermisos ? 'Administrador · sin pedir permisos' : 'Administrador', onPress: abrirAdmin }] : []), ...menuSonido(), { label: `Mando v${appVersion}`, onPress: () => {} }]} />}
    </View>
  );
}
// Halar hacia abajo (estando arriba del todo) recarga, igual que en withlove: la página baja con el dedo, arriba dice
// «Suelta para recargar», y una barrita delgada se va llenando de izquierda a derecha; llega al final cuando terminó.
// En Android, si la lista es más larga que la pantalla, la lista se queda con el gesto y esto no se entera (por eso
// "solo bajaba en algunos casos"). Por eso, arriba del todo la lista no se desplaza sola: el gesto lo maneja esto,
// hacia abajo recarga y hacia arriba mueve la lista a mano (con impulso); ya abajo, la lista vuelve a desplazarse sola.
const UMBRAL = 64; // cuánto hay que bajar la página para que recargue
type Lista = { scrollEnabled: boolean; onScroll: (ev: { nativeEvent: { contentOffset: { y: number } } }) => void; ref: (l: { scrollToOffset: (o: { offset: number; animated?: boolean }) => void } | null) => void };
function Halar({ recargar, halando, children }: { recargar: () => Promise<boolean>; halando: (si: boolean) => void; children: (p: Lista) => ReactNode }) {
  const [enCima, setEnCima] = useState(true);
  const [ocupado, setOcupado] = useState(false); // mientras recarga la lista se desplaza normal, si no quedaría trabada
  const bajando = useSyncExternalStore(avanceFondo.oir, avanceFondo.valor) !== null; // la de actualizar tapa esta
  useEffect(() => { halando(ocupado); return () => halando(false); }, [ocupado]);
  const arriba = useRef(true);
  const lista = useRef<{ scrollToOffset: (o: { offset: number; animated?: boolean }) => void } | null>(null);
  const cargando = useRef(false);
  const baja = useRef(new Animated.Value(0)).current; // cuánto bajó la página (px)
  const avance = useRef(new Animated.Value(0)).current; // barrita: 0 a 1
  const verBarra = useRef(new Animated.Value(0)).current;
  const [texto, setTexto] = useState('Hala para recargar');
  const volverArriba = () => Animated.spring(baja, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
  const hacer = async () => {
    cargando.current = true; setOcupado(true); setTexto('Recargando…');
    Animated.spring(baja, { toValue: 44, useNativeDriver: false, bounciness: 0 }).start();
    verBarra.setValue(1);
    Animated.timing(avance, { toValue: 0.85, duration: 2500, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    const t0 = Date.now();
    let bien = false;
    try { bien = await recargar(); } catch {}
    await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - t0))));
    avance.stopAnimation();
    const terminar = () => {
      Animated.timing(verBarra, { toValue: 0, duration: 250, useNativeDriver: false }).start(() => { avance.setValue(0); cargando.current = false; setOcupado(false); setTexto('Hala para recargar'); });
      volverArriba();
    };
    if (!bien) { setTexto('No se pudo recargar'); setTimeout(terminar, 1200); return; }
    Animated.timing(avance, { toValue: 1, duration: 250, easing: Easing.out(Easing.quad), useNativeDriver: false }).start(terminar);
  };
  const hacerR = useRef(hacer); hacerR.current = hacer;
  const ponerArriba = (si: boolean) => { if (arriba.current !== si) { arriba.current = si; setEnCima(si); } };
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => !cargando.current && arriba.current && Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => {
      if (g.dy < 0) { baja.setValue(0); lista.current?.scrollToOffset({ offset: -g.dy, animated: false }); return; }
      const y = Math.min(120, g.dy * 0.5); // con resistencia, como si pesara
      baja.setValue(y);
      setTexto(y >= UMBRAL ? 'Suelta para recargar' : 'Hala para recargar');
    },
    onPanResponderRelease: (_, g) => {
      if (g.dy < 0) { // hacia arriba: sigue con el impulso del dedo y la lista vuelve a desplazarse sola
        lista.current?.scrollToOffset({ offset: -g.dy + Math.max(0, -g.vy) * 350, animated: true });
        return;
      }
      if (Math.min(120, g.dy * 0.5) >= UMBRAL) hacerR.current(); else volverArriba();
    },
    onPanResponderTerminate: () => { if (!cargando.current) volverArriba(); },
  })).current;
  return (
    <View style={{ flex: 1, overflow: 'hidden' }} {...pan.panHandlers}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 44, alignItems: 'center', justifyContent: 'center', opacity: baja.interpolate({ inputRange: [0, 30, 44], outputRange: [0, 0, 1], extrapolate: 'clamp' }) }}>
        <Text style={{ color: C.dim, fontSize: 13 }}>{texto}</Text>
      </Animated.View>
      <Animated.View style={{ flex: 1, transform: [{ translateY: baja }] }}>
        {children({ scrollEnabled: !enCima || ocupado, ref: (l) => { lista.current = l; }, onScroll: (ev) => ponerArriba(ev.nativeEvent.contentOffset.y <= 1) })}
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, opacity: bajando ? 0 : verBarra }}>
        <Animated.View style={{ height: 3, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: C.claude, width: avance.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      </Animated.View>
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
  relleno: { height: 14, borderRadius: 7, backgroundColor: C.panel2 },
  pie: { padding: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line },
});

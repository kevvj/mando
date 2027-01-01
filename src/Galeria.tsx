// Las fotos y videos del celular en cuadrícula, dentro de Mando. Un toque elige una; «Seleccionar» o mantener pulsado elige varias.
import type { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, FlatList, Image, Keyboard, Linking, PanResponder, Pressable, StyleSheet, Text, ToastAndroid, useWindowDimensions, View } from 'react-native';
import { elegir } from './archivos';
import { copiar, miniatura, pedirGaleria, puedeGaleria, reloj, ultimos, type Medio } from './galeria-datos';
import { Btn, C, Icono } from './ui';

export const LADO = 66;
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.SHORT);

export function Mini({ m, orden, lado = LADO, onPress, onLongPress }: { m: Medio; orden: number; lado?: number; onPress: () => void; onLongPress: () => void }) {
  const [uri, setUri] = useState('');
  useEffect(() => { let vivo = true; miniatura(m).then((u) => { if (vivo) setUri(u); }, () => {}); return () => { vivo = false; }; }, [m.clave]);
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityLabel={`${m.video ? 'Video' : 'Foto'} de la galería${orden ? ', elegida' : ''}`} style={({ pressed }) => [e.mini, { width: lado, height: lado }, pressed && { opacity: 0.6 }]}>
      {!!uri && <Image source={{ uri }} resizeMethod="resize" style={{ width: lado, height: lado }} />}
      {m.video && <Text style={e.dura}>{reloj(m.ms / 1000)}</Text>}
      {orden > 0 && <View style={e.elegida}><Text style={e.num}>{orden}</Text></View>}
    </Pressable>
  );
}

type Eleccion = [Medio[], (f: (l: Medio[]) => Medio[]) => void];
/** y: cuánto está bajada; quien la pone la sube con el dedo y aquí se baja desde la barra de arriba. eleccion: la misma de la tira de la cámara. */
export default function Galeria({ onArchivos, onCerrar, y, eleccion }: { onArchivos: (l: File[]) => void; onCerrar: () => void; y?: Animated.Value; eleccion?: Eleccion }) {
  const [medios, setMedios] = useState<Medio[] | null | undefined>(undefined); // undefined: cargando; null: sin permiso
  const propia = useState<Medio[]>([]);
  const [elegidos, setElegidos] = eleccion ?? propia;
  const [varias, setVarias] = useState(false);
  const eligiendo = varias || elegidos.length > 0;
  const soltar = () => { setVarias(false); setElegidos(() => []); };
  const [copia, setCopia] = useState(false);
  const ocupada = useRef(false);
  const vivo = useRef(true);
  const ancho = useWindowDimensions().width;
  const cols = Math.max(3, Math.floor(ancho / 110));
  const lado = (ancho - 2 * (cols - 1)) / cols;

  const atras = useRef(() => {});
  atras.current = () => { if (eligiendo) soltar(); else onCerrar(); };
  const cargar = async () => {
    try { const l = await puedeGaleria() ? await ultimos(1500) : null; if (vivo.current) setMedios(l); } catch { if (vivo.current) setMedios([]); }
  };
  const permitir = async () => { if (await pedirGaleria() === 'nunca') Linking.openSettings(); await cargar(); };
  useEffect(() => {
    vivo.current = true;
    Keyboard.dismiss();
    (async () => { if (!await puedeGaleria()) await pedirGaleria(); await cargar(); })();
    const b = BackHandler.addEventListener('hardwareBackPress', () => { atras.current(); return true; });
    const a = AppState.addEventListener('change', (x) => { if (x === 'active') cargar(); });
    return () => { vivo.current = false; b.remove(); a.remove(); };
  }, []);

  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  const volver = () => { if (y) Animated.timing(y, { toValue: 0, duration: 160, useNativeDriver: true }).start(); };
  const bajar = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => !!y && g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => y?.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => { if (g.dy > 110 || g.vy > 0.5) cerrar.current(); else volver(); },
    onPanResponderTerminate: volver,
  })).current;

  const entregar = async (sacar: () => Promise<File[]>, error?: string) => {
    if (ocupada.current) return;
    ocupada.current = true; setCopia(true);
    try { const r = await sacar(); if (r.length && vivo.current) onArchivos(r); } catch (x) { if (vivo.current) aviso(error ?? (x as Error).message); }
    ocupada.current = false;
    if (vivo.current) setCopia(false);
  };
  const usar = (l: Medio[]) => entregar(() => copiar(l), 'No se pudo abrir');
  const marcar = (m: Medio) => setElegidos((l) => (l.some((x) => x.uri === m.uri) ? l.filter((x) => x.uri !== m.uri) : [...l, m]));

  return (
    <Animated.View style={[e.todo, y && { transform: [{ translateY: y }] }]} accessibilityViewIsModal>
      <View {...bajar.panHandlers}>
      {y && <View style={e.asa} />}
      <View style={e.arriba}>
        <Pressable onPress={onCerrar} accessibilityLabel="Cerrar la galería" style={e.ic}><Icono n="cerrar" size={26} /></Pressable>
        <Text style={e.titulo} numberOfLines={1}>{elegidos.length ? `${elegidos.length} ${elegidos.length > 1 ? 'elegidas' : 'elegida'}` : varias ? 'Toca las que quieras' : 'Galería'}</Text>
        {!!medios?.length && <Pressable onPress={() => (eligiendo ? soltar() : setVarias(true))} accessibilityRole="button" style={e.sel}><Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{eligiendo ? 'Cancelar' : 'Seleccionar'}</Text></Pressable>}
        <Pressable onPress={() => entregar(elegir)} accessibilityLabel="Elegir otro tipo de archivo" style={e.ic}><Icono n="carpeta" size={24} color={C.dim} /></Pressable>
      </View>
      </View>
      {medios?.length ? (
        <FlatList
          key={cols} data={medios} numColumns={cols} keyExtractor={(m) => m.uri} extraData={elegidos} columnWrapperStyle={{ gap: 2 }} contentContainerStyle={{ gap: 2 }} initialNumToRender={8} windowSize={5}
          renderItem={({ item: m }) => <Mini m={m} lado={lado} orden={elegidos.findIndex((x) => x.uri === m.uri) + 1} onPress={() => (eligiendo ? marcar(m) : usar([m]))} onLongPress={() => marcar(m)} />}
        />
      ) : (
        <View style={e.sin}>
          {medios === undefined ? <ActivityIndicator color={C.dim} /> : <Text style={e.texto}>{medios ? 'No hay fotos ni videos.' : 'Mando necesita permiso para ver tus fotos.'}</Text>}
          {medios === null && <Btn primary label="Dar permiso" onPress={permitir} />}
        </View>
      )}
      {elegidos.length > 0 && <View style={{ padding: 10 }}><Btn primary label={`Seguir con ${elegidos.length}`} onPress={() => usar(elegidos)} /></View>}
      {copia && <View style={e.copia}><ActivityIndicator size="large" color={C.text} /></View>}
    </Animated.View>
  );
}
const e = StyleSheet.create({
  todo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, zIndex: 30 },
  arriba: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
  asa: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.dim, marginTop: 8 },
  sel: { height: 52, justifyContent: 'center', paddingHorizontal: 10 },
  titulo: { flex: 1, color: C.text, fontSize: 18, fontWeight: '600' },
  ic: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  mini: { borderRadius: 4, overflow: 'hidden', backgroundColor: C.panel2 },
  dura: { position: 'absolute', right: 3, bottom: 3, color: '#fff', fontSize: 11, backgroundColor: '#000A', borderRadius: 4, paddingHorizontal: 4 },
  elegida: { ...StyleSheet.absoluteFill, backgroundColor: '#0009', borderWidth: 3, borderColor: C.claude, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  num: { color: '#fff', fontSize: 15, fontWeight: '600' },
  sin: { flex: 1, justifyContent: 'center', gap: 18, padding: 28 },
  texto: { color: C.text, fontSize: 16, textAlign: 'center', lineHeight: 23 },
  copia: { ...StyleSheet.absoluteFill, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' },
});

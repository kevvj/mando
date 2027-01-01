// Las fotos y videos del celular en cuadrícula, dentro de Mando. Un toque elige una; mantener pulsado elige varias.
import type { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, FlatList, Image, Keyboard, Linking, Pressable, StyleSheet, Text, ToastAndroid, useWindowDimensions, View } from 'react-native';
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

export default function Galeria({ onArchivos, onCerrar }: { onArchivos: (l: File[]) => void; onCerrar: () => void }) {
  const [medios, setMedios] = useState<Medio[] | null | undefined>(undefined); // undefined: cargando; null: sin permiso
  const [elegidos, setElegidos] = useState<Medio[]>([]);
  const [copia, setCopia] = useState(false);
  const ocupada = useRef(false);
  const vivo = useRef(true);
  const ancho = useWindowDimensions().width;
  const cols = Math.max(3, Math.floor(ancho / 110));
  const lado = (ancho - 2 * (cols - 1)) / cols;

  const atras = useRef(() => {});
  atras.current = () => { if (elegidos.length) setElegidos([]); else onCerrar(); };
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
    <View style={e.todo} accessibilityViewIsModal>
      <View style={e.arriba}>
        <Pressable onPress={onCerrar} accessibilityLabel="Cerrar la galería" style={e.ic}><Icono n="cerrar" size={26} /></Pressable>
        <Text style={e.titulo}>Galería</Text>
        <Pressable onPress={() => entregar(elegir)} accessibilityLabel="Elegir otro tipo de archivo" style={e.ic}><Icono n="carpeta" size={24} color={C.dim} /></Pressable>
      </View>
      {medios?.length ? (
        <FlatList
          key={cols} data={medios} numColumns={cols} keyExtractor={(m) => m.uri} extraData={elegidos} columnWrapperStyle={{ gap: 2 }} contentContainerStyle={{ gap: 2 }} initialNumToRender={8} windowSize={5}
          renderItem={({ item: m }) => <Mini m={m} lado={lado} orden={elegidos.findIndex((x) => x.uri === m.uri) + 1} onPress={() => (elegidos.length ? marcar(m) : usar([m]))} onLongPress={() => marcar(m)} />}
        />
      ) : (
        <View style={e.sin}>
          {medios === undefined ? <ActivityIndicator color={C.dim} /> : <Text style={e.texto}>{medios ? 'No hay fotos ni videos.' : 'Mando necesita permiso para ver tus fotos.'}</Text>}
          {medios === null && <Btn primary label="Dar permiso" onPress={permitir} />}
        </View>
      )}
      {elegidos.length > 0 && <View style={{ padding: 10 }}><Btn primary label={`Seguir con ${elegidos.length}`} onPress={() => usar(elegidos)} /></View>}
      {copia && <View style={e.copia}><ActivityIndicator size="large" color={C.text} /></View>}
    </View>
  );
}
const e = StyleSheet.create({
  todo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, zIndex: 30 },
  arriba: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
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

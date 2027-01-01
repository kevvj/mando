// Cámara propia: fotos y videos pasan a la vista previa sin salir de Mando (así no se corta la conexión ni pide la huella al volver).
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, FlatList, Image, Keyboard, Linking, Pressable, StyleSheet, Text, ToastAndroid, useWindowDimensions, View } from 'react-native';
import { Mando } from '../modules/mando-native/src';
import { elegir } from './archivos';
import { hayGaleria, miniatura, pedirGaleria, puedeGaleria, ultimos, type Medio } from './galeria';
import { Btn, C, Icono } from './ui';
import { carpetaNueva } from './VistaPrevia';

const dos = (n: number) => String(n).padStart(2, '0');
const nombre = (que: string, ext: string, d = new Date()) => `${que}-${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}.${ext}`;
const reloj = (s: number) => `${Math.floor(s / 60)}:${dos(Math.floor(s) % 60)}`;
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.SHORT);
const MAX = 50 * 1024 * 1024; // lo mismo que deja subir archivos.ts
const LADO = 66;
let pidioGaleria = false; // la pregunta de Android sale sola una vez; después, al tocar «Mostrar mis fotos»

function Mini({ m, orden, onPress, onLongPress }: { m: Medio; orden: number; onPress: () => void; onLongPress: () => void }) {
  const [uri, setUri] = useState('');
  useEffect(() => { let vivo = true; miniatura(m).then((u) => { if (vivo) setUri(u); }, () => {}); return () => { vivo = false; }; }, [m.clave]);
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityLabel={`${m.video ? 'Video' : 'Foto'} de la galería${orden ? ', elegida' : ''}`} style={({ pressed }) => [e.mini, pressed && { opacity: 0.6 }]}>
      {!!uri && <Image source={{ uri }} resizeMethod="resize" style={{ width: LADO, height: LADO }} />}
      {m.video && <Text style={e.dura}>{reloj(m.ms / 1000)}</Text>}
      {orden > 0 && <View style={e.elegida}><Text style={e.num}>{orden}</Text></View>}
    </Pressable>
  );
}

export default function Camara({ onArchivos, onCerrar }: { onArchivos: (l: File[]) => void; onCerrar: () => void }) {
  const cam = useRef<CameraView>(null);
  const [permiso, pedir] = useCameraPermissions();
  const [micro, pedirMicro] = useMicrophonePermissions();
  const [atras, setAtras] = useState(true);
  const [flash, setFlash] = useState(false);
  const [video, setVideo] = useState(false);
  const [lista, setLista] = useState(false);
  const [toma, setToma] = useState(false);
  const [graba, setGraba] = useState(false);
  const [seg, setSeg] = useState(0);
  const [medios, setMedios] = useState<Medio[] | null>(null); // null: sin permiso
  const [elegidos, setElegidos] = useState<Medio[]>([]);
  const ocupada = useRef(false);
  const t0 = useRef(0);
  const vivo = useRef(true);
  const baja = useWindowDimensions().height < 480;

  const salir = useRef(() => {});
  salir.current = () => { if (elegidos.length) setElegidos([]); else onCerrar(); };
  useEffect(() => {
    vivo.current = true;
    Keyboard.dismiss();
    const s = BackHandler.addEventListener('hardwareBackPress', () => { salir.current(); return true; });
    return () => { vivo.current = false; s.remove(); };
  }, []);
  const pedido = useRef(false);
  useEffect(() => { if (permiso && !permiso.granted && permiso.canAskAgain && !pedido.current) { pedido.current = true; pedir(); } }, [permiso]);
  // Al cambiar de cámara o de modo se vuelve a abrir; si no avisa que está lista, no se queda trabada.
  useEffect(() => { setLista(false); const r = setTimeout(() => setLista(true), 2500); return () => clearTimeout(r); }, [atras, video]);

  const cargar = async () => {
    try { const l = await puedeGaleria() ? await ultimos() : null; if (vivo.current) setMedios(l); } catch { if (vivo.current) setMedios([]); }
  };
  const mostrar = async () => { if (await pedirGaleria() === 'nunca') Linking.openSettings(); await cargar(); };
  useEffect(() => {
    if (!permiso?.granted || !hayGaleria()) return;
    (async () => {
      if (!pidioGaleria) { pidioGaleria = true; if (!await puedeGaleria()) await pedirGaleria(); }
      await cargar();
    })();
    const s = AppState.addEventListener('change', (x) => { if (x === 'active') cargar(); });
    return () => s.remove();
  }, [permiso?.granted]);

  // Con la pantalla apagada se cortaría la grabación.
  useEffect(() => {
    if (!graba) return;
    Mando?.sinApagar?.(true);
    const r = setInterval(() => setSeg((Date.now() - t0.current) / 1000), 250);
    return () => { clearInterval(r); Mando?.sinApagar?.(false); };
  }, [graba]);

  /** Lo recién tomado, con un nombre claro. */
  const entregar = async (uri: string, n: string) => {
    if (!vivo.current) { try { new File(uri).delete(); } catch {} return; }
    const f = new File(carpetaNueva(), n);
    await new File(uri).move(f);
    if (vivo.current) onArchivos([f]);
  };
  const foto = async () => {
    setToma(true);
    try {
      const r = await cam.current?.takePictureAsync({ quality: 0.8 });
      if (!r) throw new Error('sin foto');
      await entregar(r.uri, nombre('foto', 'jpg'));
    } catch { if (vivo.current) aviso('No se pudo tomar la foto'); }
    if (vivo.current) setToma(false);
  };
  const grabar = async () => {
    setElegidos([]); t0.current = Date.now(); setSeg(0); setGraba(true);
    try {
      const r = await cam.current?.recordAsync({ maxDuration: 180, maxFileSize: MAX - 2 * 1024 * 1024 });
      if (!r) throw new Error('sin video');
      await entregar(r.uri, nombre('video', 'mp4'));
    } catch { if (vivo.current) aviso(Date.now() - t0.current < 1500 ? 'El video quedó muy corto' : 'No se pudo grabar el video'); }
    if (vivo.current) setGraba(false);
  };
  const disparar = async () => {
    if (graba) { if (Date.now() - t0.current > 800) cam.current?.stopRecording(); return; }
    if (!lista || ocupada.current) return;
    ocupada.current = true;
    await (video ? grabar() : foto());
    ocupada.current = false;
  };
  const aVideo = async () => {
    if (!micro?.granted) { const r = await pedirMicro(); if (!vivo.current) return; if (!r.granted) aviso('Sin permiso de micrófono: el video sale sin sonido'); }
    setVideo(true);
  };

  /** Se copian a la app: expo-file-system no abre bien las direcciones de la galería. */
  const usar = async (l: Medio[]) => {
    const g = l.filter((m) => m.tam <= MAX);
    if (g.length < l.length) aviso('Lo que pesa más de 50 MB no se puede enviar');
    if (!g.length || ocupada.current) return;
    ocupada.current = true; setToma(true);
    try {
      const d = carpetaNueva(), r: File[] = [];
      for (const m of g) {
        const n = (Mando?.nombreArchivo?.(m.uri) || `${m.clave}.${m.video ? 'mp4' : 'jpg'}`).replace(/[\\/:*?"<>|%#]/g, '-');
        const f = new File(d, r.some((x) => x.name === n) ? `${r.length}-${n}` : n);
        await Mando!.copiarArchivo!(m.uri, f.uri);
        r.push(f);
      }
      if (vivo.current) onArchivos(r);
    } catch { if (vivo.current) aviso('No se pudo abrir'); }
    ocupada.current = false;
    if (vivo.current) setToma(false);
  };
  const marcar = (m: Medio) => setElegidos((l) => (l.some((x) => x.uri === m.uri) ? l.filter((x) => x.uri !== m.uri) : [...l, m]));
  const todo = async () => { try { const l = await elegir(); if (l.length && vivo.current) onArchivos(l); } catch (x) { aviso((x as Error).message); } };

  const quieta = toma || graba;
  return (
    <View style={e.todo} accessibilityViewIsModal>
      <View style={e.arriba}>
        <Pressable onPress={onCerrar} accessibilityLabel="Cerrar la cámara" style={e.ic}><Icono n="cerrar" size={26} /></Pressable>
        {graba && <View style={e.tiempo}><Text style={e.num}>{reloj(seg)}</Text></View>}
        {permiso?.granted && atras ? <Pressable onPress={() => setFlash(!flash)} accessibilityLabel={flash ? 'Quitar la luz' : 'Poner la luz'} style={e.ic}><Icono n="rayo" size={26} color={flash ? C.aviso : C.dim} /></Pressable> : <View style={e.ic} />}
      </View>
      {permiso?.granted ? <>
        {/* Foto de 8 MP y video de 720p: se ve bien un texto y no tarda en subir. */}
        <CameraView
          ref={cam} style={{ flex: 1 }} facing={atras ? 'back' : 'front'} mode={video ? 'video' : 'picture'} ratio={video ? '16:9' : '4:3'} pictureSize={video ? '1280x720' : '3264x2448'}
          flash={flash && atras && !video ? 'on' : 'off'} enableTorch={flash && atras && video && lista} mute={!micro?.granted} videoQuality="720p" videoBitrate={2_000_000}
          onCameraReady={() => setLista(true)} onMountError={() => aviso('No se pudo abrir la cámara')}
        />
        {hayGaleria() && !baja && (
          <View style={[e.tira, quieta && { opacity: 0.3 }]} pointerEvents={quieta ? 'none' : 'auto'}>
            {medios ? (
              <FlatList
                horizontal data={medios} keyExtractor={(m) => m.uri} extraData={elegidos} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, paddingHorizontal: 8 }} initialNumToRender={8} windowSize={5}
                ListHeaderComponent={<Pressable onPress={todo} accessibilityLabel="Ver toda la galería y los archivos" style={[e.mini, e.centro]}><Icono n="carpeta" size={26} /></Pressable>}
                renderItem={({ item: m }) => <Mini m={m} orden={elegidos.findIndex((x) => x.uri === m.uri) + 1} onPress={() => (elegidos.length ? marcar(m) : usar([m]))} onLongPress={() => marcar(m)} />}
              />
            ) : <Pressable onPress={mostrar} style={[e.centro, { flex: 1 }]}><Text style={e.modo}>Mostrar mis fotos aquí</Text></Pressable>}
          </View>
        )}
        <View style={e.abajo}>
          <View style={e.ic} />
          <Pressable onPress={disparar} disabled={toma || (!lista && !graba)} accessibilityLabel={graba ? 'Parar el video' : video ? 'Grabar un video' : 'Tomar la foto'} style={({ pressed }) => [e.aro, (pressed || (!lista && !graba)) && { opacity: 0.5 }]}>
            <View style={[e.boton, video && { backgroundColor: C.mal }, graba && e.parar]}>{toma && <ActivityIndicator color="#000" />}</View>
          </Pressable>
          <Pressable onPress={() => setAtras(!atras)} disabled={quieta} accessibilityLabel="Cambiar de cámara" style={[e.ic, quieta && { opacity: 0.3 }]}><Icono n="voltear" size={28} /></Pressable>
        </View>
        <View style={e.modos}>
          {elegidos.length ? <Btn primary label={`Seguir con ${elegidos.length}`} onPress={() => usar(elegidos)} style={{ paddingVertical: 9 }} /> : !graba && <>
            <Pressable onPress={aVideo} disabled={quieta || video} accessibilityRole="button" accessibilityState={{ selected: video }} style={[e.pest, video && e.activa]}><Text style={[e.modo, video && e.modoSi]}>Video</Text></Pressable>
            <Pressable onPress={() => setVideo(false)} disabled={quieta || !video} accessibilityRole="button" accessibilityState={{ selected: !video }} style={[e.pest, !video && e.activa]}><Text style={[e.modo, !video && e.modoSi]}>Foto</Text></Pressable>
          </>}
        </View>
      </> : permiso && (
        <View style={e.sin}>
          <Text style={e.texto}>Mando necesita permiso para usar la cámara.</Text>
          <Btn primary label={permiso.canAskAgain ? 'Dar permiso' : 'Abrir Ajustes'} onPress={() => { if (permiso.canAskAgain) pedir(); else { onCerrar(); Linking.openSettings(); } }} />
        </View>
      )}
    </View>
  );
}
const e = StyleSheet.create({
  todo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, zIndex: 20 },
  arriba: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  tiempo: { backgroundColor: '#B91C1C', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  num: { color: '#fff', fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tira: { height: LADO, marginTop: 8 },
  mini: { width: LADO, height: LADO, borderRadius: 6, overflow: 'hidden', backgroundColor: C.panel2 },
  centro: { alignItems: 'center', justifyContent: 'center' },
  dura: { position: 'absolute', right: 3, bottom: 3, color: '#fff', fontSize: 11, backgroundColor: '#000A', borderRadius: 4, paddingHorizontal: 4 },
  elegida: { ...StyleSheet.absoluteFill, backgroundColor: '#0009', borderWidth: 3, borderColor: C.claude, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  abajo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingTop: 12, paddingBottom: 6 },
  ic: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  aro: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: C.text, alignItems: 'center', justifyContent: 'center' },
  boton: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
  parar: { width: 28, height: 28, borderRadius: 6 },
  modos: { height: 48, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginBottom: 6 },
  pest: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 18 },
  activa: { backgroundColor: C.panel2 },
  modo: { color: C.dim, fontSize: 15, fontWeight: '600' },
  modoSi: { color: C.text },
  sin: { flex: 1, justifyContent: 'center', gap: 18, padding: 28 },
  texto: { color: C.text, fontSize: 16, textAlign: 'center', lineHeight: 23 },
});

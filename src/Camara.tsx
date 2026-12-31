// Cámara propia: la foto pasa a la vista previa sin salir de Mando (así no se corta la conexión ni pide la huella al volver).
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Linking, Pressable, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { Btn, C, Icono } from './ui';
import { carpetaNueva } from './VistaPrevia';

const dos = (n: number) => String(n).padStart(2, '0');
const nombre = (d = new Date()) => `foto-${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}.jpg`;

export default function Camara({ onFoto, onCerrar }: { onFoto: (f: File) => void; onCerrar: () => void }) {
  const cam = useRef<CameraView>(null);
  const [permiso, pedir] = useCameraPermissions();
  const [atras, setAtras] = useState(true);
  const [flash, setFlash] = useState(false);
  const [lista, setLista] = useState(false);
  const [toma, setToma] = useState(false);
  const ocupada = useRef(false);
  const vivo = useRef(true);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  useEffect(() => {
    vivo.current = true;
    Keyboard.dismiss();
    const s = BackHandler.addEventListener('hardwareBackPress', () => { cerrar.current(); return true; });
    return () => { vivo.current = false; s.remove(); };
  }, []);
  const pedido = useRef(false);
  useEffect(() => { if (permiso && !permiso.granted && permiso.canAskAgain && !pedido.current) { pedido.current = true; pedir(); } }, [permiso]);

  const tomar = async () => {
    if (!lista || ocupada.current) return;
    ocupada.current = true; setToma(true);
    try {
      const r = await cam.current?.takePictureAsync({ quality: 0.8 });
      if (!r) throw new Error('sin foto');
      const f = new File(carpetaNueva(), nombre());
      await new File(r.uri).move(f);
      if (vivo.current) onFoto(f);
    } catch { if (vivo.current) ToastAndroid.show('No se pudo tomar la foto', ToastAndroid.SHORT); }
    ocupada.current = false;
    if (vivo.current) setToma(false);
  };

  return (
    <View style={e.todo} accessibilityViewIsModal>
      <View style={e.arriba}>
        <Pressable onPress={onCerrar} accessibilityLabel="Cerrar la cámara" style={e.ic}><Icono n="cerrar" size={26} /></Pressable>
        {permiso?.granted && atras && <Pressable onPress={() => setFlash(!flash)} accessibilityLabel={flash ? 'Quitar el flash' : 'Poner el flash'} style={e.ic}><Icono n="rayo" size={26} color={flash ? C.aviso : C.dim} /></Pressable>}
      </View>
      {permiso?.granted ? <>
        {/* 8 MP: se lee bien un texto y no tarda en subir. */}
        <CameraView
          ref={cam} style={{ flex: 1 }} facing={atras ? 'back' : 'front'} flash={flash && atras ? 'on' : 'off'} ratio="4:3" pictureSize="3264x2448"
          onCameraReady={() => setLista(true)} onMountError={() => ToastAndroid.show('No se pudo abrir la cámara', ToastAndroid.LONG)}
        />
        <View style={e.abajo}>
          <View style={e.ic} />
          <Pressable onPress={tomar} disabled={!lista || toma} accessibilityLabel="Tomar la foto" style={({ pressed }) => [e.aro, (pressed || !lista) && { opacity: 0.5 }]}>
            <View style={e.boton}>{toma && <ActivityIndicator color="#000" />}</View>
          </Pressable>
          <Pressable onPress={() => { setLista(false); setAtras(!atras); }} disabled={toma} accessibilityLabel="Cambiar de cámara" style={e.ic}><Icono n="voltear" size={28} /></Pressable>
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
  arriba: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  abajo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingVertical: 16 },
  ic: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  aro: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: C.text, alignItems: 'center', justifyContent: 'center' },
  boton: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
  sin: { flex: 1, justifyContent: 'center', gap: 18, padding: 28 },
  texto: { color: C.text, fontSize: 16, textAlign: 'center', lineHeight: 23 },
});

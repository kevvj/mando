import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { leerQR } from './conexion';
import type { Vinculo } from './pcs';
import { Btn, C, Logo } from './ui';

/** onCancelar: cuando ya hay otro PC al que volver. */
export default function Vincular({ onListo, onCancelar, titulo = 'Conecta tu PC' }: { onListo: (v: Vinculo) => void; onCancelar?: () => void; titulo?: string }) {
  const cancelar = useRef(onCancelar);
  cancelar.current = onCancelar;
  useEffect(() => { const s = BackHandler.addEventListener('hardwareBackPress', () => { if (!cancelar.current) return false; cancelar.current(); return true; }); return () => s.remove(); }, []);
  const [permiso, pedir] = useCameraPermissions();
  const [camara, setCamara] = useState(false);
  const [msg, setMsg] = useState('');
  const hecho = useRef(false);
  const probar = (txt: string) => {
    if (hecho.current) return;
    const v = leerQR(txt);
    if (!v) return setMsg('Ese no es el código de Mando.');
    hecho.current = true;
    onListo(v);
  };
  const escanear = async () => {
    const p = permiso?.granted ? permiso : await pedir();
    if (p.granted) { setMsg(''); setCamara(true); } else setMsg('Sin la cámara no se puede leer el código. Dale permiso en Ajustes.');
  };
  return (
    <View style={e.raiz}>
      {camara ? (
        <View style={e.camara}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => probar(r.data)} />
        </View>
      ) : <Logo size={88} />}
      <Text style={e.titulo}>{titulo}</Text>
      <Text style={e.texto}>En una consola de ese PC escribe <Text style={e.cod}>mando qr</Text> y escanea el código.</Text>
      {!!msg && <Text style={[e.texto, { color: C.aviso }]}>{msg}</Text>}
      {!camara && <Btn primary label="Escanear código" onPress={escanear} style={{ alignSelf: 'stretch' }} />}
      <Btn label="Pegar código" onPress={async () => probar(await Clipboard.getStringAsync())} style={{ alignSelf: 'stretch' }} />
      {onCancelar && <Btn label="Cancelar" onPress={onCancelar} style={{ alignSelf: 'stretch' }} />}
    </View>
  );
}
const e = StyleSheet.create({
  raiz: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28 },
  camara: { width: '100%', aspectRatio: 1, maxWidth: 420, borderRadius: 20, overflow: 'hidden', backgroundColor: C.panel },
  titulo: { color: C.text, fontSize: 24, fontWeight: '700' },
  texto: { color: C.dim, fontSize: 15, textAlign: 'center', lineHeight: 22 },
  cod: { color: C.text, fontFamily: 'monospace' },
});

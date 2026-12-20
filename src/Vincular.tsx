import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { leerQR, type Vinculo } from './conexion';
import { Btn, C, Logo } from './ui';

export default function Vincular({ onListo }: { onListo: (v: Vinculo) => void }) {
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
      <Text style={e.titulo}>Conecta tu PC</Text>
      <Text style={e.texto}>En una consola del PC escribe <Text style={e.cod}>mando qr</Text> y escanea el código.</Text>
      {!!msg && <Text style={[e.texto, { color: C.aviso }]}>{msg}</Text>}
      {!camara && <Btn primary label="Escanear código" onPress={escanear} style={{ alignSelf: 'stretch' }} />}
      <Btn label="Pegar código" onPress={async () => probar(await Clipboard.getStringAsync())} style={{ alignSelf: 'stretch' }} />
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

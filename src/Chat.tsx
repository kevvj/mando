import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { con, type Sesion } from './conexion';
import html from './consola/html';
import { ESTADO } from './Explorador';
import { C, Icono, Menu } from './ui';

// [texto, lo que se manda a la consola, descripción]
const TECLAS: [string, string, string][] = [
  ['Esc', '\x1b', 'Detener'], ['↑', '\x1b[A', 'Arriba'], ['↓', '\x1b[B', 'Abajo'], ['Enter', '\r', 'Aceptar'], ['Modo', '\x1b[Z', 'Cambiar modo'],
  ['Tab', '\t', 'Tab'], ['←', '\x1b[D', 'Izquierda'], ['→', '\x1b[C', 'Derecha'], ['Espacio', ' ', 'Espacio'], ['Borrar', '\x7f', 'Borrar'],
  ['Ctrl+O', '\x0f', 'Ver detalles'], ['Ctrl+C', '\x03', 'Control C'],
];
const borradores = new Map<string, string>();
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.SHORT);
let letra = 12;

export default function Chat({ id, titulo, sesion, listo, atras }: { id: string; titulo: string; sesion?: Sesion; listo: boolean; atras: () => void }) {
  const web = useRef<WebView<{}>>(null);
  const tam = useRef<{ cols: number; rows: number } | null>(null);
  const viendo = useRef(false);
  const vivo = useRef(listo);
  vivo.current = listo;
  const [txt, setTxt] = useState(borradores.get(id) ?? '');
  const [menu, setMenu] = useState(false);
  const pasar = (m: object) => web.current?.injectJavaScript(`window.recibe(${JSON.stringify(m)});true;`);
  const ver = () => { if (vivo.current && tam.current) viendo.current = con.enviar({ t: 'ver', id, ...tam.current }); };

  useEffect(() => con.oir((m) => {
    if ((m.t === 'd' || m.t === 'pantalla' || m.t === 'tam') && m.id === id) pasar(m);
    else if (m.t === 'fin' && m.id === id) { aviso('La conversación se cerró. Queda guardada.'); atras(); }
  }), [id]);
  // Tras reconectar, el PC ya no sabe qué se estaba viendo.
  useEffect(() => { if (listo) ver(); else viendo.current = false; }, [listo, id]);
  useEffect(() => () => { con.enviar({ t: 'soltar' }); }, [id]);
  useEffect(() => { borradores.set(id, txt); }, [txt, id]);

  const deWeb = async (raw: string) => {
    const m = JSON.parse(raw);
    if (m.t === 'lista') { if (letra !== 12) pasar({ t: 'letra', px: letra }); }
    else if (m.t === 'tam') {
      tam.current = { cols: m.cols, rows: m.rows };
      if (viendo.current) con.enviar({ t: 'tam', id, ...tam.current }); else ver();
    } else if (m.t === 'in') con.enviar({ t: 'in', id, d: m.d });
    else if (m.t === 'copiado') { await Clipboard.setStringAsync(m.s); aviso('Copiado'); }
  };
  const enviar = () => {
    const ok = txt.trim() ? con.enviar({ t: 'texto', id, s: txt.trimEnd() }) : con.enviar({ t: 'in', id, d: '\r' });
    if (ok) setTxt(''); else aviso('Sin conexión con el PC');
  };
  const zoom = (d: number) => { letra = Math.min(20, Math.max(8, letra + d)); pasar({ t: 'letra', px: letra }); };
  const cerrar = () => Alert.alert('¿Cerrar la conversación?', 'También se cierra su pestaña en el PC. Si Claude está trabajando, se detiene. Queda guardada.', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Cerrar', style: 'destructive', onPress: () => { con.enviar({ t: 'cerrar', id }); } },
  ]);
  const est = ESTADO[sesion?.estado ?? ''];

  return (
    <View style={{ flex: 1 }}>
      <View style={e.cab}>
        <Pressable onPress={atras} hitSlop={10} accessibilityLabel="Atrás" style={e.ic}><Icono n="atras" /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={e.titulo} numberOfLines={1}>{sesion?.titulo ?? titulo}</Text>
          <Text style={e.sub} numberOfLines={1}>
            {est && <Text style={{ color: est[1] }}>{est[0]} · </Text>}{sesion?.ruta || 'Proyectos'}{sesion && !sesion.enPc ? ' · sin pestaña en el PC' : ''}
          </Text>
        </View>
        <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>
      </View>
      <WebView<{}>
        ref={web} source={{ html }} originWhitelist={['about:*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:')}
        onMessage={(ev) => deWeb(ev.nativeEvent.data)} style={{ flex: 1, backgroundColor: C.bg }} overScrollMode="never" scrollEnabled={false}
        textZoom={100} setSupportMultipleWindows={false} onRenderProcessGone={() => { viendo.current = false; web.current?.reload(); }}
      />
      <ScrollView horizontal style={{ flexGrow: 0 }} keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={e.teclas}>
        {TECLAS.map(([n, d, l]) => (
          <Pressable key={n} accessibilityLabel={l} onPress={() => con.enviar({ t: 'in', id, d })} style={({ pressed }) => [e.tecla, pressed && { backgroundColor: '#444' }]}>
            <Text style={e.tt}>{n}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={e.pie}>
        <TextInput style={e.campo} value={txt} onChangeText={setTxt} placeholder="Escríbele a Claude" placeholderTextColor={C.dim} multiline autoCapitalize="sentences" />
        <Pressable onPress={enviar} accessibilityLabel="Enviar" style={({ pressed }) => [e.env, (pressed || !listo) && { opacity: 0.5 }]}><Icono n="enviar" color="#000" /></Pressable>
      </View>
      {menu && <Menu onClose={() => setMenu(false)} items={[
        ...(sesion?.enPc ? [] : [{ label: 'Abrir pestaña en el PC', onPress: () => { con.enviar({ t: 'pc', id }); } }]),
        { label: 'Letra más grande', onPress: () => zoom(1) },
        { label: 'Letra más pequeña', onPress: () => zoom(-1) },
        { label: 'Copiar lo que se ve', onPress: () => pasar({ t: 'copiar' }) },
        { label: 'Copiar todo', onPress: () => pasar({ t: 'copiar', todo: true }) },
        { label: 'Cerrar conversación', peligro: true, onPress: cerrar },
      ]} />}
    </View>
  );
}
const e = StyleSheet.create({
  cab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  ic: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  titulo: { color: C.text, fontSize: 16, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 12, marginTop: 1 },
  teclas: { paddingHorizontal: 10, paddingVertical: 6, gap: 6 },
  tecla: { backgroundColor: C.panel2, borderRadius: 9, minWidth: 44, height: 38, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  tt: { color: C.text, fontSize: 14 },
  pie: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingBottom: 8 },
  campo: { flex: 1, color: C.text, fontSize: 16, backgroundColor: C.panel, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 11, maxHeight: 140 },
  env: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
});

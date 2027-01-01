import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Animated, BackHandler, Easing, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type ScrollViewProps, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const C = { bg: '#000000', panel: '#121212', panel2: '#1E1E1E', line: '#2A2A2A', text: '#FFFFFF', dim: '#8C8C8C', ok: '#4ADE80', aviso: '#FBBF24', mal: '#F87171', claude: '#D97757' };

// Íconos de Fontfine (línea). Solo los trazos que se usan: el paquete completo pesaría demasiado en la app.
const D = {
  atras: 'M15 6l-6 6 6 6', // chevron-left
  carpeta: 'M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z', // folder
  puntos: 'M12 5.5v.01M12 12v.01M12 18.5v.01', // ellipsis-vertical
  enviar: 'M12 19V5M6 11l6-6 6 6', // arrow-up
  clip: 'M16.5 7v8a4.5 4.5 0 0 1-9 0V6.5a3 3 0 0 1 6 0v8a1.5 1.5 0 0 1-3 0V7.5', // paperclip
  camara: 'M4.5 7h3l1.5-2.5h6L16.5 7h3a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-10A1.5 1.5 0 0 1 4.5 7zM8.5 13a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0', // camera
  voltear: 'M4.5 7h3l1.5-2.5h6L16.5 7h3a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-10A1.5 1.5 0 0 1 4.5 7zM15 12.5a3 3 0 0 0-5.5-1.5M9 14.5a3 3 0 0 0 5.5 1.5M9.5 9v2h2M14.5 17.5v-2h-2', // camera-rotate
  rayo: 'M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z', // bolt
  arriba: 'M6 15l6-6 6 6', // chevron-up
  ir: 'M9 6l6 6-6 6', // chevron-right
  consola: 'M4 6l6 6-6 6M12 18h8', // terminal
  micro: 'M12 2.5a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0v-6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7', // microphone
  responder: 'M9.5 6L4 11.5l5.5 5.5M4 11.5h9.5a6.5 6.5 0 0 1 6.5 6.5v1', // reply
  cerrar: 'M6 6l12 12M18 6L6 18', // xmark
  basura: 'M4 7h16M10 3.5h4M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M10 11v6M14 11v6', // trash
};
export function Icono({ n, size = 22, color = C.text, w = 2 }: { n: keyof typeof D; size?: number; color?: string; w?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={D[n]} stroke={color} strokeWidth={n === 'puntos' ? 3 : w} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
export const Logo = ({ size = 96 }: { size?: number }) => <Icono n="consola" size={size} w={2.4} />;

export function Btn({ label, onPress, primary, peligro, style }: { label: string; onPress: () => void; primary?: boolean; peligro?: boolean; style?: ViewStyle }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.btn, primary && { backgroundColor: C.text }, style, pressed && { opacity: 0.6 }]}>
      <Text numberOfLines={1} style={[s.btnText, primary && { color: C.bg }, peligro && { color: C.mal }]}>{label}</Text>
    </Pressable>
  );
}
export const Barra = ({ p, color = C.text }: { p: number; color?: string }) => (
  <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(Math.min(1, p) * 100)}%`, backgroundColor: color }]} /></View>
);
/** Barrita fina arriba del todo mientras algo carga. Lo que tarda muy poco no la muestra, para que no parpadee. */
export function Linea({ activa }: { activa: boolean }) {
  const [ver, setVer] = useState(false);
  const [ancho, setAncho] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!activa) return setVer(false);
    const r = setTimeout(() => setVer(true), 120);
    return () => clearTimeout(r);
  }, [activa]);
  useEffect(() => {
    if (!ver || !ancho) return;
    x.setValue(0);
    const a = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true, isInteraction: false }));
    a.start();
    return () => a.stop();
  }, [ver, ancho]);
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" onLayout={(ev) => setAncho(ev.nativeEvent.layout.width)} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, overflow: 'hidden', zIndex: 10 }}>
      {ver && <Animated.View style={{ width: ancho * 0.4, height: 3, borderRadius: 2, backgroundColor: C.claude, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-ancho * 0.4, ancho] }) }] }} />}
    </View>
  );
}
/** Atrás cierra lo que está encima, sin salir de la página. */
function useAtras(cerrar: () => void) {
  const f = useRef(cerrar);
  f.current = cerrar;
  useEffect(() => { const s = BackHandler.addEventListener('hardwareBackPress', () => { f.current(); return true; }); return () => s.remove(); }, []);
}
/** Menú sencillo que sale desde abajo. */
export function Menu({ items, onClose }: { items: { label: string; peligro?: boolean; bloqueada?: boolean; onPress: () => void }[]; onClose: () => void }) {
  useAtras(onClose);
  return (
    <Pressable style={s.fondo} onPress={onClose}>
      <View style={s.menu}>
        {items.map((i) => (
          <Pressable key={i.label} disabled={i.bloqueada} style={({ pressed }) => [s.item, i.bloqueada && { opacity: 0.4 }, pressed && { backgroundColor: C.panel2 }]} onPress={() => { onClose(); i.onPress(); }}>
            <Text style={{ color: i.peligro && !i.bloqueada ? C.mal : C.text, fontSize: 16 }}>{i.label}</Text>
          </Pressable>
        ))}
      </View>
    </Pressable>
  );
}
/** En pantallas bajas (celular acostado o dividido) se desliza la hoja entera, y no solo una parte. */
const useBaja = () => useWindowDimensions().height < 600;
/** Ventana que sale desde abajo. Va dentro del área segura: un Modal se mete debajo de la barra de navegación. */
export function Hoja({ atras, children }: { atras: () => void; children: ReactNode }) {
  useAtras(atras);
  useEffect(() => Keyboard.dismiss(), []);
  return (
    <View style={s.fondo} accessibilityViewIsModal onStartShouldSetResponder={() => true}>
      <View style={s.hoja}>
        {useBaja() ? <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 16 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
      </View>
    </View>
  );
}
/** La parte larga de una Hoja: se desliza sola para que los botones queden siempre a la vista. */
export function Largo({ style, contentContainerStyle, ...p }: ScrollViewProps) {
  return useBaja() ? <View style={[style, contentContainerStyle]}>{p.children as ReactNode}</View>
    : <ScrollView {...p} style={[{ flexGrow: 0, flexShrink: 1 }, style]} contentContainerStyle={contentContainerStyle} />;
}
/** Pide un texto corto. */
export function Pedir({ titulo, valor, onOk, onClose }: { titulo: string; valor: string; onOk: (s: string) => void; onClose: () => void }) {
  useAtras(onClose);
  const [t, setT] = useState(valor);
  const ok = () => { if (t.trim()) onOk(t.trim()); onClose(); };
  return (
    <Pressable style={s.fondo} onPress={onClose}>
      <Pressable style={[s.menu, { padding: 20, gap: 14 }]}>
        <Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{titulo}</Text>
        <TextInput value={t} onChangeText={setT} autoFocus selectTextOnFocus maxLength={80} onSubmitEditing={ok} returnKeyType="done"
          style={{ color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 }} />
        <Btn primary label="Guardar" onPress={ok} />
      </Pressable>
    </Pressable>
  );
}
export const confirmarCierre = (onOk: () => void) => Alert.alert('¿Cerrar la pestaña?', 'También se cierra en el PC. La conversación queda guardada.', [
  { text: 'Cancelar', style: 'cancel' }, { text: 'Cerrar', style: 'destructive', onPress: onOk },
]);
const s = StyleSheet.create({
  btn: { backgroundColor: C.panel2, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 22, alignItems: 'center' },
  btnText: { color: C.text, fontSize: 16, fontWeight: '600' },
  bar: { width: '100%', height: 6, borderRadius: 3, backgroundColor: C.panel2, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.text },
  fondo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000A', justifyContent: 'flex-end', zIndex: 10 },
  menu: { backgroundColor: C.panel, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingBottom: 20 },
  hoja: { backgroundColor: C.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 22, gap: 16, maxHeight: '96%', width: '100%', maxWidth: 600, alignSelf: 'center' },
  item: { paddingVertical: 16, paddingHorizontal: 24 },
});

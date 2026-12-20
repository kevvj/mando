import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const C = { bg: '#000000', panel: '#121212', panel2: '#1E1E1E', line: '#2A2A2A', text: '#FFFFFF', dim: '#8C8C8C', ok: '#4ADE80', aviso: '#FBBF24', mal: '#F87171' };

const D = {
  atras: 'M15 5l-7 7 7 7',
  carpeta: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  chat: 'M4 5h16v11H10l-5 4v-4H4z',
  puntos: 'M12 5v.01M12 12v.01M12 19v.01',
  enviar: 'M12 19V5M6 11l6-6 6 6',
  ir: 'M9 5l7 7-7 7',
  consola: 'M4 6l6 6-6 6M13 18h7',
};
export function Icono({ n, size = 22, color = C.text, w = 2 }: { n: keyof typeof D; size?: number; color?: string; w?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={D[n]} stroke={color} strokeWidth={n === 'puntos' ? 3 : w} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
export const Logo = ({ size = 96 }: { size?: number }) => <Icono n="consola" size={size} w={2.4} />;

export function Btn({ label, onPress, primary, style }: { label: string; onPress: () => void; primary?: boolean; style?: ViewStyle }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.btn, primary && { backgroundColor: C.text }, style, pressed && { opacity: 0.6 }]}>
      <Text numberOfLines={1} style={[s.btnText, primary && { color: C.bg }]}>{label}</Text>
    </Pressable>
  );
}
export const Barra = ({ p }: { p: number }) => (
  <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(p * 100)}%` }]} /></View>
);
/** Menú sencillo que sale desde abajo. */
export function Menu({ items, onClose }: { items: { label: string; peligro?: boolean; onPress: () => void }[]; onClose: () => void }) {
  return (
    <Pressable style={s.fondo} onPress={onClose}>
      <View style={s.menu}>
        {items.map((i) => (
          <Pressable key={i.label} style={({ pressed }) => [s.item, pressed && { backgroundColor: C.panel2 }]} onPress={() => { onClose(); i.onPress(); }}>
            <Text style={{ color: i.peligro ? C.mal : C.text, fontSize: 16 }}>{i.label}</Text>
          </Pressable>
        ))}
      </View>
    </Pressable>
  );
}
const s = StyleSheet.create({
  btn: { backgroundColor: C.panel2, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 22, alignItems: 'center' },
  btnText: { color: C.text, fontSize: 16, fontWeight: '600' },
  bar: { width: '100%', height: 6, borderRadius: 3, backgroundColor: C.panel2, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: C.text },
  fondo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000A', justifyContent: 'flex-end', zIndex: 10 },
  menu: { backgroundColor: C.panel, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingBottom: 20 },
  item: { paddingVertical: 16, paddingHorizontal: 24 },
});

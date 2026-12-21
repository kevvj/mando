import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { elegir, nombreDe, nuevoN, subir, type Adjunto } from './archivos';
import { viendoChat } from './avisos';
import { con, type Sesion } from './conexion';
import html from './consola/html';
import { ESTADO } from './Explorador';
import Muneco from './Muneco';
import { C, confirmarCierre, Icono, Menu, Pedir } from './ui';

// [texto, lo que se manda a la consola, descripción]
const TECLAS: [string, string, string][] = [
  ['Esc', '\x1b', 'Detener'], ['↑', '\x1b[A', 'Arriba'], ['↓', '\x1b[B', 'Abajo'], ['Enter', '\r', 'Aceptar'], ['Modo', '\x1b[Z', 'Cambiar modo'],
  ['Tab', '\t', 'Tab'], ['←', '\x1b[D', 'Izquierda'], ['→', '\x1b[C', 'Derecha'], ['Espacio', ' ', 'Espacio'], ['Borrar', '\x7f', 'Borrar'],
  ['Ctrl+O', '\x0f', 'Ver detalles'], ['Ctrl+C', '\x03', 'Control C'],
];
const borradores = new Map<string, string>();
const adjuntos = new Map<string, Adjunto[]>();
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.SHORT);
let letra = 12;

export default function Chat({ id, titulo, sesion, listo, atras, carga }: { id: string; titulo: string; sesion?: Sesion; listo: boolean; atras: () => void; carga: (si: boolean) => void }) {
  const web = useRef<WebView<{}>>(null);
  const tam = useRef<{ cols: number; rows: number } | null>(null);
  const viendo = useRef(false);
  const vivo = useRef(listo);
  vivo.current = listo;
  const [txt, setTxt] = useState(borradores.get(id) ?? '');
  const [adj, setAdj] = useState<Adjunto[]>(() => (adjuntos.get(id) ?? []).filter((a) => a.ruta));
  const quedan = useRef(adj);
  const ponAdj = (l: Adjunto[]) => { quedan.current = l; adjuntos.set(id, l); setAdj(l); };
  const [nombrar, setNombrar] = useState(false);
  const [completa, setCompleta] = useState(false);
  const [menu, setMenu] = useState(false);
  const pasar = (m: object) => web.current?.injectJavaScript(`window.recibe(${JSON.stringify(m)});true;`);
  const toda = useRef(completa);
  // pocos: solo los últimos mensajes; los anteriores se piden al subir.
  const ver = () => { if (vivo.current && tam.current) viendo.current = con.enviar({ t: 'ver', id, ...tam.current, pocos: true, completa: toda.current }); };

  // La barrita de arriba, hasta que llega la conversación.
  const [llego, setLlego] = useState(false);
  useEffect(() => { carga(listo && !llego); return () => carga(false); }, [listo, llego]);
  useEffect(() => { if (!listo) setLlego(false); }, [listo]);

  useEffect(() => con.oir((m) => {
    if ((m.t === 'hist' || (m.t === 'pantalla' && con.version < 2)) && m.id === id) setLlego(true);
    if ((m.t === 'd' || m.t === 'hist' || m.t === 'pantalla' || m.t === 'tam') && m.id === id) pasar(m);
    else if (m.t === 'fin' && m.id === id) { aviso('La conversación se cerró. Queda guardada.'); atras(); }
  }), [id]);
  // Tras reconectar, el PC ya no sabe qué se estaba viendo.
  useEffect(() => { if (listo) pasar({ t: 'modo', completa: completa || con.version < 2 }); }, [listo]);
  useEffect(() => { if (listo) ver(); else viendo.current = false; }, [listo, id]);
  useEffect(() => () => { con.enviar({ t: 'soltar' }); quedan.current = quedan.current.filter((a) => a.ruta); adjuntos.set(id, quedan.current); }, [id]);
  useEffect(() => {
    viendoChat(id);
    const s = AppState.addEventListener('change', (x) => { if (x === 'active') viendoChat(id); });
    return () => { s.remove(); viendoChat(''); };
  }, [id]);
  useEffect(() => { borradores.set(id, txt); }, [txt, id]);

  const deWeb = async (raw: string) => {
    const m = JSON.parse(raw);
    if (m.t === 'lista') { pasar({ t: 'modo', completa: completa || con.version < 2 }); if (letra !== 12) pasar({ t: 'letra', px: letra }); }
    else if (m.t === 'tam') {
      tam.current = { cols: m.cols, rows: m.rows };
      if (viendo.current) con.enviar({ t: 'tam', id, ...tam.current }); else ver();
    } else if (m.t === 'antes') con.enviar({ t: 'antes', id, hasta: m.hasta, todo: m.todo });
    else if (m.t === 'in') con.enviar({ t: 'in', id, d: m.d });
    else if (m.t === 'copiado') { await Clipboard.setStringAsync(m.s); aviso('Copiado'); }
    else if (m.t === 'abrir' && /^https?:\/\//.test(m.url)) Linking.openURL(m.url).catch(() => aviso('No se pudo abrir el enlace'));
  };
  // Menú propio al seleccionar texto.
  const elegido = async ({ key, selectedText: s }: { key: string; selectedText: string }) => {
    web.current?.injectJavaScript('window.soltarSeleccion();true;');
    if (!s.trim()) return;
    if (key === 'copiar') { await Clipboard.setStringAsync(s); aviso('Copiado'); }
    else if (key === 'citar') setTxt((t) => `${t ? t.trimEnd() + '\n' : ''}${s.trim().split('\n').map((l) => '> ' + l).join('\n')}\n`);
    else if (key === 'abrir') { const u = s.match(/https?:\/\/\S+/)?.[0]; if (u) Linking.openURL(u).catch(() => aviso('No se pudo abrir el enlace')); else aviso('No hay enlace en lo seleccionado'); }
  };
  const enviar = () => {
    if (adj.some((a) => !a.ruta)) return aviso('Espera a que termine de subir');
    const s = [txt.trimEnd(), ...adj.map((a) => a.ruta)].filter(Boolean).join('\n');
    // Que Claude lo lea enseguida, sin esperar a terminar; a una pregunta abierta o a una orden (/) le va un Enter normal.
    const ya = sesion?.estado !== 'waiting' && !s.startsWith('/');
    const ok = s.trim() ? con.enviar({ t: 'texto', id, s, ya }) : con.enviar({ t: 'in', id, d: '\r' });
    if (ok) { setTxt(''); ponAdj([]); } else aviso('Sin conexión con el PC');
  };
  const quitar = (n: number) => ponAdj(quedan.current.filter((a) => a.n !== n));
  const adjuntar = async () => {
    if (!listo) return aviso('Sin conexión con el PC');
    if (con.version < 2) return aviso('Reinicia Mando en el PC para poder enviar archivos');
    try {
      const nuevos = (await elegir()).map((f) => ({ f, n: nuevoN(), nombre: nombreDe(f), p: 0 }));
      ponAdj([...quedan.current, ...nuevos.map(({ f, ...a }) => a)]);
      const cambia = (n: number, c: Partial<Adjunto>) => ponAdj(quedan.current.map((a) => (a.n === n ? { ...a, ...c } : a)));
      for (const { f, n, nombre } of nuevos) {
        const sigue = () => quedan.current.some((a) => a.n === n);
        if (!sigue()) continue;
        try {
          const ruta = await subir(f, nombre, (p) => { if (sigue()) cambia(n, { p }); }, sigue);
          if (ruta && sigue()) cambia(n, { ruta });
        } catch (x) { if (sigue()) { quitar(n); aviso((x as Error).message); } }
      }
    } catch (x) { aviso((x as Error).message); }
  };
  const zoom = (d: number) => { letra = Math.min(20, Math.max(8, letra + d)); pasar({ t: 'letra', px: letra }); };
  const modo = (c: boolean) => { setCompleta(c); toda.current = c; pasar({ t: 'modo', completa: c }); if (c) ver(); };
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
        <Muneco estado={listo ? sesion?.estado || 'idle' : ''} />
        <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>
      </View>
      <WebView<{}>
        ref={web} source={{ html }} originWhitelist={['about:*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:')}
        onMessage={(ev) => deWeb(ev.nativeEvent.data)} style={{ flex: 1, backgroundColor: C.bg }} overScrollMode="never" scrollEnabled={false}
        textZoom={100} setSupportMultipleWindows={false}
        menuItems={[{ label: 'Copiar', key: 'copiar' }, { label: 'Citar', key: 'citar' }, { label: 'Abrir enlace', key: 'abrir' }]}
        onCustomMenuSelection={(ev) => elegido(ev.nativeEvent)} onRenderProcessGone={() => { viendo.current = false; web.current?.reload(); }}
      />
      <ScrollView horizontal style={{ flexGrow: 0 }} keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={e.teclas}>
        {TECLAS.map(([n, d, l]) => (
          <Pressable key={n} accessibilityLabel={l} onPress={() => con.enviar({ t: 'in', id, d })} style={({ pressed }) => [e.tecla, pressed && { backgroundColor: '#444' }]}>
            <Text style={e.tt}>{n}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {adj.length > 0 && (
        <ScrollView horizontal style={{ flexGrow: 0 }} keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={e.teclas}>
          {adj.map((a) => (
            <Pressable key={a.n} onPress={() => quitar(a.n)} accessibilityLabel={`Quitar ${a.nombre}`} style={[e.tecla, { flexDirection: 'row', gap: 8 }]}>
              <Text style={[e.tt, { maxWidth: 180 }]} numberOfLines={1} ellipsizeMode="middle">{a.nombre}</Text>
              <Text style={{ color: C.dim, fontSize: 13 }}>{a.ruta ? '✕' : `${Math.round(a.p * 100)}%`}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={e.pie}>
        <Pressable onPress={adjuntar} accessibilityLabel="Adjuntar archivos" style={({ pressed }) => [e.adj, pressed && { opacity: 0.5 }]}><Icono n="clip" color={C.dim} /></Pressable>
        <TextInput style={e.campo} value={txt} onChangeText={setTxt} placeholder="Escríbele a Claude" placeholderTextColor={C.dim} multiline autoCapitalize="sentences" />
        <Pressable onPress={enviar} accessibilityLabel="Enviar" style={({ pressed }) => [e.env, (pressed || !listo) && { opacity: 0.5 }]}><Icono n="enviar" color="#000" /></Pressable>
      </View>
      {menu && <Menu onClose={() => setMenu(false)} items={[
        ...(sesion?.enPc ? [] : [{ label: 'Abrir pestaña en el PC', onPress: () => { con.enviar({ t: 'pc', id }); } }]),
        ...(con.version < 2 ? [] : [
          { label: 'Cambiar nombre', onPress: () => setNombrar(true) },
          { label: completa ? 'Ver solo la conversación' : 'Ver la consola completa', onPress: () => modo(!completa) },
        ]),
        { label: 'Letra más grande', onPress: () => zoom(1) },
        { label: 'Letra más pequeña', onPress: () => zoom(-1) },
        { label: 'Copiar lo que se ve', onPress: () => pasar({ t: 'copiar' }) },
        { label: 'Copiar todo', onPress: () => pasar({ t: 'copiar', todo: true }) },
        { label: 'Cerrar pestaña', peligro: true, onPress: () => confirmarCierre(() => { con.enviar({ t: 'cerrar', id }); }) },
      ]} />}
      {nombrar && <Pedir titulo="Nombre de la pestaña" valor={sesion?.titulo ?? titulo} onClose={() => setNombrar(false)} onOk={(s) => { con.enviar({ t: 'nombre', id, s }); }} />}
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
  adj: { width: 36, height: 46, alignItems: 'center', justifyContent: 'center' },
  env: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
});

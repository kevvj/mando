import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ExpoSpeechRecognitionModule as Voz, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { AppState, BackHandler, Image, Keyboard, Linking, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { File } from 'expo-file-system';
import { elegir, nuevoN, subir, type Adjunto } from './archivos';
import { audioBase64, audiosDe, borrarGrabacion, guardarAudio } from './audios';
import { viendoChat } from './avisos';
import * as recibidos from './recibidos';
import { con, type Sesion } from './conexion';
import html from './consola/html';
import { ESTADO } from './Explorador';
import Muneco from './Muneco';
import { cerrarPestana } from './cerrar';
import { C, Icono, Menu, Pedir } from './ui';
import VistaPrevia, { type Salida } from './VistaPrevia';

// [texto, lo que se manda a la consola, descripción]
const TECLAS: [string, string, string][] = [
  ['Esc', '\x1b', 'Detener'], ['↑', '\x1b[A', 'Arriba'], ['↓', '\x1b[B', 'Abajo'], ['Enter', '\r', 'Aceptar'], ['Modo', '\x1b[Z', 'Cambiar modo'],
  ['Tab', '\t', 'Tab'], ['←', '\x1b[D', 'Izquierda'], ['→', '\x1b[C', 'Derecha'], ['Espacio', ' ', 'Espacio'], ['Borrar', '\x7f', 'Borrar'],
  ['Ctrl+O', '\x0f', 'Ver detalles'], ['Ctrl+C', '\x03', 'Control C'],
];
const borradores = new Map<string, string>();
const adjuntos = new Map<string, Adjunto[]>();
/** A qué se responde. cabeza: el primer renglón que lee Claude. */
type Cita = { cabeza: string; de: string; s: string; img: string };
const citas = new Map<string, Cita>();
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
  const [cita, setCita] = useState<Cita | null>(citas.get(id) ?? null);
  const ponCita = (c: Cita | null) => { if (c) citas.set(id, c); else citas.delete(id); setCita(c); };
  const campo = useRef<ComponentRef<typeof TextInput>>(null);
  const quedan = useRef(adj);
  const ponAdj = (l: Adjunto[]) => { quedan.current = l; adjuntos.set(id, l); setAdj(l); };
  // Lo de la vista previa: qué se está viendo y, mientras sube, el comentario con el que saldrá solo.
  const [previa, setPrevia] = useState<File[] | null>(null);
  const solo = useRef<string | null>(null);
  const juntar = (s: string) => setTxt((t) => [s, t].filter((x) => x.trim()).join('\n'));
  const noSalio = (msg: string, saliendo?: boolean) => {
    const pie = solo.current;
    if (pie === null) return;
    solo.current = null;
    if (saliendo) borradores.set(id, [pie, borradores.get(id) ?? ''].filter((x) => x.trim()).join('\n')); else juntar(pie);
    if (msg) aviso(msg);
  };
  const [nombrar, setNombrar] = useState(false);
  const [completa, setCompleta] = useState(false);
  const [menu, setMenu] = useState(false);
  // Lo que se ve en grande (su número): la página ocupa toda la pantalla y Atrás lo cierra.
  const [grande, setGrande] = useState('');
  const enGrande = useRef('');
  const agrandar = (f: string) => { enGrande.current = f; setGrande(f); };
  useEffect(() => {
    if (!grande) return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => { pasar({ t: 'cierra' }); agrandar(''); return true; });
    return () => s.remove();
  }, [grande]);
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
  useEffect(() => () => { con.enviar({ t: 'soltar' }); quedan.current = quedan.current.filter((a) => a.ruta); adjuntos.set(id, quedan.current); noSalio('Saliste antes de que terminara de subir: no se envió', true); }, [id]);
  useEffect(() => {
    viendoChat(id);
    const s = AppState.addEventListener('change', (x) => { if (x === 'active') viendoChat(id); });
    return () => { s.remove(); viendoChat(''); };
  }, [id]);
  useEffect(() => { borradores.set(id, txt); }, [txt, id]);

  const deWeb = async (raw: string) => {
    const m = JSON.parse(raw);
    if (m.t === 'lista') { pasar({ t: 'modo', completa: completa || con.version < 2 }); if (letra !== 12) pasar({ t: 'letra', px: letra }); pasar({ t: 'audios', l: audiosDe(id) }); }
    else if (m.t === 'oir') { const b = await audioBase64(m.k); pasar(b ? { t: 'sonido', k: m.k, b } : { t: 'sonido', k: m.k, falla: true }); }
    else if (m.t === 'f-imagen') recibidos.tener(m.a).then((x) => pasar({ t: 'archivo', f: m.a.f, img: x.uri }), () => pasar({ t: 'archivo', f: m.a.f, falla: true }));
    else if (m.t === 'f-grande') {
      const { a } = m;
      Keyboard.dismiss();
      agrandar(a.f);
      if (!m.tengo) recibidos.tener(a, (p) => pasar({ t: 'archivo', f: a.f, p })).then((x) => pasar({ t: 'archivo', f: a.f, p: null, url: x.uri }), (x) => pasar({ t: 'archivo', f: a.f, p: null, falla: (x as Error).message }));
    } else if (m.t === 'f-cierra') agrandar('');
    else if (m.t === 'f-abrir' || m.t === 'f-guardar') {
      const p = (x: number) => pasar({ t: 'archivo', f: m.a.f, p: x });
      try {
        await (m.t === 'f-abrir' ? recibidos.abrir : recibidos.guardar)(m.a, p);
        if (m.t === 'f-guardar') aviso('Guardado en Descargas');
      } catch (x) { aviso((x as Error).message); }
      pasar({ t: 'archivo', f: m.a.f, p: null });
    }
    else if (m.t === 'tam') {
      tam.current = { cols: m.cols, rows: m.rows };
      if (viendo.current) con.enviar({ t: 'tam', id, ...tam.current }); else ver();
    } else if (m.t === 'antes') con.enviar({ t: 'antes', id, hasta: m.hasta, todo: m.todo });
    else if (m.t === 'responder') { ponCita({ cabeza: m.cabeza, de: m.de, s: m.s, img: m.img }); campo.current?.focus(); }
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
  // pie: el comentario de la vista previa; lo escrito aparte se queda en su lugar.
  const enviar = (dicho?: string, pie?: string) => {
    if (dicho === undefined && adj.some((a) => !a.ruta)) return aviso('Espera a que termine de subir');
    const lo = dicho ?? [pie ?? txt.trimEnd(), ...adj.map((a) => a.ruta)].filter(Boolean).join('\n');
    const s = cita && lo.trim() ? `${cita.cabeza}\n${lo}` : lo;
    // Que Claude lo lea enseguida, sin esperar a terminar; a una pregunta abierta o a una orden (/) le va un Enter normal.
    const ya = sesion?.estado !== 'waiting' && !s.startsWith('/');
    const ok = s.trim() ? con.enviar({ t: 'texto', id, s, ya }) : con.enviar({ t: 'in', id, d: '\r' });
    if (ok && s !== lo) ponCita(null);
    if (dicho !== undefined) { if (!ok) { setTxt(dicho); aviso('Sin conexión con el PC: quedó escrito'); } }
    else if (ok) { if (pie === undefined) setTxt(''); ponAdj([]); } else { aviso('Sin conexión con el PC'); if (pie) juntar(pie); }
  };
  const enviarR = useRef(enviar); enviarR.current = enviar;

  // ---------- Audio, como en WhatsApp: mantener pulsado el micrófono, soltar para enviar, deslizar a la izquierda para cancelar.
  // Android lo pasa a texto mientras se habla (Claude no oye audio); se manda como un mensaje escrito.
  const [grabando, setGrabando] = useState(false);
  const [oido, setOido] = useState('');
  const [seg, setSeg] = useState(0);
  const [corre, setCorre] = useState(0); // cuánto se deslizó (px, negativo)
  const voz = useRef({ finales: '', parcial: '', mandar: false, activa: false, t0: 0, niveles: [] as number[], uri: null as string | null, dur: 0, audioFin: false, enviado: null as string | null });
  const pulsado = useRef(false);
  const junto = () => `${voz.current.finales} ${voz.current.parcial}`.trim();
  useSpeechRecognitionEvent('result', (ev) => {
    const t = ev.results[0]?.transcript?.trim() ?? '';
    if (ev.isFinal) { if (t) voz.current.finales = `${voz.current.finales} ${t}`.trim(); voz.current.parcial = ''; } else voz.current.parcial = t;
    setOido(junto());
  });
  useSpeechRecognitionEvent('error', (ev) => {
    if (voz.current.mandar && ev.error !== 'no-speech' && ev.error !== 'aborted') aviso(ev.error === 'network' ? 'Sin internet para pasar el audio a texto' : 'No se pudo oír el audio');
  });
  // El audio se guarda en el celular (para verlo y oírlo aquí); a Claude solo le llega el texto.
  const guardar = () => {
    const v = voz.current;
    if (v.enviado === null) return;
    guardarAudio(id, v.enviado, v.uri, v.dur || Date.now() - v.t0, v.niveles);
    v.enviado = null; v.uri = null;
    pasar({ t: 'audios', l: audiosDe(id) });
  };
  useSpeechRecognitionEvent('volumechange', (ev) => { if (voz.current.activa) voz.current.niveles.push(Math.max(0, ev.value)); });
  useSpeechRecognitionEvent('audiostart', (ev) => { voz.current.t0 = ev.timestamp || voz.current.t0; });
  useSpeechRecognitionEvent('audioend', (ev) => {
    const v = voz.current;
    v.audioFin = true; v.uri = ev.uri; v.dur = ev.timestamp - v.t0;
    if (v.enviado !== null) guardar(); else if (!v.mandar && !v.activa) { borrarGrabacion(ev.uri); v.uri = null; }
  });
  useSpeechRecognitionEvent('end', () => {
    const v = voz.current, s = junto();
    v.activa = false; setGrabando(false); setOido(''); setCorre(0);
    if (v.mandar) {
      if (s) {
        enviarR.current(s);
        v.enviado = s;
        if (v.audioFin) guardar(); else setTimeout(guardar, 2500); // si el archivo no llega, queda sin sonido
      } else aviso('No se entendió nada');
    } else if (v.audioFin) { borrarGrabacion(v.uri); v.uri = null; }
    v.mandar = false;
  });
  useEffect(() => {
    if (!grabando) return;
    const r = setInterval(() => setSeg(Math.floor((Date.now() - voz.current.t0) / 1000)), 250);
    return () => clearInterval(r);
  }, [grabando]);
  useEffect(() => () => { if (voz.current.activa) Voz.abort(); }, []);
  const empezar = async () => {
    const p = await Voz.getPermissionsAsync();
    if (!p.granted) {
      const q = await Voz.requestPermissionsAsync();
      if (q.granted) aviso('Listo. Mantén pulsado para grabar');
      else aviso('Mando necesita el micrófono para los audios');
      return false;
    }
    if (!Voz.isRecognitionAvailable()) { aviso('Este celular no tiene reconocimiento de voz (instala la app de Google)'); return false; }
    if (!pulsado.current) { aviso('Mantén pulsado para grabar'); return false; }
    voz.current = { finales: '', parcial: '', mandar: false, activa: true, t0: Date.now(), niveles: [], uri: null, dur: 0, audioFin: false, enviado: null };
    setSeg(0); setOido(''); setCorre(0); setGrabando(true);
    Voz.start({ lang: 'es-CO', interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1, recordingOptions: { persist: true }, volumeChangeEventOptions: { enabled: true, intervalMillis: 100 } });
    return true;
  };
  const soltar = (mandar: boolean) => {
    const v = voz.current;
    if (!v.activa) return;
    if (mandar && Date.now() - v.t0 < 500) { mandar = false; aviso('Mantén pulsado para grabar'); }
    v.mandar = mandar;
    if (mandar) Voz.stop(); else Voz.abort();
  };
  const CANCELA = 110;
  const mic = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { pulsado.current = true; empezar(); },
    onPanResponderMove: (_, g) => {
      setCorre(Math.min(0, g.dx));
      if (g.dx < -CANCELA && voz.current.activa) soltar(false);
    },
    onPanResponderRelease: () => { pulsado.current = false; soltar(true); },
    onPanResponderTerminate: () => { pulsado.current = false; soltar(false); },
  })).current;
  const quitar = (n: number) => { ponAdj(quedan.current.filter((a) => a.n !== n)); if (!quedan.current.length) noSalio(''); };
  const adjuntar = async () => {
    if (!listo) return aviso('Sin conexión con el PC');
    if (con.version < 2) return aviso('Reinicia Mando en el PC para poder enviar archivos');
    try {
      const l = await elegir();
      if (l.length) setPrevia(l);
    } catch (x) { aviso((x as Error).message); }
  };
  const subirTodo = async (l: Salida[], pie: string) => {
    setPrevia(null);
    if (!l.length) return juntar(pie);
    solo.current = [solo.current ?? '', pie].filter(Boolean).join('\n'); setTxt('');
    const nuevos = l.map((x) => ({ ...x, n: nuevoN(), p: 0 }));
    ponAdj([...quedan.current, ...nuevos.map(({ f, ...a }) => a)]);
    const cambia = (n: number, c: Partial<Adjunto>) => ponAdj(quedan.current.map((a) => (a.n === n ? { ...a, ...c } : a)));
    for (const { f, n, nombre } of nuevos) {
      const sigue = () => quedan.current.some((a) => a.n === n);
      if (!sigue()) continue;
      try {
        const ruta = await subir(f, nombre, (p) => { if (sigue()) cambia(n, { p }); }, sigue);
        if (ruta && sigue()) cambia(n, { ruta });
      } catch (x) { if (sigue()) { noSalio(`${(x as Error).message}. No se envió`); quitar(n); } }
    }
  };
  // Se manda solo cuando todo subió. Con una pregunta abierta no: el Enter la contestaría.
  useEffect(() => {
    if (solo.current === null || !adj.length || adj.some((a) => !a.ruta)) return;
    if (sesion?.estado === 'waiting') return noSalio('Claude te está preguntando algo: contéstale y luego envía');
    const pie = solo.current; solo.current = null;
    enviarR.current(undefined, pie);
  }, [adj]);
  const zoom = (d: number) => { letra = Math.min(20, Math.max(8, letra + d)); pasar({ t: 'letra', px: letra }); };
  const modo = (c: boolean) => { setCompleta(c); toda.current = c; pasar({ t: 'modo', completa: c }); if (c) ver(); };
  const est = ESTADO[sesion?.estado ?? ''];

  return (
    <View style={{ flex: 1 }}>
      {!grande && <View style={e.cab}>
        <Pressable onPress={atras} hitSlop={10} accessibilityLabel="Atrás" style={e.ic}><Icono n="atras" /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={e.titulo} numberOfLines={1}>{sesion?.titulo ?? titulo}</Text>
          <Text style={e.sub} numberOfLines={1}>
            {est && <Text style={{ color: est[1] }}>{est[0]} · </Text>}{sesion?.ruta || 'Proyectos'}{sesion && !sesion.enPc ? ' · sin pestaña en el PC' : ''}
          </Text>
        </View>
        <Muneco estado={listo ? sesion?.estado || 'idle' : ''} />
        <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="Opciones" style={e.ic}><Icono n="puntos" /></Pressable>
      </View>}
      <WebView<{}>
        ref={web} source={{ html, baseUrl: 'file:///mando/' }} allowFileAccess originWhitelist={['about:*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:')}
        onMessage={(ev) => deWeb(ev.nativeEvent.data)} style={{ flex: 1, backgroundColor: C.bg }} overScrollMode="never" scrollEnabled={false}
        textZoom={100} setSupportMultipleWindows={false} mediaPlaybackRequiresUserAction={false} allowsFullscreenVideo
        menuItems={[{ label: 'Copiar', key: 'copiar' }, { label: 'Citar', key: 'citar' }, { label: 'Abrir enlace', key: 'abrir' }]}
        onCustomMenuSelection={(ev) => elegido(ev.nativeEvent)} onRenderProcessGone={() => { agrandar(''); viendo.current = false; web.current?.reload(); }}
      />
      {!grande && <>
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
      {cita && (
        <View style={e.cita}>
          <Icono n="responder" size={20} color={C.claude} />
          {!!cita.img && <Image source={{ uri: cita.img }} style={e.mini} />}
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.claude, fontSize: 13, fontWeight: '600' }}>{cita.de}</Text>
            <Text style={{ color: C.dim, fontSize: 14 }} numberOfLines={2}>{cita.s}</Text>
          </View>
          <Pressable onPress={() => ponCita(null)} hitSlop={12} accessibilityLabel="No responder a este mensaje"><Icono n="cerrar" size={20} color={C.dim} /></Pressable>
        </View>
      )}
      {grabando && (
        <View style={e.oido}>
          <Text style={{ color: oido ? C.text : C.dim, fontSize: 15 }} numberOfLines={6}>{oido || 'Te escucho…'}</Text>
        </View>
      )}
      <View style={e.pie}>
        <Pressable onPress={adjuntar} accessibilityLabel="Adjuntar archivos" style={({ pressed }) => [e.adj, pressed && { opacity: 0.5 }]}><Icono n="clip" color={C.dim} /></Pressable>
        {grabando ? (
          <View style={[e.campo, e.grab]}>
            <View style={e.punto} />
            <Text style={{ color: C.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{Math.floor(seg / 60)}:{String(seg % 60).padStart(2, '0')}</Text>
            <Text style={{ flex: 1, color: corre < -CANCELA / 2 ? C.mal : C.dim, fontSize: 14, textAlign: 'right', transform: [{ translateX: corre / 2 }] }} numberOfLines={1}>
              {corre < -CANCELA / 2 ? 'Suelta para cancelar' : '‹ Desliza para cancelar'}
            </Text>
          </View>
        ) : (
          <TextInput ref={campo} style={e.campo} value={txt} onChangeText={setTxt} placeholder="Escríbele a Claude" placeholderTextColor={C.dim} multiline autoCapitalize="sentences" />
        )}
        {txt.trim() || adj.length ? (
          <Pressable onPress={() => enviar()} accessibilityLabel="Enviar" style={({ pressed }) => [e.env, (pressed || !listo) && { opacity: 0.5 }]}><Icono n="enviar" color="#000" /></Pressable>
        ) : (
          <View {...mic.panHandlers} accessibilityLabel="Mantén pulsado para grabar un audio" accessibilityRole="button"
            style={[e.env, grabando && { backgroundColor: C.mal, transform: [{ scale: 1.25 }, { translateX: corre / 3 }] }, !listo && { opacity: 0.5 }]}>
            <Icono n={corre < -CANCELA / 2 ? 'basura' : 'micro'} color={grabando ? '#fff' : '#000'} />
          </View>
        )}
      </View>
      </>}
      {previa && <VistaPrevia archivos={previa} texto={txt} onCerrar={(s) => { setPrevia(null); setTxt(s); }} onEnviar={subirTodo} />}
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
        cerrarPestana(id),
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
  grab: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  punto: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.mal },
  cita: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginBottom: 8, backgroundColor: C.panel2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, borderLeftWidth: 3, borderLeftColor: C.claude },
  mini: { width: 40, height: 40, borderRadius: 6, backgroundColor: '#fff' },
  oido: { marginHorizontal: 10, marginBottom: 8, backgroundColor: C.panel2, borderRadius: 14, padding: 12, alignSelf: 'flex-end', maxWidth: '88%' },
  env: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
});

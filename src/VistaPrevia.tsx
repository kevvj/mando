// Antes de mandar archivos, como en WhatsApp: se ven, las fotos se recortan, giran, pintan y llevan texto, y los videos se recortan.
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Pressable, StyleSheet, TextInput, ToastAndroid, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Mando } from '../modules/mando-native/src';
import { elegir, nombreDe } from './archivos';
import type { Salida } from './envios';
import { C, Icono } from './ui';
import html from './vista/html';

type Item = { k: number; f: File; nombre: string; com: string; copia?: File };
type Hecho = { k: number; mini?: string; ext?: string; video?: { de: number; a: number; callado: boolean } };
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.SHORT);
const raiz = () => new Directory(Paths.cache, 'vista');
let sig = 0;

/** Una carpeta por vez: lo de la anterior puede estar subiendo todavía. Lo de hace más de un día se borra. */
export function carpetaNueva() {
  const r = raiz();
  if (!r.exists) r.create({ intermediates: true, idempotent: true });
  for (const d of r.list()) if (Date.now() - Number(d.name) > 24 * 3600_000) try { d.delete(); } catch {}
  const d = new Directory(r, String(Date.now()));
  d.create({ intermediates: true, idempotent: true });
  return d;
}
const clase = (f: File, nombre: string) => {
  const t = f.type || '';
  if (t.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(nombre)) return 'imagen';
  return t.startsWith('video/') || /\.(mp4|m4v|mov|webm|3gp|mkv)$/i.test(nombre) ? 'video' : 'archivo';
};

export default function VistaPrevia({ archivos, texto, onCerrar, onEnviar }: { archivos: File[]; texto: string; onCerrar: (texto: string) => void; onEnviar: (l: Salida[]) => void }) {
  const web = useRef<WebView<{}>>(null);
  // Cada cosa lleva su comentario; en el campo se ve el de la que está en pantalla. Lo que ya estaba escrito va con la primera.
  const [txt, setTxt] = useState(texto);
  const cual = useRef<Item | null>(null);
  const suelto = useRef(texto);
  const comentar = (s: string) => { if (cual.current) cual.current.com = s; else suelto.current = s; setTxt(s); };
  const [modo, setModo] = useState('');
  const [sale, setSale] = useState(false);
  const items = useRef<Item[]>([]);
  const partes = useRef(new Map<number, string[]>());
  const dir = useRef<Directory | null>(null);
  const vivo = useRef(true);
  const pasar = (m: object) => web.current?.injectJavaScript(`window.recibe(${JSON.stringify(m)});true;`);

  const poner = async (l: { f: File; com?: string }[]) => {
    const n: Item[] = l.map(({ f, com = '' }) => ({ k: ++sig, f, nombre: nombreDe(f), com }));
    if (suelto.current && n.length) { n[0].com = [suelto.current, n[0].com].filter(Boolean).join('\n'); suelto.current = ''; }
    items.current.push(...n);
    const tipos = new Map(n.map((x) => [x.k, clase(x.f, x.nombre)]));
    pasar({ t: 'items', puedeVideo: !!Mando?.recortarVideo, l: n.map((x) => ({ k: x.k, nombre: x.nombre, tam: x.f.size ?? 0, clase: tipos.get(x.k) })) });
    // La página solo lee archivos de la app: se copia lo que se puede ver.
    for (const x of n) {
      if (tipos.get(x.k) === 'archivo' || !vivo.current) continue;
      try {
        const c = new File(dir.current ??= carpetaNueva(), `${x.k}.${/\.([a-z0-9]{1,5})$/i.exec(x.nombre)?.[1] ?? 'dat'}`);
        if (Mando?.copiarArchivo) await Mando.copiarArchivo(x.f.uri, c.uri); else await x.f.copy(c);
        x.copia = c;
        pasar({ t: 'uri', k: x.k, uri: c.uri });
      } catch { pasar({ t: 'uri', k: x.k }); }
    }
  };
  const mas = async () => { try { const l = await elegir(); if (l.length && vivo.current) await poner(l.map((f) => ({ f }))); } catch (x) { aviso((x as Error).message); } };

  const cerrar = () => { onCerrar([suelto.current, ...items.current.map((x) => x.com)].filter((s) => s.trim()).join('\n')); };
  const atras = useRef(() => {});
  atras.current = () => { if (!sale) pasar({ t: 'atras' }); };
  useEffect(() => {
    Keyboard.dismiss();
    const s = BackHandler.addEventListener('hardwareBackPress', () => { atras.current(); return true; });
    return () => { vivo.current = false; s.remove(); };
  }, []);

  const terminar = async (l: Hecho[]) => {
    try {
      const r: Salida[] = [];
      for (const h of l) {
        const x = items.current.find((i) => i.k === h.k);
        if (!x) continue;
        const com = x.com.trim(), mini = h.mini, base = x.nombre.replace(/\.[^.]*$/, '') || 'archivo';
        if (h.ext) {
          const f = new File(dir.current ??= carpetaNueva(), `${x.k}-editada.${h.ext}`);
          await f.write((partes.current.get(h.k) ?? []).join(''), { encoding: 'base64' });
          r.push({ f, nombre: `${base}.${h.ext}`, com, mini });
        } else if (h.video && x.copia) {
          const f = new File(dir.current ??= carpetaNueva(), `${x.k}-corto.mp4`);
          try { await Mando!.recortarVideo!(x.copia.uri, f.uri, h.video.de, h.video.a, h.video.callado); } catch { throw new Error(`No se pudo recortar ${x.nombre}`); }
          r.push({ f, nombre: `${base}.mp4`, com, mini });
        } else r.push({ f: x.f, nombre: x.nombre, com, mini });
      }
      if (vivo.current) onEnviar(r);
    } catch (x) { setSale(false); aviso((x as Error).message); }
    partes.current.clear();
  };
  const deWeb = (raw: string) => {
    const m = JSON.parse(raw);
    if (m.t === 'lista') poner(items.current.length ? items.current.splice(0).map(({ f, com }) => ({ f, com })) : archivos.map((f) => ({ f }))); // si la página se reinició, se vuelve a empezar
    else if (m.t === 'cerrar') { if (!sale) cerrar(); }
    else if (m.t === 'mas') { if (!sale) mas(); }
    else if (m.t === 'modo') setModo(m.m);
    else if (m.t === 'elige') { cual.current = items.current.find((x) => x.k === m.k) ?? null; setTxt(cual.current?.com ?? ''); }
    else if (m.t === 'quita') {
      const x = items.current.find((i) => i.k === m.k);
      items.current = items.current.filter((i) => i !== x);
      // Lo que ya estaba escrito en el chat no se pierde al quitar la primera.
      if (x && texto && x.com.startsWith(texto)) { const o = items.current[0]; if (!o) suelto.current = x.com; else if (!o.com) { o.com = x.com; if (cual.current === o) setTxt(o.com); } }
    }
    else if (m.t === 'parte') { const l = partes.current.get(m.k) ?? []; l.push(m.b64); partes.current.set(m.k, l); }
    else if (m.t === 'no') { partes.current.clear(); setSale(false); aviso(m.msg); }
    else if (m.t === 'sale') terminar(m.l);
  };
  const enviar = () => { if (sale) return; Keyboard.dismiss(); partes.current.clear(); setSale(true); pasar({ t: 'entrega' }); };

  return (
    <View style={e.todo} accessibilityViewIsModal>
      <WebView<{}>
        ref={web} source={{ html, baseUrl: 'file:///mando/' }} allowFileAccess allowFileAccessFromFileURLs allowUniversalAccessFromFileURLs
        originWhitelist={['about:*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:')} onMessage={(ev) => deWeb(ev.nativeEvent.data)}
        style={{ flex: 1, backgroundColor: C.bg }} overScrollMode="never" scrollEnabled={false} textZoom={100} setSupportMultipleWindows={false} mediaPlaybackRequiresUserAction={false}
        onRenderProcessGone={() => { setModo(''); setSale(false); aviso('El celular se quedó sin memoria. Prueba con menos archivos'); web.current?.reload(); }}
      />
      {!modo && (
        <View style={e.pie}>
          <TextInput style={e.campo} value={txt} onChangeText={comentar} placeholder="Añade un comentario…" placeholderTextColor={C.dim} multiline autoCapitalize="sentences" editable={!sale} />
          <Pressable onPress={enviar} disabled={sale} accessibilityLabel="Enviar" style={({ pressed }) => [e.env, pressed && { opacity: 0.5 }]}>
            {sale ? <ActivityIndicator color="#000" /> : <Icono n="enviar" color="#000" />}
          </Pressable>
        </View>
      )}
      {sale && <View style={StyleSheet.absoluteFill} />}
    </View>
  );
}
const e = StyleSheet.create({
  todo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, zIndex: 20 },
  pie: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingBottom: 8 },
  campo: { flex: 1, color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 11, maxHeight: 110 },
  env: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
});

import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import * as Local from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, ToastAndroid, View } from 'react-native';
import nacl from 'tweetnacl';
import { con, type Aprobado, type PedidoAdmin } from './conexion';
import { Btn, C } from './ui';

// La llave que aprueba solo está aquí; el PC tiene la parte pública. Aprobar pide la huella o la clave de 4 números.
type Guardado = { semilla: string; sal: string; pin: string; fallos: number; hasta: number };
const LLAVE = 'admin', INTENTOS = 5, CASTIGO = 15 * 60_000;
const { hex, deHex } = require('../comun/cifrado') as { hex(u: Uint8Array): string; deHex(s: string): Uint8Array };
const utf8 = (s: string) => new TextEncoder().encode(s);
const leer = async (): Promise<Guardado | null> => JSON.parse((await SecureStore.getItemAsync(LLAVE)) ?? 'null');
const guardar = (g: Guardado) => SecureStore.setItemAsync(LLAVE, JSON.stringify(g));
const resumen = (sal: string, pin: string) => hex(nacl.hash(utf8(`${sal}:${pin}`)));
const aviso = (s: string) => ToastAndroid.show(s, ToastAndroid.LONG);
const SIN_PERMISO = 'Este celular no está autorizado. Actívalo en el menú de los tres puntos del inicio';

/** El mismo código que calcula el instalador en el PC. */
const codigoDe = async (pub: Uint8Array) =>
  hex(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, pub as Uint8Array<ArrayBuffer>))).slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');

let abrirPanel = () => {};
/** Desde el menú: las opciones de administrador. */
export const abrirAdmin = () => abrirPanel();
const hora = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const mandar = (o: object) => { if (!con.enviar(o)) aviso('Sin conexión con el PC'); };
const confirmar = (titulo: string, texto: string, boton: string, f: () => void) => Alert.alert(titulo, texto, [{ text: 'Cancelar', style: 'cancel' }, { text: boton, style: 'destructive', onPress: f }]);

/** Abre la instalación en el PC, sin escribir nada allá. */
const activarAdmin = () => Alert.alert('Aprobar cosas de administrador', 'Hazlo frente al PC: aquí creas una clave de 4 números y allá aceptas la ventana de Windows. Es una sola vez.', [
  { text: 'Cancelar', style: 'cancel' },
  { text: 'Empezar', onPress: () => { if (!con.enviar({ t: 'admin-instalar' })) aviso('Sin conexión con el PC'); } },
]);

const conHuella = async (promptMessage = 'Aprobar como administrador') => {
  try {
    if (!(await Local.hasHardwareAsync()) || !(await Local.isEnrolledAsync())) return false;
    return (await Local.authenticateAsync({ promptMessage, cancelLabel: 'Usar la clave', disableDeviceFallback: true })).success;
  } catch { return false; }
};
/** '' si es correcta, o qué pasó. El intento se anota antes de decir si acertó. */
async function probar(pin: string): Promise<string> {
  const g = await leer();
  if (!g) return SIN_PERMISO;
  if (Date.now() < g.hasta) return `Bloqueada. Prueba en ${Math.ceil((g.hasta - Date.now()) / 60_000)} min`;
  const bien = resumen(g.sal, pin) === g.pin, fallos = bien ? 0 : g.fallos + 1, bloquea = fallos >= INTENTOS;
  await guardar({ ...g, fallos: bloquea ? 0 : fallos, hasta: bloquea ? Date.now() + CASTIGO : 0 });
  return bien ? '' : bloquea ? 'Demasiados intentos. Bloqueada 15 min' : `Clave incorrecta. Intentos que quedan: ${INTENTOS - fallos}`;
}

function Teclado({ titulo, error, onPin }: { titulo: string; error: string; onPin: (p: string) => void }) {
  const [p, setP] = useState('');
  const toca = (k: string) => {
    if (k === '⌫') return setP(p.slice(0, -1));
    const n = p + k;
    if (n.length < 4) return setP(n);
    setP('');
    onPin(n);
  };
  return (
    <View style={{ gap: 16, alignItems: 'center' }}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: '600', textAlign: 'center' }}>{titulo}</Text>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: C.dim, backgroundColor: i < p.length ? C.text : 'transparent' }} />)}
      </View>
      <Text style={{ color: C.mal, minHeight: 20, textAlign: 'center' }}>{error}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 254, gap: 12 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => (k ? (
          <Pressable key={i} accessibilityLabel={k === '⌫' ? 'Borrar' : k} onPress={() => toca(k)} style={({ pressed }) => ({ width: 76, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#444' : C.panel2 })}>
            <Text style={{ color: C.text, fontSize: 22 }}>{k}</Text>
          </Pressable>
        ) : <View key={i} style={{ width: 76, height: 58 }} />))}
      </View>
    </View>
  );
}

export default function Admin({ listo }: { listo: boolean }) {
  const [cola, setCola] = useState<PedidoAdmin[]>([]);
  const [alta, setAlta] = useState<'' | 'pregunta' | 'crear' | 'repetir' | 'codigo'>('');
  const [clave, setClave] = useState(false);
  const [panel, setPanel] = useState<'' | 'menu' | 'aviso' | 'aprobado' | 'clave'>('');
  const [activo, setActivo] = useState(false); // este celular ya tiene su llave
  const [aprobado, setAprobado] = useState<Aprobado[]>([]);
  const ajustes = useSyncExternalStore(con.alCambiar, () => con.ajustes);
  const alAcertar = useRef(() => {}), volver = useRef<'menu' | 'aviso'>('menu');
  const [error, setError] = useState('');
  const [codigo, setCodigo] = useState('');
  const primero = useRef(''), ocupado = useRef(false);
  const p = cola[0];

  useEffect(() => {
    const quita = con.oir((m) => {
      if (m.t === 'hola') { if ((m.version ?? 1) >= 4) con.enviar({ t: 'puedo' }); }
      else if (m.t === 'admin') setCola((l) => [...l.filter((x) => x.n !== m.n), m]);
      else if (m.t === 'admin-fin') setCola((l) => l.filter((x) => x.n !== m.n));
      else if (m.t === 'admin-alta') { setError(''); setAlta('pregunta'); }
      else if (m.t === 'aprobado') setAprobado(m.lista);
      else if (m.t === 'admin-alta-fin') setAlta((a) => (a === 'codigo' ? a : ''));
    });
    if (con.estado === 'listo' && con.version >= 4) con.enviar({ t: 'puedo' });
    return quita;
  }, []);
  useEffect(() => {
    abrirPanel = () => { setError(''); setPanel('menu'); leer().then((g) => setActivo(!!g), () => {}); };
    return () => { abrirPanel = () => {}; };
  }, []);
  // Al reconectar, el PC manda otra vez lo pendiente.
  useEffect(() => { if (!listo) { setCola([]); setPanel(''); setAlta((a) => (a === 'codigo' ? a : '')); } }, [listo]);
  useEffect(() => { setClave(false); setError(''); }, [p?.nonce]);

  const una = async (f: () => Promise<void>) => {
    if (ocupado.current) return;
    ocupado.current = true;
    try { await f(); } catch { aviso('No se pudo. Prueba otra vez.'); } finally { ocupado.current = false; }
  };
  const firmar = async (x: PedidoAdmin) => {
    const g = await leer();
    if (!g) return aviso(SIN_PERMISO);
    // Se firma justo lo que se mostró: el PC no puede cambiarlo después.
    const f = nacl.sign.detached(utf8('mando-admin\0' + JSON.stringify([x.nonce, x.cwd, x.cmd])), nacl.sign.keyPair.fromSeed(deHex(g.semilla)).secretKey);
    if (!con.enviar({ t: 'admin-si', n: x.n, firma: hex(f) })) aviso('Sin conexión con el PC');
  };
  const aprobar = (x: PedidoAdmin) => una(async () => {
    if (!(await leer())) return aviso(SIN_PERMISO);
    if (await conHuella()) return firmar(x);
    setError('');
    setClave(true);
  });
  const conClave = (x: PedidoAdmin) => (pin: string) => una(async () => {
    const mal = await probar(pin);
    setError(mal);
    if (mal) return;
    setClave(false);
    await firmar(x);
  });
  /** Lo delicado pide la huella, o la clave de 4 números. */
  const conPermiso = (desde: 'menu' | 'aviso', mensaje: string, f: () => void) => una(async () => {
    if (!(await leer())) { setPanel(''); return activarAdmin(); }
    if (await conHuella(mensaje)) return f();
    alAcertar.current = f; volver.current = desde;
    setError('');
    setPanel('clave');
  });
  const claveDelPanel = (pin: string) => una(async () => {
    const mal = await probar(pin);
    setError(mal);
    if (!mal) { setPanel('menu'); alAcertar.current(); }
  });
  const sinPermisos = (horas: number) => conPermiso('aviso', 'No pedir permisos', () => { mandar({ t: 'sin-permisos', horas }); setPanel('menu'); });
  const rechazar = (x: PedidoAdmin) => { con.enviar({ t: 'admin-no', n: x.n }); setCola((l) => l.filter((y) => y.n !== x.n)); };
  const crear = (pin: string) => una(async () => {
    if (alta === 'crear') { primero.current = pin; setError(''); return setAlta('repetir'); }
    if (pin !== primero.current) { setError('No coinciden. Empieza otra vez'); return setAlta('crear'); }
    const semilla = getRandomBytes(32), sal = hex(getRandomBytes(16)), { publicKey } = nacl.sign.keyPair.fromSeed(semilla);
    await guardar({ semilla: hex(semilla), sal, pin: resumen(sal, pin), fallos: 0, hasta: 0 });
    setCodigo(await codigoDe(publicKey));
    setAlta('codigo');
    con.enviar({ t: 'admin-alta-si', pub: hex(publicKey) });
  });

  const dejar = () => { if (alta !== 'codigo') con.enviar({ t: 'admin-alta-no' }); setAlta(''); };

  if (!p && !alta && !panel) return null;
  const renglones = p ? p.cmd.split('\n').length : 0;
  return (
    <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={() => { if (alta) dejar(); else if (p) setClave(false); else setPanel(panel === 'clave' ? volver.current : panel === 'menu' ? '' : 'menu'); }}>
      <View style={{ flex: 1, backgroundColor: '#000C', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 22, paddingBottom: 34, gap: 16, maxHeight: '92%' }}>
          {alta === 'pregunta' ? (<>
            <Text style={tit}>¿Aprobar cosas de administrador desde este celular?</Text>
            <Text style={sub}>Cuando Claude necesite permiso de administrador en el PC, verás aquí el comando y lo apruebas con tu huella o con una clave de 4 números que vas a crear ahora.</Text>
            <Btn primary label="Crear la clave" onPress={() => setAlta('crear')} />
            <Btn label="Ahora no" onPress={dejar} />
          </>) : alta === 'crear' || alta === 'repetir' ? (
            <Teclado key={alta} titulo={alta === 'crear' ? 'Crea una clave de 4 números' : 'Repite la clave'} error={error} onPin={crear} />
          ) : alta === 'codigo' ? (<>
            <Text style={tit}>Compara este código en el PC</Text>
            <Text style={{ color: C.aviso, fontSize: 28, fontWeight: '700', textAlign: 'center', letterSpacing: 2 }}>{codigo}</Text>
            <Text style={sub}>Acepta el permiso de administrador en el PC. Si el código es igual, responde que sí allá. Si es distinto, cancela.</Text>
            <Btn primary label="Entendido" onPress={() => setAlta('')} />
          </>) : !p ? (
            panel === 'aviso' ? (<>
              <Text style={tit}>¿Que Claude deje de pedir permiso?</Text>
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 12 }}>
                <Text style={sub}>Vale para todos los chats de Mando en {con.pc || 'este PC'}, también los que ya están abiertos.</Text>
                <Text style={{ color: C.aviso, fontSize: 14, lineHeight: 21 }}>{'• Podrá ejecutar comandos, y cambiar o borrar archivos, sin preguntarte.\n• Un error suyo, o instrucciones escondidas en una página o archivo que lea, se ejecutarían sin que las veas.\n• Lo que borre o publique puede no tener vuelta atrás.'}</Text>
                <Text style={sub}>{'Te seguirá preguntando:\n• Lo de administrador de Windows, con tu huella o clave.\n• Sus dudas y sus planes: eso lo decides tú.\n• Lo que tengas prohibido en tus ajustes de Claude sigue prohibido.\n\nTodo lo que se apruebe solo queda anotado y lo ves en «Lo que se aprobó solo». Lo apagas cuando quieras.'}</Text>
              </ScrollView>
              <Btn primary label="Activar por 1 hora" onPress={() => sinPermisos(1)} />
              <Btn label="Activar por 8 horas" onPress={() => sinPermisos(8)} />
              <Btn label="Activar hasta que lo apague" onPress={() => sinPermisos(-1)} />
              <Btn label="Cancelar" onPress={() => setPanel('menu')} />
            </>) : panel === 'clave' ? (<>
              <Teclado titulo="Tu clave de 4 números" error={error} onPin={claveDelPanel} />
              <Btn label="Volver" onPress={() => setPanel(volver.current)} />
            </>) : panel === 'aprobado' ? (<>
              <Text style={tit}>Lo que se aprobó solo</Text>
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 12 }}>
                {aprobado.length ? aprobado.map((x, i) => (
                  <View key={i}>
                    <Text style={{ color: C.dim, fontSize: 12 }}>{new Date(x.c).getDate()}/{new Date(x.c).getMonth() + 1} {hora(x.c)} · {x.d} · {x.h}</Text>
                    <Text selectable style={{ color: C.text, fontFamily: 'monospace', fontSize: 13 }}>{x.q}</Text>
                  </View>
                )) : <Text style={sub}>Todavía nada.</Text>}
              </ScrollView>
              <Btn label="Volver" onPress={() => setPanel('menu')} />
            </>) : (<>
              <Text style={tit}>Administrador</Text>
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 10 }}>
                {con.version < 6 && <Text style={sub}>El PC todavía no se actualiza: por ahora solo está la primera opción.</Text>}
                <Btn label={activo ? 'Autorizar otra vez este celular' : 'Aprobar cosas de administrador'} onPress={() => { setPanel(''); activarAdmin(); }} />
                {con.version >= 6 && (<>
                  {ajustes.sinPermisos ? (<>
                    <Text style={{ color: C.aviso, fontSize: 14, textAlign: 'center' }}>Claude no está pidiendo permisos {ajustes.sinPermisos < 0 ? '(sin límite)' : `hasta las ${hora(ajustes.sinPermisos)}`}</Text>
                    <Btn primary label="Volver a pedir permisos" onPress={() => mandar({ t: 'sin-permisos', horas: 0 })} />
                  </>) : <Btn label="No pedir permisos" onPress={() => setPanel('aviso')} />}
                  <Btn label="Lo que se aprobó solo" onPress={() => { mandar({ t: 'aprobado' }); setPanel('aprobado'); }} />
                  <Btn label="Detener todos los chats" onPress={() => confirmar('¿Detener todos los chats?', 'Claude deja lo que esté haciendo en cada uno (no se cierran) y vuelve a pedir permisos.', 'Detener', () => mandar({ t: 'orden', que: 'detener' }))} />
                  <Btn label="Bloquear el PC" onPress={() => { mandar({ t: 'orden', que: 'bloquear' }); aviso('PC bloqueado. Claude sigue trabajando'); }} />
                  <Btn label="Reiniciar Mando" onPress={() => { mandar({ t: 'orden', que: 'reiniciar' }); aviso('Se reinicia cuando todos los chats terminen'); }} />
                  {ajustes.apaga ? <Btn primary label="Cancelar el apagado" onPress={() => mandar({ t: 'orden', que: 'no-apagar' })} />
                    : <Btn label="Apagar el PC" onPress={() => {
                      const n = con.sesiones.filter((s) => s.estado !== 'idle').length;
                      confirmar('¿Apagar el PC?', `${n ? `Hay ${n} ${n > 1 ? 'chats' : 'chat'} sin terminar. ` : ''}Se pierde lo que no esté guardado, y no podrás prenderlo desde aquí. Tienes 1 minuto para cancelar.`, 'Apagar', () => { conPermiso('menu', 'Apagar el PC', () => mandar({ t: 'orden', que: 'apagar' })); });
                    }} />}
                </>)}
              </ScrollView>
              <Btn label="Cerrar" onPress={() => setPanel('')} />
            </>)
          ) : clave ? (<>
            <Teclado titulo="Tu clave de 4 números" error={error} onPin={conClave(p)} />
            <Btn label="Volver" onPress={() => setClave(false)} />
          </>) : (<>
            <Text style={tit}>Claude pide permiso de administrador</Text>
            <Text style={sub}>{p.titulo} · {p.cwd}</Text>
            <ScrollView style={{ flexGrow: 0, flexShrink: 1, backgroundColor: C.bg, borderRadius: 12 }} contentContainerStyle={{ padding: 14 }} persistentScrollbar>
              <Text selectable style={{ color: C.text, fontFamily: 'monospace', fontSize: 13, lineHeight: 19 }}>{p.cmd}</Text>
            </ScrollView>
            <Text style={{ color: C.aviso, fontSize: 13 }}>{renglones > 1 ? `Son ${renglones} renglones: léelos todos. ` : ''}Puede cambiar cualquier cosa del PC. Aprueba solo si sabes qué hace.</Text>
            <Btn primary label="Aprobar" onPress={() => aprobar(p)} />
            <Btn label="Rechazar" onPress={() => rechazar(p)} />
          </>)}
        </View>
      </View>
    </Modal>
  );
}
const tit = { color: C.text, fontSize: 18, fontWeight: '700' } as const, sub = { color: C.dim, fontSize: 14, lineHeight: 20 } as const;

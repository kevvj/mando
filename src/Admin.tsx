import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import * as Local from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, ToastAndroid, View } from 'react-native';
import nacl from 'tweetnacl';
import { con, type PedidoAdmin } from './conexion';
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

/** Desde el menú: abre la instalación en el PC, sin escribir nada allá. */
export const activarAdmin = () => Alert.alert('Aprobar cosas de administrador', 'Hazlo frente al PC: aquí creas una clave de 4 números y allá aceptas la ventana de Windows. Es una sola vez.', [
  { text: 'Cancelar', style: 'cancel' },
  { text: 'Empezar', onPress: () => { if (!con.enviar({ t: 'admin-instalar' })) aviso('Sin conexión con el PC'); } },
]);

const conHuella = async () => {
  try {
    if (!(await Local.hasHardwareAsync()) || !(await Local.isEnrolledAsync())) return false;
    return (await Local.authenticateAsync({ promptMessage: 'Aprobar como administrador', cancelLabel: 'Usar la clave', disableDeviceFallback: true })).success;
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
      else if (m.t === 'admin-alta-fin') setAlta((a) => (a === 'codigo' ? a : ''));
    });
    if (con.estado === 'listo' && con.version >= 4) con.enviar({ t: 'puedo' });
    return quita;
  }, []);
  // Al reconectar, el PC manda otra vez lo pendiente.
  useEffect(() => { if (!listo) { setCola([]); setAlta((a) => (a === 'codigo' ? a : '')); } }, [listo]);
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

  if (!p && !alta) return null;
  const renglones = p ? p.cmd.split('\n').length : 0;
  return (
    <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={() => { if (alta) dejar(); else if (clave) setClave(false); }}>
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
          </>) : clave ? (<>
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

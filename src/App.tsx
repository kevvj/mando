import * as Local from 'expo-local-authentication';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Alert, AppState, BackHandler, KeyboardAvoidingView, Text, ToastAndroid, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Admin from './Admin';
import { alTocarAviso } from './avisos';
import Boot from './Boot';
import Chat from './Chat';
import Credenciales from './Credenciales';
import { con, type Carpeta } from './conexion';
import Explorador, { olvidarCarpetas } from './Explorador';
import { enCamino } from './envios';
import MisPc from './MisPc';
import { agregar, cambiarPc, cargarPcs, dejarDeAvisar, elegido, guardarPcs, llaveAdmin, moverAdmin, nombrePc, porDireccion, quitar, type Pcs, type Vinculo } from './pcs';
import { Btn, C, Linea, Logo, Pedir } from './ui';
import BarraFondo from './BarraFondo';
import { apkLista, avanceFondo, interfazLista, prepararEnFondo, recargarYa, tomarRecarga } from './update';
import Vincular from './Vincular';

const BLOQUEO_MS = 2 * 60_000;
const recarga = tomarRecarga();
let desbloqueado = false;

export default function App() {
  const [entro, setEntro] = useState(false);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <BarraFondo />
          {entro ? <Candado><Principal actualizar={() => setEntro(false)} /></Candado> : <Boot onReady={() => setEntro(true)} />}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** Pide huella o PIN al entrar y al volver tras un rato: quien abra la app controla el PC. */
function Candado({ children }: { children: ReactNode }) {
  const [abierto, setAbierto] = useState(!!recarga?.abierto);
  desbloqueado = abierto;
  const pidiendo = useRef(false), salio = useRef(0);
  const pedir = async () => {
    if (pidiendo.current) return;
    pidiendo.current = true;
    try {
      const nivel = await Local.getEnrolledLevelAsync();
      const ok = nivel === Local.SecurityLevel.NONE || (await Local.authenticateAsync({ promptMessage: 'Entrar a Mando', cancelLabel: 'Cancelar' })).success;
      salio.current = 0;
      if (ok) setAbierto(true);
    } catch {} finally { pidiendo.current = false; }
  };
  useEffect(() => {
    if (!recarga?.abierto) pedir();
    const sub = AppState.addEventListener('change', (s) => {
      if (pidiendo.current) return;
      if (s === 'background') salio.current = Date.now();
      else if (s === 'active' && salio.current && Date.now() - salio.current > BLOQUEO_MS) { setAbierto(false); pedir(); }
    });
    return () => sub.remove();
  }, []);
  if (abierto) return <View style={{ flex: 1 }}>{children}</View>;
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28 }}><Logo /><Btn primary label="Desbloquear" onPress={pedir} /></View>;
}

// Fuera del componente: al desbloquear se vuelve a donde se estaba.
let guardado: { ruta: string; chat: { id: string; titulo: string } | null } = { ruta: recarga?.ruta ?? '', chat: null };
let pedido = 0;

function Principal({ actualizar }: { actualizar: () => void }) {
  const [pcs, setPcs] = useState<Pcs | undefined>(undefined);
  const pcsR = useRef(pcs);
  const pc = pcs && elegido(pcs);
  const [verPcs, setVerPcs] = useState(false);
  /** Escaneando otro PC: '' uno más; si no, la sala del que se vincula de nuevo. */
  const [vincula, setVincula] = useState<string | null>(null);
  /** Recién agregado: al conectar se le pregunta el nombre. */
  const [nuevoPc, setNuevoPc] = useState('');
  const [ruta, setRuta] = useState(guardado.ruta);
  const [chat, setChat] = useState(guardado.chat);
  const [abriendo, setAbriendo] = useState(false);
  const [carga, setCarga] = useState(false);
  const [halando, setHalando] = useState(false);
  const bajando = useSyncExternalStore(avanceFondo.oir, avanceFondo.valor) !== null;
  const [tarda, setTarda] = useState(false);
  const estado = useSyncExternalStore(con.alCambiar, () => con.estado);
  const sesiones = useSyncExternalStore(con.alCambiar, () => con.sesiones);
  const listo = estado === 'listo';
  const nuevo = useRef({ n: 0, titulo: '' });
  guardado = { ruta, chat };

  const ponerPcs = (x: Pcs, guarda = true) => {
    pcsR.current = x; setPcs(x);
    if (guarda) guardarPcs(x).catch(() => ToastAndroid.show('No se pudo guardar la lista de PC', ToastAndroid.LONG));
  };
  /** Deja el PC anterior del todo y pasa al que quedó elegido en x. */
  const pasarA = (x: Pcs) => {
    dejarDeAvisar(); olvidarCarpetas();
    guardado = { ruta: '', chat: null }; nuevo.current.n = -1;
    setAbriendo(false); setCarga(false); setHalando(false); setRuta(''); setChat(null);
    ponerPcs(x); con.iniciar(elegido(x));
  };
  const elegir = (s: string) => { const x = pcsR.current; if (x && x.cual !== s && x.lista.some((p) => p.s === s)) pasarA({ ...x, cual: s }); };
  const vincular = async (v: Vinculo) => {
    const x = pcsR.current ?? { lista: [], cual: '' }, de = vincula ?? '';
    const ya = x.lista.some((p) => p.s === v.s);
    if (de && de !== v.s) await moverAdmin(llaveAdmin(de), llaveAdmin(v.s)).catch(() => {});
    setVincula(null);
    if (!ya && !de && x.lista.length) setNuevoPc(v.s);
    pasarA(agregar(pcsR.current ?? x, v, de));
    if (ya && !de) ToastAndroid.show('Ese PC ya estaba en la lista', ToastAndroid.SHORT);
  };
  const quitarPc = (s: string) => {
    const x = pcsR.current;
    if (!x) return;
    if (x.cual === s) { setVerPcs(false); pasarA(quitar(x, s)); } else ponerPcs(quitar(x, s));
  };
  // Una notificación tocada puede llegar antes de saber qué PC hay.
  const espera = useRef<Parameters<Parameters<typeof alTocarAviso>[0]>[0] | null>(null);
  const irAviso = (d: NonNullable<typeof espera.current>) => {
    const x = pcsR.current;
    if (!x) { espera.current = d; return; }
    if (d.pc) {
      const p = porDireccion(x, d.pc);
      if (!p) return ToastAndroid.show('Esa notificación es de un PC que ya quitaste', ToastAndroid.LONG);
      if (p.s !== x.cual) pasarA({ ...x, cual: p.s });
    }
    const c = d.id ? { id: d.id, titulo: d.titulo } : null;
    const r = c ? guardado.ruta : /^(\.\.|[A-Za-z]:|\/)/.test(d.ruta) ? '' : d.ruta; // fuera de proyectos: al inicio
    guardado = { ruta: r, chat: c }; // por si justo ahora se bloquea y pide la huella
    nuevo.current.n = -1; // si se estaba abriendo otro, ya no salta a ese
    setVerPcs(false); setVincula(null); setAbriendo(false); setRuta(r); setChat(c);
  };
  useEffect(() => {
    let vivo = true;
    // Si Android no deja leer lo guardado, no se escribe encima: la próxima vez puede poder.
    cargarPcs().catch(() => ({ lista: [], cual: '' }) as Pcs).then((x) => {
      if (!vivo) return;
      ponerPcs(x, false); con.iniciar(elegido(x));
      const d = espera.current; espera.current = null;
      if (d) irAviso(d);
    });
    return () => { vivo = false; con.iniciar(null); };
  }, []);
  useEffect(() => con.oir((m) => {
    if (m.t === 'hola') { const x = pcsR.current, p = x && elegido(x); if (x && p && m.pc && p.h !== m.pc) ponerPcs(cambiarPc(x, p.s, { h: m.pc })); }
    else if (m.t === 'abierta' && m.n === nuevo.current.n) { setAbriendo(false); setChat({ id: m.id, titulo: nuevo.current.titulo }); }
    else if (m.t === 'error' && (!m.n || m.n === nuevo.current.n)) { setAbriendo(false); Alert.alert('Mando', m.msg); }
  }), []);
  useEffect(() => alTocarAviso(irAviso), []);
  useEffect(() => { if (!listo) setAbriendo(false); }, [listo]);
  // Conectar suele ser rápido: basta la barrita. El texto sale solo si tarda.
  useEffect(() => {
    setTarda(false);
    if (estado !== 'conectando') return;
    const r = setTimeout(() => setTarda(true), 3000);
    return () => clearTimeout(r);
  }, [estado]);

  const atras = () => {
    if (chat) { setChat(null); return true; }
    if (ruta) { setRuta(ruta.split('/').slice(0, -1).join('/')); return true; }
    return false;
  };
  // Botón atrás del celular: página anterior; en el inicio, dos veces para salir. Se registra una sola vez para que los menús abiertos respondan antes.
  const irAtras = useRef(atras), salir = useRef(0);
  irAtras.current = atras;
  useEffect(() => {
    const s = BackHandler.addEventListener('hardwareBackPress', () => {
      if (irAtras.current()) { salir.current = 0; return true; }
      if (Date.now() - salir.current < 2000) { salir.current = 0; return false; }
      salir.current = Date.now();
      ToastAndroid.show('Pulsa otra vez para salir', ToastAndroid.SHORT);
      return true;
    });
    return () => s.remove();
  }, []);
  // Las actualizaciones se bajan por detrás (al entrar, al volver, al salir de un chat o cambiar de carpeta, y cada 10 min;
  // máx. cada 20 s). La interfaz nueva entra apenas está bajada (recarga de un segundo, vuelve a la misma carpeta),
  // nunca dentro de un chat: ahí espera a que se salga. Una APK ya bajada se instala al volver a la app tras 2 min fuera.
  const ocupado = useRef(false);
  const pideNombre = listo && !!pc?.h && nuevoPc === pc.s;
  ocupado.current = abriendo || verPcs || vincula !== null || pideNombre;
  const revisar = async () => {
    await prepararEnFondo();
    if (interfazLista() && !guardado.chat && !ocupado.current && !enCamino() && AppState.currentState === 'active') {
      ToastAndroid.show('Actualizando…', ToastAndroid.SHORT);
      recargarYa(guardado.ruta, desbloqueado).catch(() => {});
    }
  };
  useEffect(() => {
    let salio = 0;
    const s = AppState.addEventListener('change', (x) => {
      if (x === 'background') { salio = Date.now(); return; }
      if (x !== 'active') return;
      if (salio && Date.now() - salio > 120_000 && !guardado.chat && !ocupado.current && !enCamino() && apkLista()) return actualizar();
      revisar();
    });
    const r = setInterval(revisar, 10 * 60_000);
    return () => { s.remove(); clearInterval(r); };
  }, []);
  useEffect(() => { revisar(); }, [chat, ruta]);

  /** Sin ultima es una conversación nueva. */
  const abrir = (r: string, ultima?: Carpeta['ultima']) => {
    nuevo.current = { n: ++pedido, titulo: ultima?.titulo ?? 'Conversación nueva' };
    if (con.enviar({ t: 'abrir', n: pedido, ruta: r, sid: ultima?.sid })) setAbriendo(true);
    else ToastAndroid.show('Sin conexión con el PC', ToastAndroid.SHORT);
  };

  if (!pcs) return null;
  if (!pc) return <Vincular key="primero" onListo={vincular} />;
  const varios = pcs.lista.length > 1, nombre = nombrePc(pc), quien = varios ? `«${nombre}»` : 'Tu PC';
  // Con otra llave por PC, nada de lo que estaba en pantalla (permisos, contraseñas a medias) pasa al otro.
  return (
    <View key={pc.s} style={{ flex: 1 }}>
      {/* Una sola barrita a la vez: manda la de actualizar, luego la de halar y luego esta. */}
      <Linea activa={!bajando && !halando && (estado === 'conectando' || abriendo || carga)} />
      {!listo && (estado !== 'conectando' || tarda) && (
        <View style={{ backgroundColor: C.panel2, paddingVertical: 9, paddingHorizontal: 16, gap: 8 }}>
          <Text style={{ color: estado === 'conectando' ? C.dim : C.aviso, textAlign: 'center' }}>
            {estado === 'conectando' ? `Conectando con ${varios ? quien : 'tu PC'}…` : estado === 'sin-pc' ? `${quien} está apagado, suspendido o sin internet.` : `Este celular ya no está vinculado${varios ? ` a ${quien}` : ''}.`}
          </Text>
          {estado === 'rechazado' && <Btn label="Vincular de nuevo" onPress={() => setVincula(pc.s)} />}
          {estado !== 'conectando' && varios && <Btn label="Cambiar de PC" onPress={() => setVerPcs(true)} />}
        </View>
      )}
      {chat
        ? <Chat key={chat.id} id={chat.id} titulo={chat.titulo} sesion={sesiones.find((s) => s.id === chat.id)} listo={listo} atras={() => setChat(null)} carga={setCarga} />
        : <Explorador key={ruta} ruta={ruta} sesiones={sesiones} listo={listo} abriendo={abriendo} ir={setRuta} atras={atras} verChat={(id, titulo) => setChat({ id, titulo })} abrir={abrir} pc={nombre} varios={varios} verPcs={() => setVerPcs(true)} carga={setCarga} halando={setHalando} />}
      <Admin listo={listo} />
      <Credenciales />
      {verPcs && <MisPc pcs={pcs} estado={estado} cerrar={() => setVerPcs(false)} elegir={elegir} agregar={() => setVincula('')} nombrar={(s, n) => { const x = pcsR.current; if (x) ponerPcs(cambiarPc(x, s, { n })); }} quitar={quitarPc} />}
      {pideNombre && <Pedir titulo="¿Cómo le pones a este PC?" valor={pc.h} onClose={() => setNuevoPc('')} onOk={(n) => { const x = pcsR.current; if (x) ponerPcs(cambiarPc(x, pc.s, { n })); }} />}
      {vincula !== null && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, zIndex: 30 }}><Vincular titulo={vincula ? `Vincula de nuevo ${quien}` : 'Agrega otro PC'} onListo={vincular} onCancelar={() => setVincula(null)} /></View>}
    </View>
  );
}

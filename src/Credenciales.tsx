import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { con, type PedidoCred } from './conexion';
import { Btn, C, Hoja } from './ui';

type Campo = PedidoCred['campos'][number];
const CAMPOS: Record<Campo, { nombre: string } & TextInputProps> = {
  correo: { nombre: 'Correo o usuario', autoComplete: 'username', keyboardType: 'email-address' },
  clave: { nombre: 'Contraseña', autoComplete: 'password' },
  codigo: { nombre: 'Código de verificación', autoComplete: 'one-time-code' },
};

/** Claude necesita entrar a una cuenta: se escribe aquí, Mando lo pone en el campo del PC y Claude no lo ve. Nada se guarda. */
export default function Credenciales() {
  const [cola, setCola] = useState<PedidoCred[]>([]);
  const p = cola[0];
  // Un corte no borra lo escrito (por ejemplo, al ir a otra app a copiar la clave). Al reconectar, el PC manda otra vez
  // lo pendiente y después sus ajustes: lo que no haya vuelto a llegar para entonces ya se cerró.
  const llegaron = useRef<Set<number> | null>(null);
  useEffect(() => con.oir((m) => {
    if (m.t === 'hola') llegaron.current = new Set();
    else if (m.t === 'cred') { llegaron.current?.add(m.n); setCola((l) => (l.some((x) => x.n === m.n) ? l : [...l, m])); }
    else if (m.t === 'cred-fin') setCola((l) => l.filter((x) => x.n !== m.n));
    else if (m.t === 'ajustes' && llegaron.current) { const si = llegaron.current; llegaron.current = null; setCola((l) => l.filter((x) => si.has(x.n))); }
  }), []);
  return p ? <Pedido key={p.n} p={p} /> : null;
}

function Pedido({ p }: { p: PedidoCred }) {
  const [poner, setPoner] = useState(false);
  const [v, setV] = useState<Partial<Record<Campo, string>>>({});
  const [ver, setVer] = useState(false);
  const [mandado, setMandado] = useState(false);
  // Un código se copia de un mensaje: los espacios de los lados sobran. En la contraseña cuentan.
  const valores = Object.fromEntries(p.campos.map((c) => [c, c === 'clave' ? v[c] ?? '' : (v[c] ?? '').trim()]));
  const [error, setError] = useState('');
  const cajas = useRef<Partial<Record<Campo, { focus(): void } | null>>>({});
  const mandar = () => {
    if (mandado) return;
    const falta = p.campos.find((c) => !valores[c]);
    if (falta) { setError(`Falta: ${CAMPOS[falta].nombre.toLowerCase()}`); cajas.current[falta]?.focus(); return; }
    if (!con.enviar({ t: 'cred-si', n: p.n, v: valores })) return setError('Sin conexión con el PC. Prueba en unos segundos');
    setError(''); setMandado(true);
  };
  // Si el PC contesta que algo está mal, se puede corregir.
  useEffect(() => con.oir((m) => { if (m.t === 'error') { setMandado(false); setError(m.msg); } }), []);
  const segura = !p.destino || p.destino.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(p.destino);
  const no = () => { if (!con.enviar({ t: 'cred-no', n: p.n })) setError('Sin conexión con el PC. Prueba en unos segundos'); };
  const peligro = !segura && <Text style={{ color: C.mal, fontSize: 13, lineHeight: 18 }}>Esta página no es segura (no usa https): otros podrían ver lo que escribas.</Text>;
  const mal = !!error && <Text style={{ color: C.mal, fontSize: 14 }}>{error}</Text>;
  if (!poner) return (
    <Hoja atras={() => {}}>
      <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>¿Quieres poner las credenciales de {p.sitio}?</Text>
      <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 14, gap: 4 }}>
        <Text style={{ color: C.dim, fontSize: 12 }}>Se escribe en el PC, en</Text>
        <Text selectable style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{p.destino || p.programa}</Text>
        {!!p.destino && <Text style={{ color: C.dim, fontSize: 12 }}>{p.programa}</Text>}
      </View>
      {peligro || <Text style={{ color: C.dim, fontSize: 14, lineHeight: 20 }}>Revisa que la dirección sea la de verdad.</Text>}
      <Text style={{ color: C.dim, fontSize: 14, lineHeight: 20 }}>Lo pide Claude en «{p.titulo}». Lo que escribas va cifrado y directo al campo: Claude no lo ve y no queda guardado. Después, Claude queda dentro de esa cuenta.</Text>
      {mal}
      <Btn primary label="Sí, ponerlas" onPress={() => { setError(''); setPoner(true); }} />
      <Btn label="No" onPress={no} />
    </Hoja>
  );
  // Compacto: con el teclado abierto tienen que caber los campos y los botones.
  return (
    <Hoja atras={() => setPoner(false)}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{p.destino || p.programa}</Text>
        {peligro}
        {p.campos.map((c, i) => {
          const { nombre, ...otras } = CAMPOS[c], ultimo = i === p.campos.length - 1;
          return (
            <View key={c}>
              <TextInput {...otras} ref={(x) => { cajas.current[c] = x; }} accessibilityLabel={nombre} placeholder={nombre} placeholderTextColor={C.dim} value={v[c] ?? ''}
                onChangeText={(s) => { setError(''); setV((x) => ({ ...x, [c]: s })); }} autoFocus={i === 0} maxLength={500} secureTextEntry={c === 'clave' && !ver} autoCapitalize="none" autoCorrect={false}
                returnKeyType={ultimo ? 'send' : 'next'} submitBehavior={ultimo ? 'blurAndSubmit' : 'submit'} onSubmitEditing={ultimo ? mandar : () => cajas.current[p.campos[i + 1]]?.focus()}
                style={{ color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 12, paddingLeft: 14, paddingRight: c === 'clave' ? 84 : 14, paddingVertical: 12 }} />
              {c === 'clave' && <Text onPress={() => setVer(!ver)} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, textAlignVertical: 'center', paddingHorizontal: 14, color: C.dim, fontSize: 13 }}>{ver ? 'Ocultar' : 'Mostrar'}</Text>}
            </View>
          );
        })}
        {mal}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn label="No" onPress={no} />
        <Btn primary label={mandado ? 'Enviando…' : 'Enviar al PC'} onPress={mandar} style={{ flex: 1, opacity: mandado ? 0.4 : 1 }} />
      </View>
    </Hoja>
  );
}

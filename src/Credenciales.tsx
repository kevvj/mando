import { useEffect, useState } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';
import { con, type PedidoCred } from './conexion';
import { Btn, C, Hoja, Largo } from './ui';

type Campo = PedidoCred['campos'][number];
const CAMPOS: Record<Campo, { nombre: string } & TextInputProps> = {
  correo: { nombre: 'Correo o usuario', autoComplete: 'username', keyboardType: 'email-address' },
  clave: { nombre: 'Contraseña', autoComplete: 'password' },
  codigo: { nombre: 'Código de verificación', autoComplete: 'one-time-code' },
};

/** Claude necesita entrar a una cuenta: se escribe aquí, Mando lo pone en el campo del PC y Claude no lo ve. Nada se guarda. */
export default function Credenciales({ listo }: { listo: boolean }) {
  const [cola, setCola] = useState<PedidoCred[]>([]);
  const p = cola[0];
  useEffect(() => con.oir((m) => {
    if (m.t === 'cred') setCola((l) => [...l.filter((x) => x.n !== m.n), m]);
    else if (m.t === 'cred-fin') setCola((l) => l.filter((x) => x.n !== m.n));
  }), []);
  // Al reconectar, el PC manda otra vez lo pendiente.
  useEffect(() => { if (!listo) setCola([]); }, [listo]);
  return p ? <Pedido key={p.n} p={p} /> : null;
}

function Pedido({ p }: { p: PedidoCred }) {
  const [poner, setPoner] = useState(false);
  const [v, setV] = useState<Partial<Record<Campo, string>>>({});
  const [ver, setVer] = useState(false);
  const [mandado, setMandado] = useState(false);
  // Un código se copia de un mensaje: los espacios de los lados sobran. En la contraseña cuentan.
  const valores = Object.fromEntries(p.campos.map((c) => [c, c === 'clave' ? v[c] ?? '' : (v[c] ?? '').trim()]));
  const completo = p.campos.every((c) => valores[c]);
  const mandar = () => { if (completo && !mandado && con.enviar({ t: 'cred-si', n: p.n, v: valores })) { setMandado(true); setV({}); } };
  // Si el PC contesta que algo está mal, se puede corregir.
  useEffect(() => con.oir((m) => { if (m.t === 'error') setMandado(false); }), []);
  const segura = !p.destino || p.destino.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(p.destino);
  return (
    <Hoja atras={() => setPoner(false)}>
      <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{poner ? p.sitio : `¿Quieres poner las credenciales de ${p.sitio}?`}</Text>
      <Largo keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
        <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 14, gap: 4 }}>
          <Text style={{ color: C.dim, fontSize: 12 }}>Se escribe en el PC, en</Text>
          <Text selectable style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{p.destino || p.programa}</Text>
          {!!p.destino && <Text style={{ color: C.dim, fontSize: 12 }}>{p.programa}</Text>}
        </View>
        <Text style={{ color: segura ? C.dim : C.mal, fontSize: 14, lineHeight: 20 }}>
          {segura ? 'Revisa que la dirección sea la de verdad.' : 'Esta página no es segura (no usa https): otros podrían ver lo que escribas.'}
        </Text>
        {poner ? p.campos.map((c, i) => {
          const { nombre, ...otras } = CAMPOS[c];
          return (
            <View key={c} style={{ gap: 6 }}>
              <Text style={{ color: C.dim, fontSize: 13 }}>{nombre}</Text>
              <TextInput {...otras} accessibilityLabel={nombre} value={v[c] ?? ''} onChangeText={(s) => setV((x) => ({ ...x, [c]: s }))} autoFocus={i === 0} maxLength={500}
                secureTextEntry={c === 'clave' && !ver} autoCapitalize="none" autoCorrect={false} onSubmitEditing={i === p.campos.length - 1 ? mandar : undefined}
                style={{ color: C.text, fontSize: 16, backgroundColor: C.panel2, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 }} />
              {c === 'clave' && <Text onPress={() => setVer(!ver)} style={{ color: C.dim, fontSize: 13, paddingVertical: 4 }}>{ver ? 'Ocultar' : 'Mostrar'}</Text>}
            </View>
          );
        }) : <Text style={{ color: C.dim, fontSize: 14, lineHeight: 20 }}>Lo pide Claude en «{p.titulo}». Lo que escribas va cifrado y directo al campo: Claude no lo ve y no queda guardado. Después, Claude queda dentro de esa cuenta.</Text>}
      </Largo>
      {poner ? <Btn primary label={mandado ? 'Enviando…' : 'Enviar al PC'} onPress={mandar} style={!completo || mandado ? { opacity: 0.4 } : undefined} />
        : <Btn primary label="Sí, ponerlas" onPress={() => setPoner(true)} />}
      <Btn label="No" onPress={() => con.enviar({ t: 'cred-no', n: p.n })} />
    </Hoja>
  );
}

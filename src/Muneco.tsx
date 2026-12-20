import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ALTO, ANCHO, dibujar } from './muneco-dibujo';

/** estado: el del chat, o '' sin conexión con el PC. */
export default function Muneco({ estado, alto = 32 }: { estado: string; alto?: number }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!estado) return;
    const r = setInterval(() => { if (AppState.currentState === 'active') setT((x) => x + 1); }, 160);
    return () => clearInterval(r);
  }, [estado]);
  return (
    <Svg width={(alto * ANCHO) / ALTO} height={alto} viewBox={`0 0 ${ANCHO} ${ALTO}`} accessible={false}>
      {dibujar(estado, t).map((p, i) => <Path key={i} d={p.d} fill={p.c} />)}
    </Svg>
  );
}

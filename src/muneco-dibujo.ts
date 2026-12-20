// El muñequito de Claude en cuadritos, con lo que hace en cada momento. Cada cuadrito mide 1 de ancho y 2 de alto, como en la consola.
export type Pieza = { d: string; c: string };
export const ANCHO = 28, ALTO = 16;
const PIEL = '#D97757', PC = '#8C8C8C', LUZ = '#22D3EE', AVISO = '#FBBF24', GRIS = '#6B6B6B';

const caja = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

/** t avanza de a uno cada 160 ms. */
export function dibujar(estado: string, t: number): Pieza[] {
  const trabaja = estado === 'busy', llama = estado === 'waiting', duerme = estado === 'shell', apagado = estado === '';
  const salto = llama ? [0, -1, -2, -1, 0, 0, 0, 0][t % 8] : 0; // da brincos para que lo miren
  const y = 4 + salto;
  // Parpadea cada tanto; trabajando mira al computador; quieto, mira a los lados de vez en cuando.
  const ciclo = t % 40, cierra = duerme || apagado || ciclo === 18 || (!trabaja && ciclo === 21);
  const mira = trabaja ? 1 : !llama && !duerme && ciclo > 28 && ciclo < 34 ? (t % 80 < 40 ? 1 : -1) : 0;
  const ojo = (x: number) => (cierra ? caja(x, y + 3, 1, 1) : caja(x + mira, y + 2, 1, 2));
  const brazo = trabaja ? (t % 2 ? -1 : 1) : 0; // teclea
  const cuerpo = caja(3, y, 12, 8)
    + caja(1, y + 4 + (llama && t % 4 < 2 ? -3 : 0), 2, 2)
    + (trabaja ? caja(15, y + 4 + brazo * 0.5, 3, 1.5) : caja(15, y + 4 + (llama && t % 4 < 2 ? -3 : 0), 2, 2))
    + [4, 6, 11, 13].map((x) => caja(x, y + 8, 1, 2 - (llama ? salto / 2 : 0))).join('');
  const r: Pieza[] = [{ d: cuerpo, c: apagado ? GRIS : PIEL }, { d: ojo(5) + ojo(12), c: '#000000' }];
  if (trabaja) {
    // Computadorcito: la pantalla de lado, con renglones que van saliendo.
    r.push({ d: caja(19, 5, 8, 7) + caja(17, 12, 11, 1.5), c: PC }, { d: caja(20, 6, 6, 5), c: '#000000' });
    const n = Math.floor(t / 2) % 4;
    r.push({ d: [4, 2, 5].slice(0, n).map((w, i) => caja(20.5, 6.6 + i * 1.5, w, 0.8)).join('') + (t % 2 && n < 3 ? caja(20.5, 6.6 + n * 1.5, 1, 0.8) : ''), c: LUZ });
  } else if (llama) r.push({ d: caja(21, 3, 2, 6) + caja(21, 10.5, 2, 2), c: AVISO });
  else if (duerme) {
    const z = (x: number, yy: number, s: number) => `M${x} ${yy}h${3 * s}v${s}l${-2 * s} ${2 * s}h${2 * s}v${s}h${-3 * s}v${-s}l${2 * s} ${-2 * s}h${-2 * s}z`;
    const n = Math.floor(t / 5) % 3;
    r.push({ d: z(18, 7, 0.9) + (n > 0 ? z(21.2, 4, 1) : '') + (n > 1 ? z(24.6, 0.8, 1.1) : ''), c: PC });
  }
  return r.filter((p) => p.d);
}

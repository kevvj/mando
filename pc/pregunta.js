// Reconoce las preguntas de Claude que se pueden contestar desde la notificación: los cuadros de la pantalla y la que deja al terminar.
const crypto = require('crypto');

const SI = /^(yes|sí|si)(?!\p{L})/iu, NO = /^no(?!\p{L})/iu;

/** Renglones de la pantalla -> { id, texto, si, no, otra, opciones }, o null si es algo más complejo.
 *  si/no: tecla de cada una (solo si es de sí o no); opciones: las de una pregunta de Claude; otra: tecla para escribir la respuesta. */
function leer(lineas) {
  const ls = lineas.map((l) => l.trimEnd());
  while (ls.length && !ls.at(-1)) ls.pop();
  // «to switch»: son varias preguntas a la vez.
  if (!/esc to cancel/i.test(ls.at(-1) || '') || /to switch/i.test(ls.at(-1))) return null;
  // El contenido va con sangría: solo el borde del cuadro empieza en la primera columna. Sin borde, no cabe entero en la pantalla.
  const borde = ls.findLastIndex((l) => /^─{20,}$/.test(l));
  const uno = ls.findLastIndex((l) => /^\s*(❯\s*)?1\.\s/.test(l));
  if (borde < 0 || uno < borde) return null;
  const ops = [];
  for (const l of ls.slice(uno, -1)) {
    const m = /^\s*(?:❯\s*)?(\d)\.\s+(.*)$/.exec(l);
    if (m && Number(m[1]) === ops.length + 1) ops.push({ n: m[1], s: m[2].trim(), mas: [] });
    else if (l.trim()) ops.at(-1).mas.push(l.trim());
  }
  const cuerpo = ls.slice(borde + 1, uno).filter((l) => l.trim() && !/^[╌─]+$/.test(l)).map((l) => l.replace(/^ {1,2}/, ''));
  const ask = /^Ask(\s|$)/.test(cuerpo[0] || '');
  const reales = ops.filter((o) => !ask || !/^(type something|chat about)/i.test(o.s));
  const no = reales.filter((o) => NO.test(o.s));
  let si = reales.filter((o) => /^(yes|sí|si)$/i.test(o.s));
  if (ask && !si.length) si = reales.filter((o) => SI.test(o.s));
  const sino = si.length === 1 && no.length === 1 && (!ask || reales.length === 2);
  // En un permiso las demás son «Yes, and…» (no volver a preguntar): eso solo se elige en el chat.
  if (!ask && (!sino || !reales.every((o) => o === no[0] || SI.test(o.s)))) return null;
  // Casillas (varias a la vez) o vistas previas al lado: en el chat.
  if (reales.length < 2 || reales.some((o) => /^\[.?\]|^[☐☑☒✔]|[│┌└]/.test(o.s + o.mas.join('')))) return null;
  let l;
  if (ask) l = [...cuerpo.slice(1), ...reales.filter((o) => !sino || o.mas.length || o.s.length > 3).map((o) => `${sino ? '•' : o.n + '.'} ${o.s}${o.mas.length ? ': ' + o.mas.join(' ') : ''}`)];
  else l = cuerpo.filter((x) => !/^Do you want to proceed\?$/.test(x));
  let texto = l.join('\n');
  if (texto.length > (ask ? 700 : 400) || l.length > 9 || /…\s*\+?\d+ (more )?lines/i.test(texto)) {
    // Nada se aprueba sin verlo completo; de un archivo basta con saber cuál es.
    if (ask || !/^(create|edit|write|overwrite) file/i.test(cuerpo[0])) return null;
    texto = [...l.slice(0, 2), l.at(-1)].join('\n').slice(0, 400) + '\n(tócala para ver el cambio)';
  }
  const id = crypto.createHash('sha256').update([...cuerpo, ...ops.map((o) => o.s)].join('').replace(/\s+/g, '')).digest('hex').slice(0, 16);
  return {
    id, texto, si: sino ? si[0].n : undefined, no: sino ? no[0].n : undefined,
    otra: ask ? ops.find((o) => /^type something/i.test(o.s))?.n : undefined, opciones: ask ? reales.map(({ n, s }) => ({ n, s })) : [],
  };
}

const ABIERTA = /(?<!\p{L})(qué|cuál|cuáles|cómo|cuándo|dónde|quién|quiénes|cuánto|cuánta|cuántos|cuántas|what|which|how|when|where|who|why)(?!\p{L})/iu;
/** La pregunta con la que Claude cierra su respuesta (en el último párrafo): { s, sino }, o null. */
function cierre(texto) {
  const p = texto.trim().split(/\n\s*\n/).at(-1).replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ');
  const q = p.match(/¿[^¿?]*\?|[^.!?¿]+\?(?=\s|$)/g);
  if (!q || /```/.test(p)) return null;
  const s = q.at(-1).trim().slice(0, 300);
  // «¿A o B?» no se contesta con un sí; «¿sí o no?», sí.
  return { s, sino: q.length === 1 && !ABIERTA.test(s) && !/\s(o|u|or)\s(?!no(?!\p{L}))/iu.test(s) };
}

module.exports = { leer, cierre };

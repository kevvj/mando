// La conversación tal como la guarda Claude Code, para que el celular la muestre a su manera.
const fsp = require('fs').promises;
const path = require('path');
const { carpeta } = require('./claude');

const COLA = 6 * 1024 * 1024; // de una conversación larga solo se lee el final
const MAX = 2000;
const VIEJO = 250; // lo que recibe una app que no sabe pedir más

const limpio = (s) => {
  const orden = /<command-name>([^<]+)<\/command-name>/.exec(s);
  if (orden) return `${orden[1]} ${/<command-args>([^<]*)/.exec(s)?.[1] || ''}`.trim();
  return s.replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/g, (t, n) => (/^(system-reminder|local-command|task-notification|bash-|command-)/.test(n) ? '' : t)).trim().slice(0, 30000);
};
const texto = (c) => limpio(typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x.type === 'text' ? x.text : x.type === 'image' ? '[Imagen]' : '')).filter(Boolean).join('\n') : '');
const accion = (x) => {
  const i = x.input || {};
  const d = i.description || (i.file_path && path.basename(String(i.file_path))) || i.pattern || i.query || i.url || i.command || i.skill || '';
  return `${x.name.replace(/^mcp__.*__/, '')}${d ? ': ' + String(d).split('\n')[0].slice(0, 140) : ''}`;
};

/** Un renglón del archivo -> lo que se muestra: u (usuario), a (Claude), h (acción). */
function convertir(d, cola, leidos) {
  if (d.isSidechain || d.isMeta || d.isCompactSummary) return [];
  if (d.type === 'assistant' && Array.isArray(d.message?.content)) {
    return d.message.content.map((x) => (x.type === 'text' && x.text.trim() ? { r: 'a', s: x.text } : x.type === 'tool_use' ? { r: 'h', s: accion(x) } : null)).filter(Boolean);
  }
  // Lo escrito mientras Claude trabaja se guarda al encolarlo y otra vez cuando lo lee.
  const encola = d.type === 'queue-operation' && d.operation === 'enqueue';
  const s = encola ? texto(d.content)
    : d.type === 'attachment' && d.attachment?.type === 'queued_command' ? texto(d.attachment.prompt)
      : d.type === 'user' ? texto(d.message?.content) : '';
  if (!s) return [];
  const i = cola.findIndex((x) => x.s === s);
  if (!encola && i >= 0) { delete cola.splice(i, 1)[0].q; leidos.push(s); return []; }
  const x = { r: 'u', s };
  if (encola) { x.q = 1; cola.push(x); } // q: Claude todavía no lo lee
  return [x];
}

class Historial {
  constructor(cwd) { this.dir = carpeta(cwd); this.empezar(null); }
  empezar(sid) { this.sid = sid; this.pos = -1; this.resto = Buffer.alloc(0); this.items = []; this.cola = []; this.quitados = 0; }

  /** Los n mensajes anteriores al número `hasta` (o los últimos). desde: número del primero; mas: si hay otros antes. */
  trozo(n, hasta = Infinity) {
    const fin = Math.max(0, Math.min(this.items.length, hasta - this.quitados)), ini = Math.max(0, fin - n);
    return { m: this.items.slice(ini, fin), desde: this.quitados + ini, mas: ini > 0 };
  }

  /** Lee lo nuevo. Devuelve null si no hay nada, o { reinicia, m, leidos }. */
  async leer(sid) {
    let reinicia = false;
    if (sid !== this.sid) { this.empezar(sid); reinicia = true; }
    let h;
    try { h = await fsp.open(path.join(this.dir, sid + '.jsonl')); } catch { return reinicia ? { reinicia, m: [] } : null; }
    try {
      const { size } = await h.stat();
      if (size < this.pos) { this.empezar(sid); reinicia = true; }
      if (this.pos < 0) this.pos = Math.max(0, size - COLA);
      if (size === this.pos) return reinicia ? { reinicia, m: [] } : null;
      const b = Buffer.alloc(size - this.pos);
      const { bytesRead } = await h.read(b, 0, b.length, this.pos);
      this.pos += bytesRead;
      const todo = Buffer.concat([this.resto, b.subarray(0, bytesRead)]), fin = todo.lastIndexOf(10) + 1;
      this.resto = todo.subarray(fin);
      const m = [], leidos = [];
      for (const l of todo.toString('utf8', 0, fin).split('\n')) {
        if (!/"type":"(user|assistant|attachment|queue-operation)"/.test(l)) continue;
        try { m.push(...convertir(JSON.parse(l), this.cola, leidos)); } catch {}
      }
      this.items = this.items.concat(m);
      const sobra = Math.max(0, this.items.length - MAX);
      if (sobra) { this.items = this.items.slice(sobra); this.quitados += sobra; }
      return m.length || leidos.length || reinicia ? { reinicia, m: m.slice(-MAX), leidos } : null;
    } finally { await h.close(); }
  }
}
module.exports = { Historial, VIEJO };

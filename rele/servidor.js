// Relé: une al PC con el celular por la misma sala. No guarda nada ni puede leer el contenido.
const http = require('http');
const { WebSocketServer } = require('ws');

const PUERTO = Number(process.env.PORT || 8300);
const SALAS = new Set((process.env.SALAS || '').split(',').map((s) => s.trim()).filter(Boolean));
const INVITACION = process.env.INVITACION || ''; // quien la tenga entra con su PC: /i/INVITACION/pc/SALA
const MAX_CELULARES = 4;
const MAX_PCS = 40;
const pcs = new Map(); // sala -> ws del PC
const cels = new Map(); // sala -> Map(id -> ws)
let sig = 1;

const srv = http.createServer((q, r) => { r.writeHead(q.url === '/salud' ? 200 : 404); r.end(q.url === '/salud' ? 'ok' : ''); });
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

srv.on('upgrade', (req, sock, head) => {
  const m = /^(?:\/i\/([0-9a-f]{32}))?\/(pc|cel)\/([0-9a-f]{40})$/.exec(req.url || '');
  if (!m || !(SALAS.has(m[3]) || (INVITACION && m[1] === INVITACION))) return sock.destroy();
  if (m[2] === 'pc' && pcs.size >= MAX_PCS && !pcs.has(m[3]) && !SALAS.has(m[3])) return sock.destroy();
  wss.handleUpgrade(req, sock, head, (ws) => (m[2] === 'pc' ? conPc(ws, m[3]) : conCel(ws, m[3])));
});

const vivo = (ws) => {
  ws.vivo = true;
  ws.on('pong', () => { ws.vivo = true; });
  ws.on('error', () => {});
};

// Al PC cada mensaje le llega con 4 bytes delante: el número del celular.
// Mensaje vacío = ese celular se conectó (tipo texto "+id") o se fue ("-id").
function conPc(ws, sala) {
  vivo(ws);
  pcs.get(sala)?.close(4000, 'reemplazado');
  pcs.set(sala, ws);
  for (const [id, c] of cels.get(sala) || []) { c.send('pc'); ws.send('+' + id); }
  ws.on('message', (d, bin) => {
    if (!bin) { const c = cels.get(sala)?.get(Number(String(d).slice(1))); if (String(d)[0] === '-') c?.close(4001, 'rechazado'); return; }
    if (d.length < 4) return;
    cels.get(sala)?.get(d.readUInt32BE(0))?.send(d.subarray(4));
  });
  ws.on('close', () => {
    if (pcs.get(sala) !== ws) return;
    pcs.delete(sala);
    for (const c of (cels.get(sala) || new Map()).values()) c.send('sin-pc');
  });
}

function conCel(ws, sala) {
  vivo(ws);
  if (!cels.has(sala)) cels.set(sala, new Map());
  const grupo = cels.get(sala);
  if (grupo.size >= MAX_CELULARES) return ws.close(4002, 'lleno');
  const id = sig++;
  grupo.set(id, ws);
  const pc = pcs.get(sala);
  ws.send(pc ? 'pc' : 'sin-pc');
  pc?.send('+' + id);
  ws.on('message', (d, bin) => {
    const p = pcs.get(sala);
    if (!bin || !p) return;
    const cab = Buffer.alloc(4);
    cab.writeUInt32BE(id);
    p.send(Buffer.concat([cab, d]));
  });
  ws.on('close', () => { grupo.delete(id); pcs.get(sala)?.send('-' + id); });
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.vivo) { ws.terminate(); continue; }
    ws.vivo = false;
    ws.ping();
  }
}, 25000);

srv.listen(PUERTO, process.env.HOST || '0.0.0.0', () => console.log('relé en', PUERTO));

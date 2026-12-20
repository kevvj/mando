// Ayudante de administrador. Corre como SYSTEM desde Archivos de programa, donde un programa sin permisos no puede cambiarlo.
// Solo ejecuta un comando si viene firmado por el celular autorizado: la llave que firma nunca está en este PC.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const VENCE = 60 * 60e3, MAX_SALIDA = 100 * 1024;
const RAROS = /[\0-\x08\x0b-\x1f\x7f-\x9f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/; // no se ven, o cambian el orden de lo que se lee
const ESCONDE = / {40}|\t{10}|(\n[ \t]*){6}/; // huecos para dejar algo fuera de la vista

const firmado = (nonce, cwd, cmd) => Buffer.from('mando-admin\0' + JSON.stringify([nonce, cwd, cmd]));
function firmaBuena(pub, datos, firma) {
  try {
    const k = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(pub, 'hex').toString('base64url') }, format: 'jwk' });
    return crypto.verify(null, datos, k, Buffer.from(firma, 'hex'));
  } catch { return false; }
}

/** Corre la orden como administrador, pero con el usuario de siempre: una tarea de Windows de un solo uso. */
function conTarea(dir, id) {
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const lanza = (...a) => new Promise((ok, mal) => {
    execFile(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'lanza.ps1'), '-Id', id, ...a], { windowsHide: true, timeout: 60e3 },
      (e, o, er) => (e ? mal(new Error((er || e.message).trim().slice(0, 600))) : ok()));
  });
  return { empieza: () => lanza(), quita: () => lanza('-Quitar').catch(() => {}) };
}

function abrir({ dir, puerto, tarea = conTarea, limite = 30 * 60e3 }) {
  const { celular } = JSON.parse(fs.readFileSync(path.join(dir, 'ajustes.json'), 'utf8'));
  const trabajos = path.join(dir, 'trabajos');
  fs.rmSync(trabajos, { recursive: true, force: true });
  fs.mkdirSync(trabajos);

  async function ejecutar({ cmd, cwd }) {
    const id = crypto.randomBytes(12).toString('hex'), d = path.join(trabajos, id), fin = path.join(d, 'fin.txt'), t = tarea(dir, id);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'cwd.txt'), cwd);
    fs.writeFileSync(path.join(d, 'orden.ps1'), `\ufeff[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ProgressPreference = 'SilentlyContinue'\n$global:LASTEXITCODE = 0\n${cmd}\n$bien = $?; if ($LASTEXITCODE) { exit $LASTEXITCODE }; if (-not $bien) { exit 1 }\n`);
    try {
      await t.empieza();
      const hasta = Date.now() + limite;
      while (!fs.existsSync(fin)) {
        if (Date.now() > hasta) return { codigo: 124, salida: 'Se detuvo: pasó demasiado tiempo.' };
        await new Promise((r) => setTimeout(r, 200));
      }
      let salida = '';
      try { salida = fs.readFileSync(path.join(d, 'salida.txt'), 'utf8').slice(-MAX_SALIDA); } catch {}
      const codigo = parseInt(fs.readFileSync(fin, 'utf8'), 10);
      return { codigo: Number.isInteger(codigo) ? codigo : 1, salida };
    } finally {
      await t.quita();
      fs.rm(d, { recursive: true, force: true, maxRetries: 5 }, () => {});
    }
  }

  let abiertos = 0;
  return net.createServer((s) => {
    if (abiertos >= 20) return s.destroy();
    abiertos++;
    let resto = '', pedido = null;
    const di = (o) => s.writable && s.write(JSON.stringify(o) + '\n');
    const atender = async (m) => {
      if (m.t === 'saluda') return di({ t: 'listo', celular });
      if (m.t === 'pedir') {
        const { cmd, cwd } = m;
        if (typeof cmd !== 'string' || typeof cwd !== 'string' || !cmd.trim() || cmd.length > 4000 || cwd.length > 400) return di({ t: 'no', msg: 'El comando está vacío o es demasiado largo (máximo 4000 letras).' });
        if (RAROS.test(cmd) || RAROS.test(cwd) || /[\n\t]/.test(cwd) || ESCONDE.test(cmd) || !cmd.isWellFormed() || !cwd.isWellFormed()) return di({ t: 'no', msg: 'El comando tiene caracteres invisibles o huecos que podrían esconder algo.' });
        pedido = { cmd, cwd, nonce: crypto.randomBytes(32).toString('hex'), vence: Date.now() + VENCE };
        return di({ t: 'espera', nonce: pedido.nonce, vence: pedido.vence });
      }
      if (m.t === 'aprobar') {
        const p = pedido;
        if (!p || Date.now() > p.vence) return di({ t: 'vencio' });
        if (!firmaBuena(celular, firmado(p.nonce, p.cwd, p.cmd), String(m.firma))) return di({ t: 'firma-mala' });
        pedido = null; // cada aprobación sirve una sola vez
        di({ t: 'corre' });
        di({ t: 'fin', ...(await ejecutar(p)) });
      }
    };
    s.setEncoding('utf8');
    s.on('data', (d) => {
      resto += d;
      if (resto.length > 64 * 1024) return s.destroy();
      const l = resto.split('\n');
      resto = l.pop();
      for (const x of l) {
        let m;
        try { m = JSON.parse(x); } catch { return s.destroy(); }
        atender(m || {}).catch((e) => di({ t: 'no', msg: e.message }));
      }
    });
    s.on('error', () => {});
    s.on('close', () => { abiertos--; pedido = null; });
  }).listen(puerto, '127.0.0.1');
}
if (require.main === module) abrir({ dir: __dirname, puerto: 47616 }).on('error', () => process.exit(1));
module.exports = { abrir };

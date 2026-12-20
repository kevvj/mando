// Cifrado de extremo a extremo entre el PC y el celular. El relé solo ve bytes cifrados.
// Lo usan el PC (Node) y la app (Metro): solo depende de tweetnacl.
const nacl = require('tweetnacl');

const bytes = (s) => {
  const b = unescape(encodeURIComponent(s));
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
};
const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
const deHex = (s) => {
  if (typeof s !== 'string' || !/^([0-9a-f]{2})+$/.test(s)) throw new Error('hex inválido');
  return new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));
};
const unir = (...p) => {
  const r = new Uint8Array(p.reduce((a, x) => a + x.length, 0));
  let i = 0;
  for (const x of p) { r.set(x, i); i += x.length; }
  return r;
};
const derivar = (etiqueta, ...p) => nacl.hash(unir(bytes(etiqueta + '\0'), ...p)).slice(0, 32);

const nonce = (n) => {
  const u = new Uint8Array(24);
  for (let i = 0; i < 6; i++) { u[i] = n % 256; n = Math.floor(n / 256); }
  return u;
};

/**
 * Canal de una conexión. Cada lado aporta una sal nueva, así que nada de una conexión
 * anterior sirve en otra, y el contador impide repetir o reordenar mensajes.
 */
function canal(clave, salCel, salPc, soyPc) {
  const kCel = derivar('mando-cel', clave, salCel, salPc);
  const kPc = derivar('mando-pc', clave, salCel, salPc);
  const [kSale, kEntra] = soyPc ? [kPc, kCel] : [kCel, kPc];
  let sale = 0, entra = 0;
  return {
    cifrar: (u8) => nacl.secretbox(u8, nonce(sale++), kSale),
    descifrar(u8) {
      const r = nacl.secretbox.open(u8, nonce(entra), kEntra);
      if (!r) throw new Error('mensaje inválido');
      entra++;
      return r;
    },
  };
}

module.exports = { hex, deHex, canal };

import { getRandomBytes } from 'expo-crypto';
import { AppState } from 'react-native';
import { avisarAlTerminar } from './avisos';
import type { Vinculo } from './pcs';

type Canal = { cifrar(u: Uint8Array): Uint8Array; descifrar(u: Uint8Array): Uint8Array };
const { canal, deHex } = require('../comun/cifrado') as {
  deHex(s: string): Uint8Array;
  canal(clave: Uint8Array, salCel: Uint8Array, salPc: Uint8Array, soyPc: boolean): Canal;
};

export type Sesion = { id: string; sid: string; ruta: string; estado: string; titulo: string; enPc: boolean; creada: number };
export type Carpeta = { ruta: string; carpetas: string[]; archivos: string[]; /** La última conversación que no está abierta, para continuarla. */ ultima?: { sid: string; titulo: string; fecha: number } };
/** Límites del plan de Claude: porcentaje usado y cuándo se reinicia (segundos). */
export type Limite = { used_percentage: number; resets_at?: number };
export type Uso = { cinco?: Limite; semana?: Limite };
/** Un comando de administrador que espera aprobación. */
export type PedidoAdmin = { n: number; cmd: string; cwd: string; titulo: string; nonce: string; vence: number };
/** Claude necesita entrar a una cuenta. programa y destino (dirección) los lee el PC de la ventana, no los dice Claude. */
export type PedidoCred = { n: number; sitio: string; programa: string; destino: string; titulo: string; campos: ('correo' | 'clave' | 'codigo')[] };
/** sinPermisos: 0 apagado, -1 sin límite, o hasta qué hora (ms). apaga: hora en que se apaga el PC, o 0. */
export type Ajustes = { sinPermisos: number; apaga: number };
/** Algo que se aprobó solo: cuándo, carpeta, herramienta y qué. */
export type Aprobado = { c: number; d: string; h: string; q: string };
/** Algo que mandó Claude: número, nombre, tamaño, tipo y, si es video, su vista previa. */
export type Archivo = { f: string; n: string; z: number; m: string; v?: Archivo };
export type Mensaje =
  | ({ t: 'uso' } & Uso)
  | ({ t: 'dir' } & Carpeta)
  | { t: 'hola'; pc: string; raiz: string; version?: number }
  | { t: 'hist'; id: string; reinicia: boolean; m: { r: 'u' | 'a' | 'h' | 'f'; s: string; q?: 1; a?: Archivo; c?: number }[]; leidos?: string[]; desde?: number; mas?: boolean; antes?: boolean; hasta?: number }
  | { t: 'recibido'; n: number; van: number; ruta?: string }
  | { t: 'trozo'; f: string; desde?: number; total?: number; b64?: string; error?: string; aes?: string; cuerpo?: Uint8Array }
  | { t: 'sesiones'; lista: Sesion[] }
  | { t: 'abierta'; n: number; id: string }
  | { t: 'pantalla'; id: string; cols: number; rows: number; data: string }
  | { t: 'tam'; id: string; cols: number; rows: number }
  | { t: 'd'; id: string; d: string }
  | { t: 'fin'; id: string }
  | ({ t: 'admin' } & PedidoAdmin)
  | { t: 'admin-fin'; n: number }
  | ({ t: 'cred' } & PedidoCred) | { t: 'cred-fin'; n: number }
  | { t: 'admin-alta' } | { t: 'admin-alta-fin' }
  | ({ t: 'ajustes' } & Ajustes)
  | { t: 'aprobado'; lista: Aprobado[] }
  | { t: 'error'; n?: number; msg: string };
/** sin-pc: el PC está apagado o sin internet · rechazado: hay que volver a vincular */
export type Estado = 'conectando' | 'sin-pc' | 'listo' | 'rechazado';

export function leerQR(txt: string): Vinculo | null {
  const m = /^mando:\/\/v\?r=([^&]+)&s=([0-9a-f]{40})&k=([0-9a-f]{64})$/.exec(txt.trim());
  if (!m) return null;
  const r = decodeURIComponent(m[1]);
  return /^wss:\/\/[\w.-]+(:\d+)?(\/i\/[0-9a-f]{32})?$/.test(r) ? { r, s: m[2], k: m[3] } : null;
}

class Conexion {
  estado: Estado = 'conectando';
  pc = '';
  /** Del programa del PC. Desde la 2: conversación, archivos, nombres y avisos; desde la 3: leer enseguida lo enviado y uso; desde la 4: permisos de administrador; desde la 5: activarlos desde la app; desde la 6: no pedir permisos y órdenes para el PC; desde la 7: archivos que manda Claude. */
  version = 1;
  uso: Uso = {};
  ajustes: Ajustes = { sinPermisos: 0, apaga: 0 };
  sesiones: Sesion[] = [];
  private v: Vinculo | null = null;
  private ws: WebSocket | null = null;
  private k: Canal | null = null;
  private espera = 800;
  private reloj?: ReturnType<typeof setTimeout>;
  private vigia?: ReturnType<typeof setTimeout>;
  private oyentes = new Set<(m: Mensaje) => void>();
  private cambios = new Set<() => void>();

  constructor() {
    AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !this.v) return;
      // Al volver a la app la conexión pudo morir sin avisar.
      if (this.estado === 'listo') this.comprobar();
      else if (this.estado !== 'rechazado') { this.espera = 800; this.abrir(); }
    });
  }
  /** Pasa a ese PC. No queda nada del anterior: ni sus chats, ni su uso, ni lo que su programa sabía hacer. */
  iniciar(v: Vinculo | null) {
    this.soltar();
    this.v = v; this.pc = ''; this.version = 1; this.uso = {}; this.ajustes = { sinPermisos: 0, apaga: 0 }; this.sesiones = []; this.espera = 800;
    if (v) this.abrir(); else this.poner('conectando');
  }
  /** La sala del PC al que está conectada. */
  get sala() { return this.v?.s ?? ''; }
  oir(f: (m: Mensaje) => void) { this.oyentes.add(f); return () => { this.oyentes.delete(f); }; }
  alCambiar = (f: () => void) => { this.cambios.add(f); return () => { this.cambios.delete(f); }; };
  enviar(o: object) {
    if (!this.k || this.ws?.readyState !== 1) return false;
    this.ws.send(this.k.cifrar(new TextEncoder().encode(JSON.stringify(o))) as any);
    return true;
  }

  private poner(e: Estado) { this.estado = e; this.avisar(); }
  private avisar() { for (const f of [...this.cambios]) f(); }
  private vigilar(ms: number) { clearTimeout(this.vigia); this.vigia = setTimeout(() => this.abrir(), ms); }
  private comprobar() { this.enviar({ t: 'sesiones' }); this.vigilar(4000); }
  private soltar() {
    clearTimeout(this.reloj); clearTimeout(this.vigia);
    const w = this.ws;
    this.ws = null; this.k = null;
    if (w) { w.onclose = w.onmessage = w.onerror = w.onopen = null; try { w.close(); } catch {} }
  }
  private abrir() {
    this.soltar();
    const v = this.v;
    if (!v) return;
    this.poner('conectando');
    const ws = new WebSocket(`${v.r}/cel/${v.s}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    let sal: Uint8Array | null = null, falta: Mensaje | null = null;
    this.vigilar(12000);
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        clearTimeout(this.vigia);
        this.k = null; falta = null;
        if (e.data !== 'pc') return this.poner('sin-pc');
        sal = getRandomBytes(16);
        ws.send(sal as any);
        this.poner('conectando');
        this.vigilar(12000);
        return;
      }
      const u = new Uint8Array(e.data as ArrayBuffer);
      if (!this.k) {
        if (!sal || u.length !== 16) return;
        this.k = canal(deHex(v.k), sal, u, false);
        this.enviar({ t: 'sesiones' });
        return;
      }
      let m: Mensaje;
      // Lo pesado llega solo, detrás del mensaje que trae su clave.
      if (falta?.t === 'trozo') { m = { ...falta, cuerpo: u }; falta = null; for (const f of [...this.oyentes]) f(m); return; }
      try { m = JSON.parse(new TextDecoder().decode(this.k.descifrar(u))); } catch { this.abrir(); return; }
      clearTimeout(this.vigia);
      if (m.t === 'trozo' && m.aes) { falta = m; return; }
      if (m.t === 'hola') { this.pc = m.pc; this.version = m.version ?? 1; this.espera = 800; this.poner('listo'); }
      else if (m.t === 'uso') { this.uso = m; this.avisar(); }
      else if (m.t === 'ajustes') { this.ajustes = m; this.avisar(); }
      else if (m.t === 'sesiones') { const antes = this.sesiones; this.sesiones = m.lista; this.avisar(); if (this.v && this.version >= 2) avisarAlTerminar(this.v, antes, m.lista); }
      for (const f of [...this.oyentes]) f(m);
    };
    ws.onclose = (e) => {
      clearTimeout(this.vigia);
      this.ws = null; this.k = null;
      if (e.code === 4001) return this.poner('rechazado');
      this.poner('conectando');
      this.reloj = setTimeout(() => this.abrir(), this.espera);
      this.espera = Math.min(this.espera * 2, 15000);
    };
  }
}
export const con = new Conexion();

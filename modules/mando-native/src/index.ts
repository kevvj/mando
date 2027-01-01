import { requireOptionalNativeModule } from 'expo';

type Native = {
  apkVersion(): number;
  installBundle(path: string, bundleVersion: number, forApk?: number | null): Promise<void>;
  canInstall(): boolean;
  needsReopen?(): boolean;
  skipReopen?(): void;
  openReopenPermission?(): void;
  clearUpdateNotice(): void;
  openInstallPermission(): void;
  installApk(path: string): Promise<void>;
  nombreArchivo?(uri: string): string | null;
  verArchivo?(uri: string, tipo: string): boolean;
  guardarArchivo?(uri: string, nombre: string, tipo: string): Promise<void>;
  copiarArchivo?(origen: string, destino: string): Promise<void>;
  galeria?(cuantos: number): Promise<{ uri: string; clave: string; video: boolean; ms: number; tam: number }[]>;
  miniatura?(uri: string, clave: string): Promise<string>;
  sinApagar?(si: boolean): void;
  recortarVideo?(origen: string, destino: string, deMs: number, aMs: number, callado: boolean): Promise<void>;
  vigilar?(url: string, clave: string, lista: string): void;
  viendo?(id: string): void;
  dejar?(): void;
  callados?(): boolean;
  callar?(si: boolean): void;
  destino?(): { id: string; titulo: string; ruta: string; pc?: string } | null;
  addListener(evento: 'tocada', f: () => void): { remove(): void };
  installError(): string | null;
};

export const Mando = requireOptionalNativeModule<Native>('MandoNative');

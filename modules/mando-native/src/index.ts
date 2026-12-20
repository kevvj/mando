import { requireOptionalNativeModule } from 'expo';

type Native = {
  apkVersion(): number;
  installBundle(path: string, bundleVersion: number, forApk?: number | null): Promise<void>;
  canInstall(): boolean;
  clearUpdateNotice(): void;
  openInstallPermission(): void;
  installApk(path: string): Promise<void>;
  installError(): string | null;
};

export const Mando = requireOptionalNativeModule<Native>('MandoNative');

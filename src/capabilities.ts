// What this carrier can do. The code asks a capability, never the carrier.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import type { InjectionKey } from 'vue';

export type Capability = 'telegramInitData' | 'telegramOidc' | 'install' | 'systemNotifications' | 'tray' | 'autostart'
  | 'globalShortcut' | 'saveDialog' | 'encryptedStore' | 'multiAgent' | 'machineAccess';

export type Capabilities = Readonly<Record<Capability, boolean>>;

export const NO_CAPABILITIES: Capabilities = {
  telegramInitData: false, telegramOidc: false, install: false, systemNotifications: false, tray: false, autostart: false,
  globalShortcut: false, saveDialog: false, encryptedStore: false, multiAgent: false, machineAccess: false,
};

export const CAPABILITIES: InjectionKey<Capabilities> = Symbol('capabilities');

/**
 * The web app: installable as a PWA in a browser; in the Mini App the signed initData of Telegram signs in;
 * Telegram OpenID Connect only when the server says it is on — nothing tells the page that yet (spec:
 * brief/client-app.md#вход-в-клиентское-приложение), so the app passes false until the server does.
 */
export function webCapabilities(o: { miniApp: boolean; oidc: boolean }): Capabilities {
  return { ...NO_CAPABILITIES, install: !o.miniApp, telegramInitData: o.miniApp, telegramOidc: o.oidc };
}

// What this carrier can do. The code asks a capability, never the carrier.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import type { InjectionKey, Ref } from 'vue';

export type Capability = 'telegramInitData' | 'telegramOidc' | 'install' | 'systemNotifications' | 'tray' | 'autostart'
  | 'globalShortcut' | 'saveDialog' | 'encryptedStore' | 'multiAgent' | 'machineAccess';

export type Capabilities = Readonly<Record<Capability, boolean>>;

export const NO_CAPABILITIES: Capabilities = {
  telegramInitData: false, telegramOidc: false, install: false, systemNotifications: false, tray: false, autostart: false,
  globalShortcut: false, saveDialog: false, encryptedStore: false, multiAgent: false, machineAccess: false,
};

/** what the carrier can do now; the web learns part of it from the agent after start */
export const CAPABILITIES: InjectionKey<Readonly<Ref<Capabilities>>> = Symbol('capabilities');

/**
 * The web app: installable as a PWA in a browser; in the Mini App the signed initData of Telegram signs in;
 * Telegram OpenID Connect only when the agent says it is on (`loginWays`).
 */
export function webCapabilities(o: { miniApp: boolean; oidc: boolean }): Capabilities {
  return { ...NO_CAPABILITIES, install: !o.miniApp, telegramInitData: o.miniApp, telegramOidc: o.oidc };
}

/** The ways to sign in this agent offers (`GET /web/login/ways`); all false when it does not say. */
export type LoginWays = { bot: boolean; oidc: boolean; miniApp: boolean };
export const NO_WAYS: LoginWays = { bot: false, oidc: false, miniApp: false };
const MAX_WAYS = 4096;

/**
 * Asks the agent of this page which ways to sign in are on: same origin, no credentials, a small JSON answer; any
 * error, a big or a malformed answer — none of them.
 * spec: brief/client-app.md#вход-в-клиентское-приложение (main repository)
 */
export async function loginWays(origin: string, fetchFn: typeof fetch = fetch): Promise<LoginWays> {
  try {
    const res = await fetchFn(origin + '/web/login/ways', { credentials: 'omit', cache: 'no-store', redirect: 'error' });
    if (!res.ok || Number(res.headers.get('content-length') ?? '0') > MAX_WAYS) {
      return NO_WAYS;
    }
    const text = await res.text();
    const v: unknown = text.length <= MAX_WAYS ? JSON.parse(text) : null;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      return NO_WAYS;
    }
    const o = v as Record<string, unknown>;
    return { bot: o.bot === true, oidc: o.oidc === true, miniApp: o.miniApp === true };
  } catch {
    return NO_WAYS;
  }
}

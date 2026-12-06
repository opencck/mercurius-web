// The page opened as a Telegram Mini App: Telegram puts the signed initData into the fragment of the address
// (#tgWebAppData=…). The page takes it from there — no script from telegram.org — and wipes the fragment at once, so
// the signed string does not stay in the history (plan Б54, Б55).
// ref: docs/notes/telegram-mini-apps.md (main repository, fetched 2026-12-06)

/** The initData of the launch, or null when the page was not opened by Telegram. */
export function takeInitData(location: { hash: string }, history?: { replaceState(data: unknown, unused: string, url?: string): void }, path = '/'): string | null {
  if (!location.hash.startsWith('#')) {
    return null;
  }
  const params = new URLSearchParams(location.hash.slice(1));
  const data = params.get('tgWebAppData');
  if (data === null || data === '' || data.length > 4096) {
    return null;
  }
  history?.replaceState(null, '', path);
  return data;
}

/**
 * The initData of this launch, kept for one sign-in: a saved key the agent refuses (the owner revoked the device)
 * signs in anew through Telegram once, not in a loop, and not after the five minutes the agent accepts it for.
 */
export function initDataSlot(initData: string | null): { take(): string | null } {
  let left = initData;
  return {
    take(): string | null {
      const got = left;
      left = null;
      return got;
    },
  };
}

export type MiniAppCode ={ code: string; serverKey: string; owner: boolean };

/** Asks the agent for a code with the initData and the public key of this browser. */
export async function askCode(initData: string, publicPem: string, fetchFn: typeof fetch = fetch): Promise<MiniAppCode | string> {
  let res: Response;
  try {
    res = await fetchFn('/web/telegram', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ init_data: initData, key: publicPem }),
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch {
    return 'network';
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok || typeof body !== 'object' || body === null) {
    const error = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).error : null;
    return typeof error === 'string' ? error : 'unknown';
  }
  const { code, server_key: serverKey, owner } = body as Record<string, unknown>;
  return typeof code === 'string' && typeof serverKey === 'string' ? { code, serverKey, owner: owner === true } : 'unknown';
}

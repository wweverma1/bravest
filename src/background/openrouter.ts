import type { Settings } from '../shared/types';

export const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys';
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const OPENROUTER_ORIGIN = 'https://openrouter.ai/*';
export const OPENROUTER_DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';
export const OPENROUTER_DEFAULT_PRICES = { inputPricePerMTok: 0.1, outputPricePerMTok: 0.4 } as const;
export const OPENROUTER_DEFAULT_DAILY_BUDGET_USD = 0.5;
export const OPENROUTER_KEY_LABEL = 'Bravest';

export interface ConnectResult {
  ok: boolean;
  model?: string;
  error?: string;
}

export interface IdentityApi {
  getRedirectURL(path?: string): string;
  launchWebAuthFlow(details: { url: string; interactive: boolean }): Promise<string | undefined>;
}

export interface OpenRouterDeps {
  identity?: IdentityApi | null;
  fetchImpl?: typeof fetch;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  randomBytes?(n: number): Uint8Array;
  sha256?(data: Uint8Array): Promise<ArrayBuffer>;
}

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function identityApi(scope: object = globalThis): IdentityApi | null {
  const g = scope as { browser?: { identity?: Partial<IdentityApi> }; chrome?: { identity?: Partial<IdentityApi> } };
  for (const api of [g.browser?.identity, g.chrome?.identity]) {
    if (api && typeof api.launchWebAuthFlow === 'function' && typeof api.getRedirectURL === 'function') return api as IdentityApi;
  }
  return null;
}

export async function pkcePair(
  randomBytes: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)),
  sha256: (d: Uint8Array) => Promise<ArrayBuffer> = (d) => globalThis.crypto.subtle.digest('SHA-256', d as Uint8Array<ArrayBuffer>),
): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(new Uint8Array(await sha256(new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

export function authUrl(callbackUrl: string, challenge: string, state: string): string {
  const u = new URL(OPENROUTER_AUTH_URL);
  u.searchParams.set('callback_url', callbackUrl);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('state', state);
  u.searchParams.set('key_label', OPENROUTER_KEY_LABEL);
  return u.toString();
}

function friendly(e: unknown): string {
  const msg = String((e as Error)?.message ?? e);
  if (/cancel|closed|did not approve|user/i.test(msg)) return 'Sign-in was cancelled';
  return msg.slice(0, 200) || 'Sign-in failed';
}

export async function connectOpenRouter(deps: OpenRouterDeps): Promise<ConnectResult> {
  const identity = deps.identity === undefined ? identityApi() : deps.identity;
  if (!identity) return { ok: false, error: 'One-click sign-in is not supported in this browser. Paste an OpenRouter key instead.' };
  const fetchImpl = deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const rand = deps.randomBytes ?? ((n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
  const { verifier, challenge } = await pkcePair(rand, deps.sha256);
  const state = base64url(rand(16));

  let redirect: string | undefined;
  try {
    redirect = await identity.launchWebAuthFlow({ url: authUrl(identity.getRedirectURL('openrouter'), challenge, state), interactive: true });
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  if (!redirect) return { ok: false, error: 'Sign-in was cancelled' };
  let code: string | null;
  try {
    const params = new URL(redirect).searchParams;
    if (params.get('state') !== null && params.get('state') !== state) return { ok: false, error: 'Sign-in response did not match; please try again' };
    code = params.get('code');
  } catch {
    code = null;
  }
  if (!code) return { ok: false, error: 'OpenRouter did not return an authorization code' };

  let key: unknown;
  try {
    const res = await fetchImpl(OPENROUTER_KEYS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    if (!res.ok) {
      if (res.status === 403) return { ok: false, error: 'The sign-in code expired or was rejected; please try again' };
      return { ok: false, error: `OpenRouter key exchange failed (HTTP ${res.status})` };
    }
    key = ((await res.json()) as { key?: unknown })?.key;
  } catch {
    return { ok: false, error: 'Could not reach OpenRouter' };
  }
  if (typeof key !== 'string' || key.length < 8 || key.length > 512) return { ok: false, error: 'OpenRouter returned no key' };

  const current = await deps.getSettings();
  await deps.setSettings({
    engine: 'byok',
    byok: {
      baseUrl: OPENROUTER_BASE_URL,
      apiKey: key,
      model: OPENROUTER_DEFAULT_MODEL,
      ...OPENROUTER_DEFAULT_PRICES,
      dailyBudgetUsd: current.byok.dailyBudgetUsd > 0 ? current.byok.dailyBudgetUsd : OPENROUTER_DEFAULT_DAILY_BUDGET_USD,
    },
  });
  return { ok: true, model: OPENROUTER_DEFAULT_MODEL };
}

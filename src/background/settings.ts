import type { Settings } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/settings';
import { readKey, updateKey } from './storage';

export const SETTINGS_KEY = 'settings';

type Plain = Record<string, unknown>;

const isPlain = (v: unknown): v is Plain => !!v && typeof v === 'object' && !Array.isArray(v);

function mergeInto(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (isPlain(base)) {
    if (!isPlain(patch)) return base;
    const out: Plain = { ...base };
    for (const k of Object.keys(base)) if (k in patch) out[k] = mergeInto(base[k], patch[k]);
    return out;
  }
  if (Array.isArray(base)) {
    return Array.isArray(patch) ? patch.filter((x) => typeof x === 'string').map((x: string) => x.trim()).filter(Boolean) : base;
  }
  if (base === null || base === undefined) return patch;
  return typeof patch === typeof base ? patch : base;
}

export function mergeSettings(stored: unknown, patch?: unknown): Settings {
  const withStored = mergeInto(structuredClone(DEFAULT_SETTINGS), stored) as Settings;
  return patch === undefined ? withStored : (mergeInto(withStored, patch) as Settings);
}

export async function getSettings(): Promise<Settings> {
  return mergeSettings(await readKey<unknown>('local', SETTINGS_KEY, {}));
}

export function setSettings(patch: Partial<Settings>): Promise<Settings> {
  return updateKey<unknown>('local', SETTINGS_KEY, {}, (current) => mergeSettings(current, patch)) as Promise<Settings>;
}

export function initSettings(): Promise<Settings> {
  return updateKey<unknown>('local', SETTINGS_KEY, {}, (current) => mergeSettings(current)) as Promise<Settings>;
}

export function redactForContentScript(s: Settings): Settings {
  return { ...s, byok: { ...s.byok, apiKey: s.byok.apiKey ? '********' : '' } };
}

export function sanitizePatchFromContentScript(patch: Partial<Settings>): Partial<Settings> {
  const { byok: _byok, ollama: _ollama, llamacpp: _llamacpp, engine: _engine, sensitiveDomains: _sensitive, ...rest } = patch;
  return rest;
}

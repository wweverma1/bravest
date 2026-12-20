import type { ContentItem, EngineId, EngineStatus, JudgeUsage, Settings, SlopJudge } from '../shared/types';
import { domainMatches } from '../shared/settings';
import type { FetchLike } from './http';
import type { OffscreenTransport } from './offscreen-protocol';
import { createNanoJudge } from './chrome-nano';
import { createLlamaCppJudge } from './llama-cpp';
import { createOllamaJudge, type OllamaJudge } from './ollama';
import { createOpenAiCompatJudge } from './openai-compat';
import { createTransformersJudge } from './transformers';
import { createLmStudioJudge, LMSTUDIO_ENGINE } from './lmstudio';

export const AUTO_ORDER: EngineId[] = ['nano', 'llamacpp', 'ollama', LMSTUDIO_ENGINE, 'transformers'];
export const ALL_ENGINES: EngineId[] = ['nano', 'llamacpp', 'ollama', LMSTUDIO_ENGINE, 'transformers', 'byok'];
export const STATUS_TTL_MS = 30_000;

export interface RegistryDeps {
  getSettings(): Promise<Settings>;
  offscreen: OffscreenTransport | null;
  fetchImpl?: FetchLike;
  hasOrigin?(pattern: string): Promise<boolean>;
  onUsage?(usage: JudgeUsage, settings: Settings): void;
  now?(): number;
  ttlMs?: number;
}

export interface EngineOverview {
  active: EngineId;
  statuses: Partial<Record<EngineId, EngineStatus>>;
}

export interface Registry {
  judgeFor(id: EngineId, settings: Settings): SlopJudge | null;
  status(id: EngineId, settings: Settings, force?: boolean): Promise<EngineStatus>;
  resolve(settings?: Settings): Promise<SlopJudge | null>;
  overview(): Promise<EngineOverview>;
  test(id: EngineId): Promise<EngineStatus>;
  ollamaModels(): Promise<string[]>;
  invalidate(): void;
}

function configKey(id: EngineId, s: Settings): string {
  switch (id) {
    case 'ollama':
      return JSON.stringify(s.ollama);
    case 'llamacpp':
      return JSON.stringify(s.llamacpp);
    case 'byok':
      return JSON.stringify(s.byok);
    case 'transformers':
      return String(s.engine === 'transformers');
    default:
      return '';
  }
}

export function canSendToJudge(judge: SlopJudge, item: Pick<ContentItem, 'domain' | 'linkDomain'>, settings: Settings): boolean {
  if (!judge.remote) return true;
  if (domainMatches(item.domain, settings.sensitiveDomains)) return false;
  if (item.linkDomain && domainMatches(item.linkDomain, settings.sensitiveDomains)) return false;
  return true;
}

export function createRegistry(deps: RegistryDeps): Registry {
  const now = deps.now ?? (() => Date.now());
  const ttl = deps.ttlMs ?? STATUS_TTL_MS;
  const fetchImpl: FetchLike = deps.fetchImpl ?? ((input, init) => fetch(input, init));
  const instances = new Map<string, SlopJudge>();
  const statusCache = new Map<string, { at: number; value: Promise<EngineStatus> }>();

  function build(id: EngineId, s: Settings): SlopJudge | null {
    switch (id) {
      case 'nano':
        return createNanoJudge(deps.offscreen);
      case 'ollama':
        return createOllamaJudge(s.ollama, fetchImpl);
      case 'llamacpp':
        return createLlamaCppJudge(s.llamacpp, fetchImpl);
      case 'transformers':
        return createTransformersJudge(deps.offscreen, { allowDownload: s.engine === 'transformers' });
      case LMSTUDIO_ENGINE:
        return createLmStudioJudge({}, fetchImpl);
      case 'byok':
        return createOpenAiCompatJudge(s.byok, { fetchImpl, hasOrigin: deps.hasOrigin, onUsage: deps.onUsage ? (u) => deps.onUsage?.(u, s) : undefined });
      default:
        return null;
    }
  }

  function judgeFor(id: EngineId, s: Settings): SlopJudge | null {
    if (id === 'layer1') return null;
    const key = `${id}|${configKey(id, s)}`;
    let j = instances.get(key);
    if (!j) {
      for (const k of instances.keys()) if (k.startsWith(id + '|')) instances.delete(k);
      const built = build(id, s);
      if (!built) return null;
      j = built;
      instances.set(key, j);
    }
    return j;
  }

  function status(id: EngineId, s: Settings, force = false): Promise<EngineStatus> {
    if (id === 'layer1') return Promise.resolve({ state: 'ready', detail: 'Built-in heuristics' });
    const key = `${id}|${configKey(id, s)}`;
    const hit = statusCache.get(key);
    if (!force && hit && now() - hit.at < ttl) return hit.value;
    const judge = judgeFor(id, s);
    const value = judge
      ? judge.status().catch((e: unknown): EngineStatus => ({ state: 'error', detail: String((e as Error)?.message ?? e) }))
      : Promise.resolve<EngineStatus>({ state: 'unavailable', detail: 'Unknown engine' });
    statusCache.set(key, { at: now(), value });
    return value;
  }

  async function activeId(s: Settings): Promise<EngineId> {
    if (s.engine !== 'auto') {
      if (s.engine === 'layer1') return 'layer1';
      return (await status(s.engine, s)).state === 'ready' ? s.engine : 'layer1';
    }
    const results = await Promise.all(AUTO_ORDER.map((id) => status(id, s)));
    const idx = results.findIndex((r) => r.state === 'ready');
    return idx === -1 ? 'layer1' : AUTO_ORDER[idx];
  }

  return {
    judgeFor,
    status,

    async resolve(settings) {
      const s = settings ?? (await deps.getSettings());
      const id = await activeId(s);
      return judgeFor(id, s);
    },

    async overview() {
      const s = await deps.getSettings();
      const ids = s.engine === 'byok' || (s.byok.baseUrl && s.byok.apiKey) ? ALL_ENGINES : AUTO_ORDER;
      const list = await Promise.all(ids.map(async (id) => [id, await status(id, s)] as const));
      const statuses: Partial<Record<EngineId, EngineStatus>> = { layer1: { state: 'ready', detail: 'Built-in heuristics' } };
      for (const [id, st] of list) statuses[id] = st;
      return { active: await activeId(s), statuses };
    },

    async test(id) {
      const s = await deps.getSettings();
      if (id === 'ollama') {
        const j = judgeFor('ollama', s) as OllamaJudge;
        const value = j.deepTest();
        statusCache.set(`ollama|${configKey('ollama', s)}`, { at: now(), value });
        return value;
      }
      return status(id, s, true);
    },

    async ollamaModels() {
      const s = await deps.getSettings();
      return (judgeFor('ollama', s) as OllamaJudge).models();
    },

    invalidate() {
      statusCache.clear();
    },
  };
}

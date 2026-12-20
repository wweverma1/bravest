import type { EngineId, Settings, Verdict } from '../shared/types';
import { PROMPT_TEMPLATE_VERSION, sanitizeCustomPrompt } from '../judges/prompt';
import { TF_MODEL_ID } from '../judges/transformers';
import type { VerdictStore } from './queue';
import { fnv1a } from './platform';

export interface FingerprintContext {
  settings: Settings;
  rulesVersion: string;
}

function engineModel(engine: EngineId, s: Settings): string {
  switch (engine) {
    case 'ollama':
      return `${s.ollama.baseUrl}|${s.ollama.model}`;
    case 'llamacpp':
      return s.llamacpp.baseUrl;
    case 'byok':
      return `${s.byok.baseUrl}|${s.byok.model}`;
    case 'nano':
      return 'gemini-nano';
    case 'transformers':
      return TF_MODEL_ID;
    default:
      return '';
  }
}

export function verdictFingerprint(engine: EngineId, ctx: FingerprintContext): string {
  const parts = [engine, engineModel(engine, ctx.settings), sanitizeCustomPrompt(ctx.settings.customPrompt), PROMPT_TEMPLATE_VERSION];
  return `fp1-${fnv1a(parts.join('\u0001'))}${fnv1a([...parts].reverse().join('\u0002'))}`;
}

export function isModelVerdict(v: Verdict): boolean {
  return v.layer === 2 && v.reasonCode !== 'user-override';
}

export function stripForCache(v: Verdict): Verdict {
  const { usage: _usage, ...rest } = v;
  return rest;
}

export function stillValid(v: Verdict, ctx: FingerprintContext): boolean {
  if (!isModelVerdict(v)) return true;
  if (!v.engine || !v.fingerprint) return false;
  return v.fingerprint === verdictFingerprint(v.engine, ctx);
}

export function createFingerprintedStore(inner: () => VerdictStore, context: () => Promise<FingerprintContext>): VerdictStore {
  return {
    async get(hashes) {
      const rows = await inner().get(hashes);
      if (!rows.some((v) => v && isModelVerdict(v))) return rows;
      const ctx = await context();
      return rows.map((v) => (v && stillValid(v, ctx) ? stripForCache(v) : null));
    },
    async put(entries) {
      if (!entries.length) return;
      const needsCtx = entries.some((e) => isModelVerdict(e.verdict) && !e.verdict.fingerprint);
      const ctx = needsCtx ? await context() : null;
      await inner().put(
        entries.map(({ hash, verdict }) => {
          const clean = stripForCache(verdict);
          if (ctx && isModelVerdict(clean) && !clean.fingerprint && clean.engine) clean.fingerprint = verdictFingerprint(clean.engine, ctx);
          return { hash, verdict: clean };
        }),
      );
    },
  };
}

export type ItemKind =
  | 'post'
  | 'comment'
  | 'video'
  | 'article'
  | 'search-result'
  | 'image'
  | 'block';

export interface ContentItem {

  hash: string;
  kind: ItemKind;
  domain: string;

  text: string;
  title?: string;
  author?: string;

  authorId?: string;

  url?: string;

  linkDomain?: string;

  mediaUrls?: string[];

  labels?: string[];
  rawText?: string;
  parentText?: string;
  timestamp?: number;
}

export type ReasonCode =
  | 'rule-domain'
  | 'rule-author'
  | 'rule-pattern'
  | 'ai-label'
  | 'template-opener'
  | 'template-cadence'
  | 'engagement-bait'
  | 'low-density'
  | 'ai-voiceover'
  | 'model-judgement'
  | 'user-override'
  | 'template-cluster'
  | 'ungrounded-reply'
  | 'author-history'
  | 'lm-likelihood'
  | 'provenance'
  | 'clean';

export type Layer = 1 | 2;

export interface Verdict {
  isSlop: boolean;

  confidence: number;
  reasonCode: ReasonCode;

  shortLabel: string;
  layer: Layer;

  engine?: EngineId;
}

export interface HeuristicResult {

  score: number;
  signals: { code: ReasonCode; weight: number; detail?: string }[];

  decisive: boolean;
}

export type Mode = 'off' | 'dim' | 'collapse' | 'hide';
export type Sensitivity = 'chill' | 'balanced' | 'strict';
export type EngineId = 'layer1' | 'nano' | 'ollama' | 'llamacpp' | 'transformers' | 'byok';
export type EnginePref = 'auto' | EngineId;

export interface ByokConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  enabled: boolean;
  mode: Mode;
  sensitivity: Sensitivity;
  engine: EnginePref;
  pausedDomains: string[];

  blockedDomains: string[];

  blockedAuthors: string[];
  ollama: { baseUrl: string; model: string };
  llamacpp: { baseUrl: string };
  byok: ByokConfig;

  sensitiveDomains: string[];

  theme: 'system' | 'dark' | 'light';

  ruleSync: boolean;

  showPill: boolean;
}

export const SENSITIVITY_THRESHOLD: Record<Sensitivity, { slop: number; uncertain: number }> = {

  chill: { slop: 0.85, uncertain: 0.6 },
  balanced: { slop: 0.7, uncertain: 0.45 },
  strict: { slop: 0.55, uncertain: 0.3 },
};

export type EngineStatus =
  | { state: 'ready'; detail?: string; model?: string }
  | { state: 'downloading'; progress?: number; detail?: string }
  | { state: 'unavailable'; detail: string }
  | { state: 'error'; detail: string };

export interface JudgeInput {
  item: ContentItem;

  heuristics: HeuristicResult;

  images?: string[];
}

export interface SlopJudge {
  readonly id: EngineId;
  readonly label: string;

  readonly remote: boolean;
  readonly multimodal: boolean;
  status(): Promise<EngineStatus>;

  judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null>;
}

export interface HiddenEntry {
  hash: string;
  kind: ItemKind;
  domain: string;
  url?: string;
  title?: string;

  snippet: string;
  authorId?: string;
  linkDomain?: string;
  verdict: Verdict;

  signals: string[];

  ruleIds?: string[];
  ts: number;

  decision?: 'slop' | 'not-slop';
}

export type TabCommand =
  | { type: 'reveal'; hash: string }
  | { type: 'rehide'; hash: string }
  | { type: 'open-review' };

export interface Stats {
  tab: number;
  today: number;
  allTime: number;

  day: string;
}

export type Request =
  | { type: 'judge'; items: { item: ContentItem; heuristics: HeuristicResult }[] }
  | { type: 'cache-get'; hashes: string[] }
  | { type: 'feedback'; hash: string; domain: string; verdict: 'not-slop' | 'slop'; authorId?: string }
  | { type: 'count'; n: number }
  | { type: 'get-settings' }
  | { type: 'set-settings'; patch: Partial<Settings> }
  | { type: 'get-stats'; tabId?: number }
  | { type: 'engine-status' }
  | { type: 'engine-test'; engine: EngineId }
  | { type: 'get-rules-info' }
  | { type: 'enable-tab'; tabId: number }
  | { type: 'log-hidden'; entries: HiddenEntry[] }
  | { type: 'hidden-log'; tabId?: number }
  | { type: 'decide'; hash: string; tabId?: number; decision: 'slop' | 'not-slop' };

export interface ResponseMap {
  judge: { verdicts: (Verdict | null)[] };
  'cache-get': { verdicts: (Verdict | null)[] };
  feedback: { ok: true };
  count: { ok: true };
  'get-settings': Settings;
  'set-settings': Settings;
  'get-stats': Stats;
  'engine-status': { active: EngineId; statuses: Partial<Record<EngineId, EngineStatus>> };
  'engine-test': EngineStatus;
  'get-rules-info': { version: string; counts: Record<string, number>; source: 'bundled' | 'remote'; lastChecked?: number; lastUpdated?: number };
  'enable-tab': { ok: boolean; error?: string };
  'log-hidden': { ok: true };
  'hidden-log': { entries: HiddenEntry[] };
  decide: { ok: true };
}

export interface Adapter {
  id: 'youtube' | 'reddit' | 'linkedin' | 'x' | 'google' | 'medium' | 'generic';

  matches(loc: { hostname: string; pathname: string }): boolean;

  itemSelector: string;

  extract(el: Element, loc: { hostname: string; href: string }): Omit<ContentItem, 'hash'> | null;

  target?(el: Element): Element;
}

export interface CompiledRules {
  version: string;
  domains: string[];
  authors: { platform: string; id: string }[];
  patterns: { id: string; source: string; flags: string; weight: number; code: ReasonCode; label: string }[];
}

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
  communityId?: string;
  url?: string;
  linkDomain?: string;
  mediaUrls?: string[];
  labels?: string[];
  rawText?: string;
  parentText?: string;
  replyTexts?: string[];
  timestamp?: number;
}

export type ReasonCode =
  | 'rule-domain'
  | 'rule-author'
  | 'rule-pattern'
  | 'rule-template'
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
  | 'paste-artifact'
  | 'crowd-callout'
  | 'clean';

export type Layer = 1 | 2;

export interface JudgeUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  estimated: boolean;
}

export interface Verdict {
  isSlop: boolean;
  confidence: number;
  reasonCode: ReasonCode;
  shortLabel: string;
  layer: Layer;
  engine?: EngineId;
  fingerprint?: string;
  usage?: JudgeUsage;
}

export interface Signal {
  code: ReasonCode;
  weight: number;
  detail?: string;
  ruleId?: string;
}

export interface HeuristicResult {
  score: number;
  signals: Signal[];
  decisive: boolean;
}

export type Mode = 'off' | 'dim' | 'collapse' | 'hide';
export type Sensitivity = 'chill' | 'balanced' | 'strict';
export type EngineId = 'layer1' | 'nano' | 'ollama' | 'llamacpp' | 'lmstudio' | 'transformers' | 'byok';
export type EnginePref = 'auto' | EngineId;
export type ThemeId = 'vellum' | 'spartan';
export type PlaceholderStyle = 'stack' | 'quip' | 'mix';

export interface ByokConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  dailyBudgetUsd: number;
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
  theme: ThemeId;
  ruleSync: boolean;
  showPill: boolean;
  quipsInStubs: boolean;
  customPrompt: string;
  collapseAiOverviews: boolean;
  onboardingDone: boolean;
  placeholderStyle: PlaceholderStyle;
}

export const SENSITIVITY_THRESHOLD: Record<Sensitivity, { slop: number; uncertain: number }> = {
  chill: { slop: 0.85, uncertain: 0.6 },
  balanced: { slop: 0.7, uncertain: 0.45 },
  strict: { slop: 0.55, uncertain: 0.3 },
};

export const CUSTOM_PROMPT_MAX_CHARS = 1000;

export type EngineStatus =
  | { state: 'ready'; detail?: string; model?: string }
  | { state: 'downloadable'; detail?: string }
  | { state: 'downloading'; progress?: number; detail?: string }
  | { state: 'unavailable'; detail: string }
  | { state: 'error'; detail: string };

export interface JudgeInput {
  item: ContentItem;
  heuristics: HeuristicResult;
  images?: string[];
  customPrompt?: string;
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
  | { type: 'open-review' }
  | { type: 'page-stats' };

export interface PageStats {
  checked: number;
  asked: number;
  hidden: number;
  last: LastCheck | null;
}

export interface LastCheck {
  text: string;
  ms: number;
  slop: boolean;
}

export interface Stats {
  tab: number;
  today: number;
  allTime: number;
  day: string;
}

export interface Quip {
  id: string;
  text: string;
}

export interface QuipSet {
  version: string;
  quips: Quip[];
}

export interface ImpactDay {
  day: string;
  total: number;
  byPlatform: Record<string, number>;
  byReason: Partial<Record<ReasonCode, number>>;
  byLayer: { 1: number; 2: number };
}

export interface CloudSpend {
  todayUsd: number;
  monthUsd: number;
  allTimeUsd: number;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  cloudCalls: number;
  keptLocal: number;
  budgetHitToday: boolean;
}

export interface ImpactReport {
  days: ImpactDay[];
  totals: { allTime: number; today: number; byPlatform: Record<string, number>; byReason: Partial<Record<ReasonCode, number>> };
  reviewed: { confirmed: number; rejected: number; unreviewed: number };
  audit: { sampled: number; correct: number };
  spend: CloudSpend;
  timeSavedSeconds: number;
  milestones: { at: number; reachedAt?: number }[];
}

export interface AuditItem {
  hash: string;
  domain: string;
  kind: ItemKind;
  snippet: string;
  title?: string;
  verdict: Verdict;
  ts: number;
}

export type Request =
  | { type: 'judge'; items: { item: ContentItem; heuristics: HeuristicResult; sweep?: boolean }[] }
  | { type: 'cache-get'; hashes: string[] }
  | { type: 'feedback'; hash: string; domain: string; verdict: 'not-slop' | 'slop'; authorId?: string }
  | { type: 'count'; n: number }
  | { type: 'get-settings' }
  | { type: 'set-settings'; patch: Partial<Settings> }
  | { type: 'get-stats'; tabId?: number }
  | { type: 'engine-status' }
  | { type: 'engine-test'; engine: EngineId }
  | { type: 'engine-models' }
  | { type: 'nano-download' }
  | { type: 'get-rules-info' }
  | { type: 'enable-tab'; tabId: number }
  | { type: 'log-hidden'; entries: HiddenEntry[] }
  | { type: 'hidden-log'; tabId?: number }
  | { type: 'decide'; hash: string; tabId?: number; decision: 'slop' | 'not-slop' }
  | { type: 'get-quips' }
  | { type: 'get-impact' }
  | { type: 'audit-sample'; n: number }
  | { type: 'audit-answer'; hash: string; correct: boolean }
  | { type: 'test-prompt'; customPrompt: string; sample: string }
  | { type: 'get-author-snapshot' }
  | { type: 'detect-providers' }
  | { type: 'openrouter-connect' };

export interface AuthorStats {
  slopEvidence: number;
  cleanEvidence: number;
  updatedAt: number;
}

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
  'engine-models': string[];
  'nano-download': EngineStatus;
  'get-rules-info': { version: string; counts: Record<string, number>; source: 'bundled' | 'remote'; lastChecked?: number; lastUpdated?: number };
  'enable-tab': { ok: boolean; error?: string };
  'log-hidden': { ok: true };
  'hidden-log': { entries: HiddenEntry[] };
  decide: { ok: true };
  'get-quips': QuipSet;
  'get-impact': ImpactReport;
  'audit-sample': { items: AuditItem[] };
  'audit-answer': { ok: true };
  'test-prompt': { verdict: Verdict | null; engine: EngineId; error?: string };
  'get-author-snapshot': Record<string, AuthorStats>;
  'detect-providers': DetectReport;
  'openrouter-connect': { ok: boolean; model?: string; error?: string };
}

export interface Adapter {
  id: 'youtube' | 'reddit' | 'linkedin' | 'x' | 'google' | 'medium' | 'generic';
  matches(loc: { hostname: string; pathname: string }): boolean;
  itemSelector: string;
  extract(el: Element, loc: { hostname: string; href: string }): Omit<ContentItem, 'hash'> | null;
  target?(el: Element): Element;
  collect?(root: ParentNode): Element[];
  page?(doc: Document, loc: { hostname: string; href: string }): { root: Element; item: Omit<ContentItem, 'hash'> } | null;
}

export interface CompiledRules {
  version: string;
  domains: string[];
  authors: { platform: string; id: string }[];
  patterns: { id: string; source: string; flags: string; weight: number; code: ReasonCode; label: string }[];
  templates?: { id: string; simhash: string; maxDistance: number; label: string }[];
}

export type HostOs = 'mac' | 'windows' | 'linux' | 'other';
export type ProviderId = 'nano' | 'ollama' | 'llamacpp' | 'lmstudio' | 'openrouter';
export type ProviderState = 'ready' | 'fixable' | 'install';
export type ProviderAction = 'use' | 'nano-download' | 'open-url' | 'openrouter-connect' | 'copy-command' | 'retry';

export interface ProviderOption {
  provider: ProviderId;
  engine: EngineId;
  state: ProviderState;
  title: string;
  detail: string;
  fix?: string;
  action: ProviderAction;
  url?: string;
  command?: string;
  model?: string;
  models?: string[];
}

export interface DetectReport {
  os: HostOs;
  options: ProviderOption[];
  checkedAt: number;
}

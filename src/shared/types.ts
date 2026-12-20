/**
 * Bravest shared contracts. Every module builds against these types.
 * Change them only in the integrator pass; agents must not fork them.
 */

// ---------- Content items ----------

export type ItemKind =
  | 'post'
  | 'comment'
  | 'video'
  | 'article'
  | 'search-result'
  | 'image'
  | 'block';

/** A unit of page content extracted by an adapter. Plain data: crosses the message boundary. */
export interface ContentItem {
  /** Stable hash: domain + normalized content (see filters/hash.ts). Cache key. */
  hash: string;
  kind: ItemKind;
  domain: string;
  /** Main visible text, already trimmed. May be empty for pure media. */
  text: string;
  title?: string;
  author?: string;
  /** Author/channel identifiers used by rule lists (e.g. YouTube channel id, @handle, subreddit). */
  authorId?: string;
  /** Canonical link of the item (e.g. search result href, video URL). */
  url?: string;
  /** Host of `url` if it points elsewhere (search results, link posts). */
  linkDomain?: string;
  /** Thumbnail / image URLs (never fetched by Layer 1). */
  mediaUrls?: string[];
  /** Platform / provenance labels found in DOM: e.g. "Made with AI", "AI info", "Altered or synthetic content". */
  labels?: string[];
}

// ---------- Verdicts ----------

export type ReasonCode =
  | 'rule-domain'        // matched community domain list
  | 'rule-author'        // matched channel / account list
  | 'rule-pattern'       // matched community regex
  | 'ai-label'           // platform "Made with AI" / C2PA style label
  | 'template-opener'    // boilerplate AI opener/closer
  | 'template-cadence'   // listicle / emoji / em-dash cadence
  | 'engagement-bait'
  | 'low-density'
  | 'ai-voiceover'       // video compilation / TTS markers
  | 'model-judgement'    // Layer 2 judge
  | 'user-override'      // user said Not Slop / blocked author
  | 'clean';

export type Layer = 1 | 2;

export interface Verdict {
  isSlop: boolean;
  /** 0..1 */
  confidence: number;
  reasonCode: ReasonCode;
  /** <= 32 chars, shown in stub, e.g. "Generic AI template". */
  shortLabel: string;
  layer: Layer;
  /** Engine id that produced a Layer 2 verdict. */
  engine?: EngineId;
}

/** Layer 1 output: score plus the signals that fired. */
export interface HeuristicResult {
  /** 0..1 slop likelihood. */
  score: number;
  signals: { code: ReasonCode; weight: number; detail?: string }[];
  /** True when a hard rule (domain/author list, explicit AI label) decided it. */
  decisive: boolean;
}

// ---------- Settings ----------

export type Mode = 'off' | 'dim' | 'collapse' | 'hide';
export type Sensitivity = 'chill' | 'balanced' | 'strict';
export type EngineId = 'layer1' | 'nano' | 'ollama' | 'llamacpp' | 'transformers' | 'byok';
export type EnginePref = 'auto' | EngineId;

export interface ByokConfig {
  baseUrl: string;   // e.g. https://openrouter.ai/api/v1
  apiKey: string;
  model: string;
}

export interface Settings {
  enabled: boolean;
  mode: Mode;
  sensitivity: Sensitivity;
  engine: EnginePref;
  pausedDomains: string[];
  /** Domains the user explicitly blocked (always slop). */
  blockedDomains: string[];
  /** Authors/channels the user blocked. */
  blockedAuthors: string[];
  ollama: { baseUrl: string; model: string };
  llamacpp: { baseUrl: string };
  byok: ByokConfig;
  /** Never send content from these domains to a remote (BYOK) judge. */
  sensitiveDomains: string[];
  /** Theme for popup: system/dark/light. */
  theme: 'system' | 'dark' | 'light';
  /** Fetch updated community rules (static public JSON, no identifiers) once a day. */
  ruleSync: boolean;
  /** Show the in-page "N hidden" review pill. */
  showPill: boolean;
}

export const SENSITIVITY_THRESHOLD: Record<Sensitivity, { slop: number; uncertain: number }> = {
  // score >= slop => act on Layer 1 alone; uncertain <= score < slop => ask Layer 2 if available
  chill: { slop: 0.85, uncertain: 0.6 },
  balanced: { slop: 0.7, uncertain: 0.45 },
  strict: { slop: 0.55, uncertain: 0.3 },
};

// ---------- Judges (Layer 2) ----------

export type EngineStatus =
  | { state: 'ready'; detail?: string; model?: string }
  | { state: 'downloading'; progress?: number; detail?: string }
  | { state: 'unavailable'; detail: string }
  | { state: 'error'; detail: string };

export interface JudgeInput {
  item: ContentItem;
  /** Layer 1 result, so the model can see signals. */
  heuristics: HeuristicResult;
  /** Downscaled JPEG data URLs (<= 512px), only if the judge is multimodal. */
  images?: string[];
}

export interface SlopJudge {
  readonly id: EngineId;
  readonly label: string;
  /** Sends data off-device? (BYOK true; local engines false). Used for sensitive-site gating. */
  readonly remote: boolean;
  readonly multimodal: boolean;
  status(): Promise<EngineStatus>;
  /** Must resolve within timeoutMs or reject. Never throws on malformed model output: return null instead. */
  judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null>;
}

// ---------- Review log (peek at hidden content, improve rules) ----------

/** One treated item, kept per tab (session only) so the user can review what Bravest hid. */
export interface HiddenEntry {
  hash: string;
  kind: ItemKind;
  domain: string;
  url?: string;
  title?: string;
  /** First ~200 chars of text. Stays on device; only shared if the user explicitly ticks 'include text'. */
  snippet: string;
  authorId?: string;
  linkDomain?: string;
  verdict: Verdict;
  /** Signal codes that fired (from HeuristicResult.signals), e.g. ['template-opener','engagement-bait']. */
  signals: string[];
  /** Matched community rule ids, if any (e.g. 'pattern:delve-into', 'domain:example.com'). */
  ruleIds?: string[];
  ts: number;
  /** User decision from review UI or stub buttons. */
  decision?: 'slop' | 'not-slop';
}

/** Messages the background/popup send TO a content script via chrome.tabs.sendMessage. */
export type TabCommand =
  | { type: 'reveal'; hash: string }      // scroll to + reveal item
  | { type: 'rehide'; hash: string }
  | { type: 'open-review' };              // open the in-page review panel

// ---------- Messages (content/popup <-> background) ----------

export interface Stats {
  tab: number;
  today: number;
  allTime: number;
  /** yyyy-mm-dd of `today` counter. */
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
  'get-rules-info': { version: string; counts: Record<string, number> };
  'enable-tab': { ok: boolean; error?: string };
  'log-hidden': { ok: true };
  'hidden-log': { entries: HiddenEntry[] };
  decide: { ok: true };
}

// ---------- Adapters (Layer 0) ----------

export interface Adapter {
  id: 'youtube' | 'reddit' | 'linkedin' | 'x' | 'google' | 'medium' | 'generic';
  /** Does this adapter handle the given location? */
  matches(loc: { hostname: string; pathname: string }): boolean;
  /** CSS selector for candidate item roots (semantic, no hashed classes). */
  itemSelector: string;
  /** Extract plain data from a candidate root; return null to skip. */
  extract(el: Element, loc: { hostname: string; href: string }): Omit<ContentItem, 'hash'> | null;
  /** Optional: the element to wrap/collapse (defaults to the item root). */
  target?(el: Element): Element;
}

// ---------- Rules ----------

export interface CompiledRules {
  version: string;
  domains: string[];             // content-farm / AI reprint domains (suffix match)
  authors: { platform: string; id: string }[];
  patterns: { id: string; source: string; flags: string; weight: number; code: ReasonCode; label: string }[];
}

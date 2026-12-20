# Bravest architecture

Contracts live in `src/shared/` (`types.ts`, `settings.ts`, `messaging.ts`). They are the only shared
surface between modules. Do not redefine these types locally; import them.

## Runtime contexts

| Context | Entry | Owns |
|---|---|---|
| Content script (every matched page) | `src/content/index.ts` | Adapter selection, scheduling (MutationObserver + IntersectionObserver), Layer 1 scoring, DOM treatment (dim / collapse stub / hide), in-page `[Show]` / `[Not Slop]` controls |
| Service worker | `src/background/index.ts` | Settings storage, verdict cache (IndexedDB, extension origin), Layer 2 judge routing, batching + rate-limit queue, stats, rule sync, context menu, generic-adapter injection |
| Offscreen document (Chrome only) | `src/offscreen/offscreen.ts` | Chrome Built-in AI `LanguageModel` session, Transformers.js inference, image downscaling |
| Popup | `src/popup/popup.ts` | 3 tabs: Shield / Engine / Contribute |

## Item pipeline

1. **Layer 0:** the adapter for the site (or `generic`) yields candidate elements via `itemSelector`; `extract()` turns each into a `ContentItem` (minus `hash`). The content runtime computes `hash` with `filters/hash.ts` (`domain + normalized text`).
2. The content script checks its in-memory verdict map, then asks the background in one batch: `{type:'cache-get', hashes}`.
3. **Layer 1** (`filters/layer1.ts`, synchronous, under 2 ms per item) returns a `HeuristicResult`. Compiled rules (`src/generated/rules.json`, built from `/rules/*.yaml`) and user block lists feed it.
4. Decision using `SENSITIVITY_THRESHOLD[sensitivity]`:
   - `decisive` or `score >= slop`: slop, Layer 1 verdict.
   - `score < uncertain`: clean.
   - In between: batch into `{type:'judge'}` to the background, which calls the active `SlopJudge`. With no engine available, it falls back to Layer 1 (treat as clean unless above `slop`).
5. The treatment follows `settings.mode`: `dim` uses opacity, `collapse` shows a 1-line stub, `hide` uses display:none plus a tiny marker, and `off` does nothing. The stub lives in a **shadow root** so host CSS can't break it, and adapts to the page's light/dark luminance.
6. `[Not Slop]` sends `{type:'feedback', verdict:'not-slop'}`. The background stores a user-override verdict in the cache under that hash, so it is never flagged again.

## Judges

`src/judges/*.ts` each export a factory returning a `SlopJudge`. `judges/registry.ts` picks the active one. With `auto`, the order is nano, then llamacpp, then ollama, then transformers, then layer1. BYOK is never chosen automatically: only when the user selects it. A remote judge must not receive items from `settings.sensitiveDomains`, editable fields, or private messages.

The model sees page text as untrusted data. It is wrapped in delimiters, the system prompt tells it to ignore instructions inside, and output must be JSON `{isSlop, confidence, reasonCode, shortLabel}`. Malformed output resolves to `null`.

## Permissions model

- Static content scripts cover the 6 named sites only.
- **Every other site:** the popup's "Protect all websites" requests the optional `<all_urls>`. The background then registers the content script dynamically (`chrome.scripting.registerContentScripts`) for all URLs. Without it, opening the popup on any tab can inject once via `activeTab` (`enable-tab` message).
- Localhost ports 11434 and 8080 are declared so local engines work with no prompt. BYOK origins are requested at runtime with `chrome.permissions.request` when the user saves the form.

## Build targets

`npm run build` produces `dist/` (Chromium: Chrome, Brave, Edge, Arc, Opera, Vivaldi). `npm run build:firefox` produces `dist-firefox/`, which has no offscreen document and no Nano. Code branches on `__TARGET__`.

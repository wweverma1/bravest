<div align="center">

<img src="public/assets/logo.svg" alt="Bravest logo" width="96" height="96">

# Bravest

### Brave blocks ads. Bravest blocks the slop.

A free, open-source browser extension that quietly folds away low-effort, mass-produced AI content
("AI slop") on YouTube, Reddit, LinkedIn, X, Google, Medium and any other site you choose.
It runs on your own computer. No account, no tracking, no Bravest servers.

[![CI](https://github.com/wweverma1/bravest/actions/workflows/ci.yml/badge.svg)](https://github.com/wweverma1/bravest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-22C55E.svg)](LICENSE)
[![Sponsor](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-FF5C35?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/wweverma1)

<img src="public/assets/screenshot-feed.png" alt="A social feed with two posts folded into one-line Bravest bars" width="720">

</div>

---

## Contents

**For everyone**

1. [What Bravest does](#what-bravest-does)
2. [Install in 3 steps](#install-in-3-steps)
3. [Optional: turn on local AI with one click](#optional-turn-on-local-ai-with-one-click)
4. [Using Bravest](#using-bravest)
5. [How Bravest gets smarter](#how-bravest-gets-smarter)
6. [Privacy policy](#privacy-policy)
7. [Accuracy and limitations](#accuracy-and-limitations)
8. [Troubleshooting](#troubleshooting)
9. [Support the project](#support-the-project)

**Technical reference**

10. [How it works](#how-it-works)
11. [AI engines](#ai-engines)
12. [Permissions explained](#permissions-explained)
13. [Local AI setup scripts: reference](#local-ai-setup-scripts-reference)
14. [Other browsers: Firefox and Safari](#other-browsers-firefox-and-safari)
15. [Developer guide](#developer-guide)
16. [Contributing](#contributing)
17. [Maintainer guide: turning feedback into rules](#maintainer-guide-turning-feedback-into-rules)
18. [Code of conduct](#code-of-conduct)
19. [Store listing and submission checklist](#store-listing-and-submission-checklist)
20. [License](#license)

---

## What Bravest does

The web is filling up with posts, comments, videos and articles churned out by AI tools: the
"In today's fast-paced digital landscape..." intros, the "Agree? 👇" LinkedIn posts, the faceless
YouTube channels with robot voices, the copy-paste "Great insights, thanks for sharing!" replies.

Bravest spots that kind of content and **folds it into a thin one-line bar**, like this:

```text
Bravest · Collapsed (Generic AI template · 91%)   [Show]  [Not Slop]
```

- **Nothing is deleted.** Click **Show** to read it anyway.
- **You are in charge.** Click **Not Slop** and Bravest will never fold that item again.
- **It works right away.** No sign-up, no API key, no settings to learn.
- **It is private.** Bravest reads pages on your computer. It does not send what you read to us,
  because there is no "us": Bravest has no servers.

> Bravest does not try to catch "anything an AI touched". It targets low-signal, templated,
> mass-produced filler. A thoughtful post written with AI help is not slop. See
> [Accuracy and limitations](#accuracy-and-limitations).

## Install in 3 steps

Bravest works in **Chrome, Brave, Edge, Arc, Opera and Vivaldi** on Windows, macOS, Linux and ChromeOS.
Firefox and Safari: see [Other browsers](#other-browsers-firefox-and-safari).

> When Bravest is published in the Chrome Web Store this becomes a single "Add to Chrome" click.
> Until then, it takes about a minute:

1. **Download.** Open the [Releases page](https://github.com/wweverma1/bravest/releases), download
   `bravest-chrome-<version>.zip`, and unzip it (on Windows: right-click > *Extract All*; on a Mac: double-click it).
   Put the unzipped folder somewhere it can stay, for example your Documents folder.
2. **Open your browser's extension page.** Type one of these in the address bar and press Enter:
   `chrome://extensions` (Chrome, Arc), `brave://extensions`, `edge://extensions`,
   `opera://extensions` or `vivaldi://extensions`. Turn on **Developer mode** (a switch, usually top right).
3. **Load Bravest.** Click **Load unpacked** and choose the unzipped folder (the one that contains
   `manifest.json`). Pin the Bravest shield icon to your toolbar so you can see what it blocks.

That's it. Open YouTube, Reddit or LinkedIn and Bravest starts working. To protect every website,
open the Bravest popup and press **Protect all websites**.

<img src="public/assets/screenshot-popup.png" alt="The Bravest popup showing the Shield tab" width="360">

## Optional: turn on local AI with one click

Out of the box Bravest uses fast built-in rules. For trickier cases it can ask a small AI model that
runs **on your own computer** (nothing goes to the cloud). Chrome may already include one
(Gemini Nano, used automatically when available). For every other browser, our setup helper installs a free
local AI app ([Ollama](https://ollama.com)), downloads a small model that suits your computer, connects
it to Bravest, and tests it. When the window says **READY**, you're done: Bravest connects by itself.

It downloads about 1 to 3 GB once. You can undo everything later (see [uninstall](#uninstall)).

### Windows

1. Download [`Bravest-LocalAI-Setup.bat`](https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/Bravest-LocalAI-Setup.bat)
   (right-click the link > *Save link as*). It is also in the `scripts` folder if you downloaded the source code.
2. Double-click it. If Windows shows "Windows protected your PC", click **More info > Run anyway**
   (the file is a short, readable script, and it is unsigned because Bravest is a free project).
3. Read the plan it prints, press **Enter**, and wait for the green **READY** box.

Prefer PowerShell? Paste this into a PowerShell window:

```powershell
irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex
```

### macOS

Open **Terminal** (press Cmd+Space, type *Terminal*, press Enter), paste this line and press Enter:

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash
```

### Linux

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash
```

It asks for your password only to install Ollama and to save one setting for the Ollama service, and it tells you before it does.

What the helper prints, in short:

```text
[1] Looking at your computer
    Memory   : 32 GB
    GPU      : NVIDIA GeForce RTX 5060 Laptop GPU (8 GB VRAM)
[2] The plan
    Engine  : Ollama on http://127.0.0.1:11434
    Model   : qwen3:4b  [Plus: you have a capable GPU: smarter verdicts, still fast]
...
==============================================================
   ✓  READY - Bravest will auto-connect
==============================================================
```

## Using Bravest

Click the Bravest shield in your toolbar. The popup has three tabs.

**Shield**
- **On/off for this site.** Pause Bravest on the site you are on with one click.
- **Mode**: what happens to slop.

  | Mode | What you see |
  |---|---|
  | **Collapse** (default) | A one-line bar with **Show** and **Not Slop** buttons |
  | **Dim** | The item stays, but faded |
  | **Hide** | The item disappears; a tiny marker shows where it was |
  | **Off** | Bravest only counts, it changes nothing |

- **Sensitivity**: how sure Bravest must be before it acts.

  | Setting | Acts on its own when the score is at least | Asks the AI engine (if any) from |
  |---|---|---|
  | **Chill** | 85% | 60% |
  | **Balanced** (default) | 70% | 45% |
  | **Strict** | 55% | 30% |

- **Live counters**: blocked on this tab, blocked today, all time, and which engine is active.

**Engine**: choose who makes the close calls. *Auto* is right for almost everyone. There are health
check buttons, the one-click setup helper for your system, and a form for your own AI key (advanced).

**Contribute**: report a mistake, suggest a slop site or channel, see the community rule-list version,
and a link to this page.

**On the page itself**
- Every folded item has **Show** and **Not Slop**.
- A small **"N hidden" pill** in the corner of the page tells you how much Bravest folded away. Click it
  to **review everything hidden on this page** in one list, mark each item *slop* or *not slop*, and
  optionally share your review with the community (see next section). The same list is in the popup under
  **Review hidden on this page**. Don't want the pill? Turn off **Show review pill on pages** there.
- Right-click a page for **Pause Bravest on this site** or **Bravest: mark this page's domain as slop**.

## How Bravest gets smarter

Bravest improves in two ways, and you control both.

**1. On your computer, from your clicks.** Every **Not Slop** you click is remembered, so that item is
never flagged again. Bravest also keeps simple local tallies of which of its signals you agree with,
and slowly turns down the ones that keep being wrong for you. This never leaves your device.

**2. For everyone, from shared reviews.** The loop looks like this:

```mermaid
flowchart LR
  A["You: Review hidden<br/>(N hidden pill)"] --> B["Share with community<br/>(opens a GitHub issue you can read first)"]
  B --> C["Maintainers triage<br/>into a rules/ change"]
  C --> D["Rules published<br/>to dist-rules/rules.json"]
  D --> E["Every Bravest checks<br/>for new rules"]
  E --> A
```

- **Rules update automatically.** Every Bravest user gets merged rule changes within about 6 hours,
  with no extension update needed. Bravest checks when the browser starts, when the extension is installed or
  updated, and every 6 hours after that. It only downloads the list if it changed, never replaces it with an older
  one, and throws away a list that fails its safety checks.
- Turn it off any time: popup > Contribute > **Auto-update community rules**. Bravest then keeps the rules it shipped with.
- Privacy: the check fetches one public file from GitHub. It sends no identifiers, no history, nothing about you.
- Note for the maintainer: automatic updates only work while this repository is **public**, because
  extensions download the file anonymously from `raw.githubusercontent.com`.

## Privacy policy

*Last updated: December 2026. This section is the Bravest privacy policy. Link:
`https://github.com/wweverma1/bravest#privacy-policy`.*

**The short version: Bravest has no servers, no accounts, no analytics and no telemetry. What you
read stays on your device unless you yourself choose an online AI service.**

### What Bravest does on your device

To decide whether something is slop, Bravest reads the visible text, title, author name, link and
platform labels (such as "Made with AI") of items on pages where it runs. All of this happens inside
your browser.

### What Bravest stores, and where

Everything is stored locally in your browser's extension storage. None of it is sent to the Bravest
developers.

| Data | Where | How long |
|---|---|---|
| Your settings (mode, sensitivity, engine, paused sites, your block lists) | Extension storage | Until you change them or remove Bravest |
| Your own AI key, if you add one (BYOK) | Extension storage on this device only | Until you delete it or remove Bravest |
| Verdict cache: a one-way hash of each item plus the verdict (slop or not, score, reason). **No text.** | IndexedDB | AI verdicts 30 days; your own "Not Slop" choices are kept |
| Counters (blocked today, all time) and local tallies of which signals you agreed with | Extension storage | Until you remove Bravest |
| "Review hidden" list for open tabs: domain, title and up to 200 characters of each hidden item, so you can review it | Session storage (memory) | Erased when you close the browser |
| The latest community rule list | Extension storage | Replaced when a newer one arrives |

**To delete everything**, remove the extension (right-click the icon > *Remove*). If you used the local
AI helper, run it again with the uninstall option (see [uninstall](#uninstall)).

### Network requests Bravest can make

| When | To | What is sent |
|---|---|---|
| Browser start, install/update, every 6 hours (if *Auto-update community rules* is on, the default) | `raw.githubusercontent.com` (GitHub) | A plain download of one public file. No identifiers or cookies. Like any website, GitHub sees your IP address and browser version. |
| Only if you use a local engine (Ollama / llama.cpp) | `localhost` (your own computer) | Item text, to your own computer only |
| Only if you use Chrome built-in AI | Nowhere: runs inside Chrome | Chrome itself may download its on-device model from Google |
| Only if you select the experimental Transformers.js engine | `huggingface.co` | A one-time download of the open model files. Your content is then analysed locally. |
| Only if you set up **Bring your own key** | The AI service address **you** typed (for example OpenRouter or Groq) | The text of uncertain items (and, for image-capable models, a small downscaled thumbnail). The browser asks your permission for that address first. Content from sensitive sites (webmail, chat, docs and similar: editable in settings) is **never** sent, and neither is anything you type into forms or private messages. That service's own privacy policy applies. |
| Only with an image-capable engine | The site's own image server (for example `i.ytimg.com`) | Bravest fetches a thumbnail the page already shows, without cookies or referrer, to shrink it for the model |
| Only when you click **Report**, **Submit** or **Share with community** | `github.com`, in a new tab | Nothing is sent automatically. GitHub opens with a pre-filled issue that you can read and edit, and it is submitted only if you press *Submit*, under your own GitHub account, as a public issue. Shared reviews contain domains, account ids, rule ids, scores and content hashes; **text snippets are included only if you tick "Include text snippets"**. The in-page "N hidden" pill can be turned off. |

Bravest never sells data, never shows ads, never uses data for credit or lending decisions, and never
lets humans read your data. **Chrome Web Store Limited Use:** the use of information received from
Google APIs and browser extension APIs will adhere to the Chrome Web Store User Data Policy, including
the Limited Use requirements. Bravest uses page content solely to provide its single purpose, hiding
low-signal AI-generated content, and does not transfer it except to an AI service you explicitly configure.

The local AI helper scripts only change the things they list on screen: they install Ollama or llama.cpp,
download a model, and add browser extensions to Ollama's allowed origins (`OLLAMA_ORIGINS`). They send
nothing about you anywhere.

Bravest is not directed at children and collects no personal information from anyone. If this policy
changes, the change will be visible in this file's history. Questions: [open an issue](https://github.com/wweverma1/bravest/issues).

## Accuracy and limitations

Please read this. It matters.

- **No tool can reliably tell whether a text was written by AI.** Research consistently finds that
  AI-text detectors are unreliable, easy to fool, and biased against non-native writers. Bravest does not
  claim to be an AI detector.
- **Bravest targets slop, not AI use.** It looks for low-signal, templated, mass-produced patterns:
  boilerplate openers, engagement bait, robotic listicle cadence, known content-farm domains, platform
  "Made with AI" labels, and channels that upload AI-voiced videos at industrial scale. Human-written
  filler can match those patterns too, and a careful writer using AI might not.
- **Its scores are probabilities, not facts.** "Generic AI template · 72%" means "this looks a lot like
  template filler", not "a machine wrote this".
- **It is cautious on purpose.** Short comments, non-Latin scripts, code and quotes are skipped rather than guessed.
  The default mode only folds items, so a mistake costs you one click.
- **Mistakes are bugs.** Please use **Not Slop** and [report false positives](https://github.com/wweverma1/bravest/issues/new?template=false-positive.yml).

**Measured results** on our labelled test sets (`tests/fixtures/corpus`, run with `npm run eval`):

<!-- EVAL_RESULTS -->

## Troubleshooting

| Problem | Fix |
|---|---|
| The popup says *Layer 1 only* | That's normal and works well. For extra accuracy, run the [local AI helper](#optional-turn-on-local-ai-with-one-click). |
| The helper says *NOT READY* | Read the lines under it: each failure prints what to do. Running it again is always safe. |
| *Ollama is refusing browser extensions* | Quit Ollama completely (Windows: right-click the llama icon in the taskbar tray > Quit; Mac: menu bar llama > Quit), then run the helper again. |
| Bravest doesn't work on a site | Open the popup on that site and press **Protect all websites**, or check the site isn't paused. |
| Something good was hidden | Click **Not Slop**. If it keeps happening on a site, pause Bravest there and [tell us](https://github.com/wweverma1/bravest/issues/new?template=false-positive.yml). |
| llama.cpp: *Another program is already using port 8080* | Close the other program, or use the default Ollama engine. |

## Support the project

Bravest is free and has no ads, trackers or paid tier. If it saves you time, you can support its development
through **[GitHub Sponsors](https://github.com/sponsors/wweverma1)**.

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-wweverma1-FF5C35?logo=githubsponsors&logoColor=white&style=for-the-badge)](https://github.com/sponsors/wweverma1)

Starring the repository and reporting mistakes help just as much.

---

# Technical reference

## How it works

Bravest is a funnel. Cheap checks run on everything; expensive ones run only on the few items that are
genuinely uncertain.

```mermaid
flowchart TD
  P["Page content"] --> L0["Layer 0: site adapters<br/>YouTube, Reddit, LinkedIn, X, Google, Medium + generic<br/>find posts, comments, videos, results"]
  L0 --> C{"Seen before?<br/>(verdict cache, by content hash)"}
  C -- yes --> T["Apply treatment<br/>collapse / dim / hide"]
  C -- no --> L1["Layer 1: rules + heuristics (under 2 ms, no network)<br/>community domain / channel / pattern lists,<br/>template openers, engagement bait, cadence,<br/>'Made with AI' labels, AI-voiceover markers"]
  L1 -- "decisive or score above the slop threshold" --> T
  L1 -- "score below the uncertain threshold" --> OK["Leave it alone"]
  L1 -- "uncertain band" --> L2["Layer 2: AI judge<br/>Chrome Nano / llama.cpp / Ollama / Transformers.js / your key"]
  L2 --> T
  L2 -- "no engine available" --> OK
```

- **Layer 0** (`src/adapters/`) uses semantic markup (`article`, `role="feed"`, `ytd-rich-item-renderer` and similar),
  never hashed CSS class names. `MutationObserver` handles infinite scroll; `IntersectionObserver` means off-screen
  items cost nothing.
- **Layer 1** (`src/filters/`) is synchronous and deterministic. Community lists live in `rules/*.yaml`, compiled and
  validated into JSON at build time and refreshed from GitHub every 6 hours.
- **Layer 2** (`src/judges/`) sits behind one interface, `SlopJudge`. Page text is treated as untrusted data: it is
  wrapped in delimiters, the model is told to ignore instructions inside it, and only strict JSON
  `{isSlop, confidence, reasonCode, shortLabel}` is accepted. Anything malformed counts as "no verdict".
- **Treatment** (`src/content/`) renders the stub inside a shadow root so site CSS can't break it, and matches the
  page's light or dark theme.

Module contracts (types every module builds against) live in `src/shared/types.ts`; runtime contexts are the
content script (adapters, scheduling, treatment, in-page review), the service worker (settings, verdict cache,
judge routing, batching, rule sync, menus), the Chrome-only offscreen document (on-device AI) and the popup.

## AI engines

| Engine | Where it runs | Setup | Privacy | Notes |
|---|---|---|---|---|
| **Layer 1 only** | In the extension | None | Nothing leaves the browser | Always on; the fallback for everything |
| **Chrome built-in AI** (Gemini Nano, Prompt API) | On device, inside Chrome | None (Chrome downloads the model when supported) | Nothing leaves the device | Chrome desktop only; chosen first in *Auto* |
| **llama.cpp** (`llama-server`) | Your computer, `localhost:8080` | [helper script](#local-ai-setup-scripts-reference) with `llamacpp` option | Nothing leaves the device | Fastest on GPUs, for power users |
| **Ollama** | Your computer, `localhost:11434` | [one-click helper](#optional-turn-on-local-ai-with-one-click) | Nothing leaves the device | Recommended for most people |
| **Transformers.js** (experimental) | In the browser (WebAssembly) | Select it; the model downloads once from Hugging Face | Content stays on the device | Chromium only; a small AI-text classifier, less reliable on its own |
| **Bring your own key** (OpenAI-compatible) | The provider you choose | Base URL + API key + model in the Engine tab | **Content goes to that provider.** Sensitive sites are never sent. Key stays on your device | Never chosen automatically. Works with OpenRouter, Groq, DeepInfra, Together, Gemini (OpenAI-compatible), LM Studio and others |

*Auto* tries, in order: Chrome Nano, llama.cpp, Ollama, Transformers.js, then Layer 1 alone.

## Permissions explained

| Permission | Why Bravest needs it |
|---|---|
| `storage` | Save your settings, counters, verdict cache and the rule list on your device |
| `activeTab` | Run Bravest once on the current tab when you ask (popup) without access to all sites |
| `scripting` | Inject the Bravest content script on sites you enable ("Protect all websites" or the current tab) |
| `offscreen` (Chrome) | Run on-device AI (Gemini Nano, Transformers.js) in a hidden extension page, because service workers can't |
| `alarms` | Check for rule-list updates every 6 hours |
| `contextMenus` | The right-click *Pause Bravest on this site* and *mark this page's domain as slop* items |
| Host: `localhost` / `127.0.0.1` ports `11434` and `8080` | Talk to Ollama and llama.cpp running on your own computer |
| Host: `raw.githubusercontent.com/wweverma1/bravest/*` | Download the public community rule list |
| Content scripts on YouTube, Reddit, LinkedIn, X, Google Search, Medium | Work on those sites out of the box |
| Optional: `<all_urls>` | Only requested when you press *Protect all websites*. You can revoke it any time |
| Optional, at runtime: your BYOK provider's address | Requested when you save a *Bring your own key* setup, for that address only |

## Local AI setup scripts: reference

Files in [`scripts/`](scripts):

| File | Use |
|---|---|
| `Bravest-LocalAI-Setup.bat` | Windows double-click wrapper. Runs `setup-windows.ps1` next to it (or downloads it if missing) and keeps the window open |
| `setup-windows.ps1` | Windows PowerShell 5.1 or 7. Works from a file or via `irm ... \| iex` |
| `setup-mac.sh` | macOS 14+ (Ollama requires Sonoma or newer). Apple Silicon and Intel |
| `setup-linux.sh` | Any systemd distro; also works without systemd (WSL, containers) |

**Options**

| Windows | macOS / Linux | Environment variable (for `irm \| iex` / `curl \| bash`) | Meaning |
|---|---|---|---|
| `-Runtime ollama\|llamacpp` | `--runtime ...` | `BRAVEST_RUNTIME` | Engine to install. Default `ollama` |
| `-Model <name>` | `--model <name>` | `BRAVEST_MODEL` | Ollama tag (`qwen3:1.7b`) or, for llama.cpp, a Hugging Face `repo:quant` |
| `-Vision` | `--vision` | `BRAVEST_VISION=1` | Pick a model that can also judge thumbnails |
| `-Yes` | `--yes` | `BRAVEST_YES=1` | Don't ask for confirmation |
| `-DryRun` | `--dry-run` | `BRAVEST_DRYRUN=1` | Detect hardware and print the plan only; changes nothing |
| `-Uninstall` | `--uninstall` | `BRAVEST_UNINSTALL=1` | Undo the Bravest configuration |
| `-RemoveModel` | `--remove-model` | `BRAVEST_REMOVE_MODEL=1` | With uninstall, also delete the model |
| `-NoAutostart` | `--no-autostart` | | llama.cpp: don't start the server at login |
| `-Help` | `--help` | | Show usage |

Examples:

```powershell
.\scripts\setup-windows.ps1 -DryRun
$env:BRAVEST_RUNTIME='llamacpp'; irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex
```

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash -s -- --vision --yes
bash scripts/setup-linux.sh --runtime llamacpp --dry-run
```

**Model tiers** (chosen automatically, override with `--model`):

| Tier | When | Ollama | llama.cpp (`-hf`) | Download |
|---|---|---|---|---|
| Lite | under 6 GB RAM | `qwen3:0.6b` | `ggml-org/Qwen3-0.6B-GGUF:Q8_0` | ~0.6 GB |
| Standard (default) | most computers | `qwen3:1.7b` | `ggml-org/Qwen3-1.7B-GGUF:Q4_K_M` | ~1.4 GB |
| Plus | GPU with 6 GB+ VRAM and 12 GB+ RAM, or Apple Silicon with 16 GB+ | `qwen3:4b` | `ggml-org/Qwen3-4B-GGUF:Q4_K_M` | ~2.5 GB |
| Vision | `--vision` | `gemma3:4b` | `ggml-org/gemma-3-4b-it-GGUF:Q4_K_M` | ~3.4 GB |

**What the scripts change, exactly**

- **Ollama**: installs it if missing (Windows: `winget install Ollama.Ollama`, or the signed official
  `OllamaSetup.exe` after checking its digital signature; macOS: `brew install --cask ollama-app` or the official
  `Ollama.dmg` after checking its code signature; Linux: the official `https://ollama.com/install.sh`).
- **Allowed origins**: appends `chrome-extension://*,moz-extension://*,safari-web-extension://*` to
  `OLLAMA_ORIGINS`, keeping any value you already had. This lets browser *extensions* call Ollama; ordinary
  websites still can't. Ollama keeps listening on `127.0.0.1` only.
  - Windows: your user environment variable, then restarts the Ollama app.
  - macOS: `launchctl setenv`, plus a small login item (`~/Library/LaunchAgents/io.github.wweverma1.bravest.ollama-origins.plist`) that re-applies it after a reboot.
  - Linux: a systemd drop-in `/etc/systemd/system/ollama.service.d/zz-bravest.conf` (named to load last, so it
    merges with and wins over your own overrides); without systemd,
    `~/.config/bravest/ollama.env` loaded from `~/.profile`.
- **Model**: `ollama pull <model>`.
- **Verification**: checks `/api/version`, confirms Ollama accepts a request carrying an extension `Origin`
  header, runs a real classification with JSON output and measures the speed. Ends with `READY` (or `FAILED`)
  on its own line, so other tools can parse the result.
- **llama.cpp**: installs with winget (`ggml.llamacpp`) / Homebrew (`llama.cpp`), or the official GitHub release
  build; starts `llama-server -hf <model> --host 127.0.0.1 --port 8080 -c 8192`, adding `--fit on` (automatic
  GPU/CPU memory fitting) when your build supports it, so no GPU layer flags are hard-coded. Port 8080 is always
  set explicitly because newer llama-server builds use a different default port. Optional autostart: a Startup
  shortcut (Windows), a LaunchAgent (macOS) or a systemd user service (Linux).

### Uninstall

Run the same helper with the uninstall option. Add the remove-model option to also delete the downloaded model.

```powershell
.\scripts\setup-windows.ps1 -Uninstall
.\scripts\setup-windows.ps1 -Uninstall -RemoveModel
$env:BRAVEST_UNINSTALL='1'; irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex
```

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash -s -- --uninstall --remove-model
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash -s -- --uninstall
```

This removes only what Bravest added (its origins, login items and services, and the copy of llama.cpp it
downloaded). Ollama itself stays installed; remove it like any other app if you want.

## Other browsers: Firefox and Safari

### Firefox (128 or newer)

Build it (this creates the `dist-firefox` folder), or use `bravest-firefox-<version>.zip` from the Releases page:

```bash
npm ci
npm run build:firefox
```

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and choose `dist-firefox/manifest.json`. (Temporary add-ons are removed when
   Firefox restarts; a signed build from addons.mozilla.org is permanent.)
3. In `about:addons` > Bravest > *Permissions*, allow the optional site access if you want Bravest everywhere.
   Firefox treats host permissions as opt-in, so you may also need to allow `localhost` there for Ollama.

Differences: Firefox has no offscreen documents and no Gemini Nano, so Chrome built-in AI and Transformers.js are
unavailable; Layer 1, Ollama, llama.cpp and BYOK all work. Add-on id: `bravest@wweverma1.github.io`.

**Publishing on AMO:** run `npm run package` and upload `bravest-firefox-<version>.zip`. Because the bundle is
minified, AMO requires the source code: upload a zip of this repository (without `node_modules`) and point reviewers to
this README's [Developer guide](#developer-guide) (`npm ci && npm run build:firefox`, Node 22).

### Safari (macOS): untested

> **UNTESTED.** Nobody has verified Bravest on Safari yet. Reports and fixes are very welcome.

Safari runs web extensions inside a small Mac app that you build with Xcode:

```bash
npm run build
xcrun safari-web-extension-converter dist --project-location safari --app-name Bravest \
  --bundle-identifier io.github.wweverma1.bravest --macos-only --no-open
```

Open the generated Xcode project, build and run it, then enable Bravest in Safari > Settings > Extensions
(during development: Safari > Settings > Advanced > *Show features for web developers*, then Develop >
*Allow Unsigned Extensions*).

Known gaps: no offscreen documents (so no Gemini Nano and no Transformers.js), different service-worker lifetimes,
and stricter site-access prompts. Local AI works if Ollama allows `safari-web-extension://*`, which the setup scripts
already add. Distribution through the App Store requires an Apple Developer account.

## Developer guide

Requirements: Node.js 22+ and npm.

| Command | What it does |
|---|---|
| `npm ci` | Install the exact dependency versions |
| `npm run build` | Chromium build into `dist/` |
| `npm run build:firefox` | Firefox build into `dist-firefox/` |
| `npm run build:all` | Both builds |
| `npm run watch` | Rebuild the Chromium build on every change |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (vitest, jsdom, fake-indexeddb) |
| `npm run rules` | Validate and compile `rules/*.yaml` |
| `npm run eval` | Precision and recall of Layer 1 on the labelled corpus |
| `npm run package` | Zip `dist/` and `dist-firefox/` into `bravest-<target>-<version>.zip` |

Load `dist/` with *Load unpacked* as in [Install](#install-in-3-steps). Code layout:

```text
rules/            community lists (YAML)
scripts/          one-click local AI setup (Windows / macOS / Linux)
src/adapters/     Layer 0 site adapters
src/filters/      Layer 1 heuristics, rules, hashing, verdict cache
src/judges/       Layer 2 engines behind the SlopJudge interface
src/content/      scheduler, DOM treatment, in-page review
src/background/   service worker: settings, cache, routing, rule sync, menus
src/offscreen/    Chrome on-device AI host
src/popup/        Shield / Engine / Contribute
src/shared/       shared types and settings (the only cross-module contract)
tools/            build, rule compiler, eval, packaging
tests/            unit tests and labelled corpus
```

CI (`.github/workflows/ci.yml`) runs typecheck, tests, both builds, packaging, rule validation and script checks on
every push and pull request. `.github/workflows/publish-rules.yml` republishes `dist-rules/rules.json` whenever `rules/` changes on `main`.

## Contributing

The easiest and most valuable contribution is **better rules**. You don't need to write TypeScript.

### Rule files

All lists live in [`rules/`](rules). Each entry needs a reason; domains and accounts also need public evidence.

**`rules/domains.yaml`**: websites that mass-publish AI filler, scraped reprints or fabricated news.

```yaml
domains:
  - domain: example-content-farm.com
    reason: AI-generated news site documented publishing fabricated stories
    source: https://link-to-a-public-investigation.example
```

Matching is by suffix on a dot boundary (`example.com` also matches `news.example.com`, never `notexample.com`),
against both the item's own domain and the domain it links to.

**`rules/authors.yaml`**: channels and accounts that publish slop at scale.

```yaml
authors:
  - platform: youtube
    id: UCxxxxxxxxxxxxxxxxxxxxxx
    reason: faceless channel uploading AI-narrated stories several times a day
    source: https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx/videos
```

`platform` is one of `youtube`, `reddit`, `x`, `linkedin`, `medium`, `tiktok`, `instagram`, `facebook`, `threads`,
`bluesky`, `google`. `id` is the stable identifier: a YouTube channel id (`UC...`) or `@handle`, `u/name` or `r/sub` on
Reddit, `@handle` on X.

**`rules/patterns.yaml`**: text patterns, each adding a weight to the slop score.

```yaml
patterns:
  - { id: look-no-further, re: "\\blook no further\\b", weight: 0.16, code: template-opener, label: Generic AI template }
```

- `id`: unique, kebab-case. `re`: a JavaScript regular expression (in YAML double quotes, escape backslashes).
- `flags`: optional, a subset of `imu` (default `i`).
- `weight`: greater than 0 and at most 0.6. A single pattern should never decide alone; most are 0.06 to 0.3.
- `code`: one of `rule-pattern`, `template-opener`, `template-cadence`, `engagement-bait`, `low-density`, `ai-voiceover`.
- `label`: the short text shown in the stub (32 characters max).

### Regex safety rules (enforced by `npm run rules`)

Patterns run on every item of every page, so the compiler rejects anything that could be slow:

- At most 300 characters; no backreferences (`\1`, `\k<name>`).
- No nested unbounded quantifiers such as `(a+)+` or `(a|b)*` around groups that can repeat; at most 10 unbounded
  quantifiers and at most 2 `.*` / `.+` per pattern. Use bounded ranges like `[^.!?\n]{1,40}` instead.
- Every pattern must compile.

### Before you open a pull request

1. `npm run rules` passes (validation).
2. `npm run eval` shows no drop in precision. Add a labelled example of what you're catching to
   `tests/fixtures/corpus/dev.jsonl` (one JSON object per line: `text`, `label` `slop` or `clean`, `kind`, `domain`, `note`).
3. `npm test` passes if you changed code.
4. The pull request says *why*, with links.

**What we don't accept**: whole platforms (medium.com, substack.com, youtube.com...), sites or people listed for
their opinions or politics, unverified or guessed account ids, and patterns that catch ordinary human writing
("I think", "great question?" on its own). False positives are the cardinal sin.

Code contributions are welcome too: read [How it works](#how-it-works), keep shared types in
`src/shared/`, add tests, and run `npm run typecheck && npm test`.

## Maintainer guide: turning feedback into rules

Shared reviews arrive as issues labelled `community-feedback`, each with a JSON list of
`{domain, linkDomain, authorId, kind, reasonCode, confidence, signals, ruleIds, decision, hash}` items
(and `title` / `snippet` only if the user opted in).

**Triage, weekly or so:**

1. **Group by signal.** Many `decision: "not-slop"` entries carrying the same `ruleIds` mean a pattern is too broad:
   lower its `weight`, tighten its regex, or delete it. Many `decision: "slop"` entries with low `confidence` and the same
   `signals` suggest a weight can go up.
2. **Group by source.** The same `domain`/`linkDomain` or `authorId` marked slop by several *different* reporters is a
   candidate for `domains.yaml` / `authors.yaml`. Still require a public `source` before listing it. Never list from a
   single report.
3. **Watch for brigading.** Several reports against one account at the same time, from new GitHub accounts, are a red flag. Hashes
   let you spot duplicates of the same item.
4. **Make the change** in `rules/*.yaml`, add a corpus example when there's a snippet, run `npm run rules && npm run eval`,
   and open a PR that links the feedback issues (`Closes #123`).
5. **Merge.** `publish-rules.yml` compiles `dist-rules/rules.json` and commits it to `main`; every installed Bravest
   picks it up within about 6 hours.

A useful automation to add later: a scheduled GitHub Action that parses open `community-feedback` issues, aggregates
counts per `ruleId`, domain and author, and posts a weekly summary issue with suggested weight changes, so triage
becomes a 10-minute review.

Issue labels used by the templates: `false-positive`, `slop-domain`, `slop-channel`, `rules`, `community-feedback`, `bug`.

## Code of conduct

Bravest follows the [Contributor Covenant 2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/).
In short: be kind, assume good faith, criticise content rather than people, and remember that rules affect real
creators. No harassment, no doxxing, no brigading through the reporting tools. Report problems to the maintainer by opening an
issue, or privately through the contact on the maintainer's GitHub profile. Maintainers may remove content and block participants who break these rules.

## Store listing and submission checklist

Copy for the Chrome Web Store (and Edge Add-ons), kept here so it lives with the code.

**Name:** Bravest: Anti-Slop Shield

**Short description (125/132 characters):**
Hides low-signal AI slop on YouTube, Reddit, LinkedIn, X, Google and more. Local-first. No account, no tracking. Open source.

**Detailed description:**

> Brave blocks ads. Bravest blocks the slop.
>
> The web is filling up with mass-produced AI filler: template LinkedIn posts, copy-paste "great insights!" replies,
> faceless AI-voiced YouTube channels and content-farm articles. Bravest folds that content into a one-line bar so you
> can scroll past it, or click Show to read it anyway.
>
> • Works instantly on YouTube, Reddit, LinkedIn, X, Google Search and Medium, and on any site you enable
> • Non-destructive: Collapse, Dim or Hide, with Show and Not Slop on every item
> • Review everything hidden on a page and correct it in one place
> • Fast built-in rules first; optional on-device AI (Chrome built-in AI, Ollama, llama.cpp) for the hard cases
> • One-click local AI setup for Windows, macOS and Linux
> • Community rule lists, updated automatically
> • Private: no account, no analytics, no Bravest servers. Your content stays on your device unless you add your own AI key
> • Free and open source (MIT): github.com/wweverma1/bravest
>
> Bravest targets low-signal, templated content, not "anything made with AI". No tool can perfectly detect AI text;
> Bravest is cautious by default and every decision is one click to undo.

**Category:** Productivity (Tools if offered). **Language:** English.

**Single purpose:** Bravest identifies low-signal, mass-produced AI-generated content on web pages and
collapses, dims or hides it, with one-click controls to show it again.

**Permission justifications** (paste into the Privacy practices tab):

| Permission | Justification |
|---|---|
| storage | Saves the user's settings, counters, a local verdict cache (content hashes, no text) and the community rule list. |
| activeTab | Lets the user enable Bravest on the current tab from the popup without granting access to all sites. |
| scripting | Injects the content script into the current tab (activeTab) or, after the user opts in, into all sites. |
| offscreen | Hosts Chrome's on-device Prompt API (Gemini Nano) and an optional in-browser classifier, which cannot run in a service worker. |
| alarms | Schedules the 6-hourly check for updated community rules. |
| contextMenus | Adds "Pause Bravest on this site" and "Mark this page's domain as slop" to the right-click menu. |
| Host: localhost:11434, localhost:8080 (and 127.0.0.1) | Connects to the user's own local AI server (Ollama, llama.cpp) running on their computer. |
| Host: raw.githubusercontent.com/wweverma1/bravest/* | Downloads the public, open-source community rule list. No user data is sent. |
| Content scripts on youtube.com, reddit.com, linkedin.com, x.com/twitter.com, google.com/search, medium.com | Detects and collapses AI slop on these sites, the extension's core function. |
| Optional host permission <all_urls> | Requested only when the user presses "Protect all websites", to run on every site. |

**Remote code:** No. All JavaScript and WebAssembly is packaged in the extension. The optional Transformers.js
engine downloads model *weights* (data, not code) from Hugging Face.

**Data usage disclosures:**
- Collected data types: **none** are collected by the developer. Conservative option: tick *Website content*
  and explain it is processed locally and is only sent to an AI provider the user configures themselves (BYOK).
- Certify all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose;
  not used or transferred to determine creditworthiness or for lending.
- Privacy policy URL: `https://github.com/wweverma1/bravest#privacy-policy`

**Images:**
- Store icon 128x128: `public/assets/icon-128.png`
- Screenshots, 1280x800 PNG, up to 5:
  1. A LinkedIn feed with two posts collapsed into Bravest bars (`public/assets/screenshot-feed.png`)
  2. The popup Shield tab with live counters (`public/assets/screenshot-popup.png`)
  3. YouTube search results with AI-voiceover compilations collapsed (`public/assets/screenshot-youtube.png`)
  4. The "Review hidden" list with Slop / Not slop decisions (`public/assets/screenshot-review.png`)
  5. The Engine tab after the Windows one-click setup shows Ollama ready (`public/assets/screenshot-engine.png`)
- Small promo tile 440x280: `public/assets/promo-440x280.png`
- Marquee 1400x560: `public/assets/promo-1400x560.png`

**Submission checklist:**

- [ ] Bump `version` in `package.json` (the build copies it into the manifest).
- [ ] `npm ci && npm run typecheck && npm test && npm run eval`.
- [ ] `npm run build:all && npm run package` creates `bravest-chrome-<version>.zip` and `bravest-firefox-<version>.zip`.
- [ ] Load `dist/` unpacked in a clean profile: check YouTube, Reddit, LinkedIn, X, Google, Medium, the popup, the Not Slop
      and Show buttons, "Protect all websites", and that nothing errors in `chrome://extensions`.
- [ ] Repository is public, so the privacy policy link and rule updates work.
- [ ] Upload the Chrome zip, fill in the listing, permission justifications, data disclosures and privacy policy URL.
- [ ] Test account: none needed (no login).
- [ ] Attach the same zip to a GitHub Release (`v<version>`) so people can install it without the store.

**Microsoft Edge Add-ons:** the same Chrome zip works. Paste the same texts in Partner Center. Edge has no Gemini Nano,
and *Auto* falls back to the local engines or Layer 1.

**Firefox AMO:** upload `bravest-firefox-<version>.zip` plus a source zip (see [Firefox](#firefox-128-or-newer)).
Mark it as compatible with Firefox desktop 128+. AMO requires the data-collection declaration: none.

## License

[MIT](LICENSE) © 2026 Bravest contributors.

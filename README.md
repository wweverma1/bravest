<div align="center">

<img src="public/assets/logo.svg" alt="Bravest logo" width="96" height="96">

# Bravest

### Brave blocks ads. Bravest blocks the slop.

A free, open-source browser extension that quietly covers up AI slop: posts, videos and articles
mass-produced by AI to farm clicks. It works on YouTube, Reddit, LinkedIn, X, Google, Medium and any other
site you choose to protect. It runs on your own computer. No account, no tracking, no Bravest servers.

[![CI](https://github.com/wweverma1/bravest/actions/workflows/ci.yml/badge.svg)](https://github.com/wweverma1/bravest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-22C55E.svg)](LICENSE)
[![Sponsor](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-FF5C35?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/wweverma1)

<img src="public/assets/promo-1400x560.png" alt="The Bravest helmet scanning a feed and folding away junk posts" width="720">

</div>

---

## Contents

**For everyone**

1. [What Bravest does](#what-bravest-does)
2. [What counts as slop (and what doesn't)](#what-counts-as-slop-and-what-doesnt)
3. [Install in 3 steps](#install-in-3-steps)
4. [Optional: add a free AI helper](#optional-add-a-free-ai-helper)
5. [Using Bravest](#using-bravest)
6. [How Bravest gets smarter](#how-bravest-gets-smarter)
7. [Privacy policy](#privacy-policy)
8. [Accuracy and limitations](#accuracy-and-limitations)
9. [Troubleshooting](#troubleshooting)
10. [Support the project](#support-the-project)

**Technical reference**

11. [How it works](#how-it-works)
12. [AI engines](#ai-engines)
13. [Permissions explained](#permissions-explained)
14. [Local AI setup scripts: reference](#local-ai-setup-scripts-reference)
15. [Other browsers: Firefox and Safari](#other-browsers-firefox-and-safari)
16. [Developer guide](#developer-guide)
17. [Contributing](#contributing)
18. [Maintainer guide: turning feedback into rules](#maintainer-guide-turning-feedback-into-rules)
19. [Code of conduct](#code-of-conduct)
20. [Store listing and submission checklist](#store-listing-and-submission-checklist)
21. [License](#license)

---

## What Bravest does

The web is filling up with things churned out by AI just to grab attention: "In today's fast-paced
digital landscape..." posts, "Agree? 👇" bait, faceless YouTube channels with robot voices, and
copy-paste "Great insights, thanks for sharing!" replies.

Bravest spots that junk and **covers it**. The cover is exactly as tall as the post, so the page
doesn't jump around. On the cover you see one of two things:

- a little **screensaver**: tiny Bravest helmets fall and stack up like Tetris (now and then one hops
  over to another cover on the page), or
- a **short joke** about the junk.

<p align="center"><img src="screenshots/feed.png" alt="A feed where Bravest covered two junk posts, one with the helmet screensaver and one with a joke, and left two real posts alone" width="560"></p>

Every cover has a **Show** button. After you press it, a slim bar stays above the post with
**Hide again** and **Not slop**.

<p align="center"><img src="screenshots/shown.png" alt="A hidden post after pressing Show, with Hide again and Not slop buttons above it" width="560"></p>

- **Nothing is deleted.** Press **Show** to read it anyway.
- **You have the last word.** Press **Not slop** and Bravest won't hide that post again. (You can only
  say *Not slop* after you've seen the post.)
- **It works right away.** No sign-up, no key, nothing to set up.
- **It is private.** Bravest reads pages on your computer. There is no "us" to send anything to:
  Bravest has no servers.

## What counts as slop (and what doesn't)

**Slop** is content mass-produced by AI to farm attention, clicks or search traffic. That is the only
target.

These are **not** the target. If Bravest hides one of them, that is a bug:

- real posts that someone wrote with AI help
- em dashes (—), formal writing, or English as a second language
- real "Excited to announce..." news from real people
- low-effort posts written by a human (boring is not the same as slop)

## Install in 3 steps

Bravest works in **Chrome, Brave, Edge, Arc, Opera and Vivaldi** on Windows, macOS, Linux and ChromeOS.
Firefox and Safari: see [Other browsers](#other-browsers-firefox-and-safari).

> When Bravest is in the Chrome Web Store this becomes one "Add to Chrome" click.
> Until then, it takes about a minute:

1. **Download.** Open the [Releases page](https://github.com/wweverma1/bravest/releases), download
   `bravest-chrome-<version>.zip`, and unzip it (Windows: right-click > *Extract All*; Mac: double-click it).
   Put the unzipped folder somewhere it can stay, for example your Documents folder.
2. **Open your browser's extension page.** Type one of these in the address bar and press Enter:
   `chrome://extensions` (Chrome, Arc), `brave://extensions`, `edge://extensions`,
   `opera://extensions` or `vivaldi://extensions`. Turn on **Developer mode** (a switch, usually top right).
3. **Load Bravest.** Click **Load unpacked** and pick the unzipped folder (the one with
   `manifest.json` inside). Pin the Bravest helmet icon to your toolbar.

A welcome tab opens and shows you, in about 30 seconds, how Bravest works:

1. **Rules catch the obvious.** Already on. Free. Stays on your computer.
2. **An AI double-checks the unsure ones.** Optional. You can turn it on right there (see next section),
   or press *Skip — rules only is fine*.
3. **You have the last word.** Peek at anything, and press *Not slop* to teach Bravest.

<p align="center"><img src="screenshots/welcome.png" alt="The welcome tab, stage 2: turn on an AI helper with one button, or skip" width="640"></p>

That's it. Open YouTube, Reddit or LinkedIn and Bravest starts working. On any other site, open the
Bravest popup there and press **Protect this site**.

## Optional: add a free AI helper

Out of the box Bravest uses fast built-in rules. For the unsure cases it can ask a small AI. The
welcome tab (and *Settings > AI helper*) looks around your computer and offers the easiest option:

| What you have | What you do |
|---|---|
| **Chrome with built-in AI** | Press **Use Chrome's built-in AI**. Chrome downloads it once. Free, stays on your computer. |
| **Ollama, LM Studio or llama.cpp** already running | Bravest finds it by itself. Press the button to turn it on. |
| **A Mac** | Copy one line, paste it in Terminal, press Return. Bravest notices when it's ready. |
| **A Windows PC** | Download the setup file and double-click it. |
| **Linux** | Copy one line and paste it in a terminal. |
| **You'd rather use the cloud** | Press **Sign in with OpenRouter**. No key to copy. A safe spending limit of $0.50 a day is set for you; change it anytime. Posts you send there leave your computer. |

The local setup installs a free AI app ([Ollama](https://ollama.com)), downloads a small model that suits
your computer (about 1 to 3 GB, once), connects it to Bravest and tests it. When the window says
**READY**, you're done.

**It keeps working after you restart your computer.** The setup makes sure the AI app comes back and
still lets Bravest in:

- **Windows:** Ollama starts when you sign in, and the setting that lets Bravest talk to it
  (`OLLAMA_ORIGINS`) is saved for your user account.
- **Mac:** a small login helper sets `OLLAMA_ORIGINS` and restarts Ollama if it refuses Bravest.
- **Linux:** a setting for the system Ollama service, or a user service that starts Ollama when you log in.

You can undo everything later (see [uninstall](#uninstall)).

### Windows

1. Download [`Bravest-LocalAI-Setup.bat`](https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/Bravest-LocalAI-Setup.bat)
   (right-click the link > *Save link as*).
2. Double-click it. If Windows shows "Windows protected your PC", click **More info > Run anyway**
   (the file is a short, readable script; it is unsigned because Bravest is a free project).
3. Read the plan it prints, press **Enter**, and wait for the green **READY** box.

Prefer PowerShell? Paste this into a PowerShell window:

```powershell
irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex
```

### macOS

Open **Terminal** (press Cmd+Space, type *Terminal*, press Enter), paste this line and press Return:

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash
```

### Linux

```bash
curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash
```

It asks for your password only to install Ollama and to save one setting for the Ollama service, and it
tells you before it does.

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

### The popup: one calm screen

<p align="center"><img src="screenshots/popup.png" alt="The Bravest popup in the light Vellum theme" width="280">&nbsp;&nbsp;<img src="screenshots/popup-dark.png" alt="The Bravest popup in the dark Spartan theme" width="280"></p>

Click the Bravest helmet in your toolbar. You see, from top to bottom:

- **A big number: "kept out today".** How much junk Bravest kept out today. (When there is none, it says
  *All clear on this page*.)
- **"On for *site*"**, a switch. Tap it to pause Bravest on this site. Underneath it says how much it
  looked at, like *Checked 48 posts here*.
- **The AI line.** One of:
  - **Basic shield**: rules only. A button next to it offers to add the AI helper.
  - **AI helper is on**.
  - **Last checked**: the last post the AI read. How long it took is on the right (like *1.2s*), and the
    start of the post is below.
- **Review what was hidden**, with a count. Opens a list of everything hidden on this page.
- **Settings**, top right.

On a site Bravest doesn't cover yet, the switch is replaced by a **Protect this site** button.

### Settings

Everything else lives on the Settings page (popup > **Settings**):

<p align="center"><img src="screenshots/settings.png" alt="The Settings page open on Your impact" width="640"></p>

| Section | What's there |
|---|---|
| **Your impact** | Total junk kept out, where it came from, badges, and **Check 5 random catches** to see if Bravest got it right |
| **How strict** | *What should Bravest do with junk?* **Fold it** (default), **Dim it** or **Hide it**. *How picky?* **Relaxed**, **Balanced** (default) or **Strict**. Plus **Fold Google's AI answers too** |
| **AI helper** | Which AI is double-checking, one-click setup, and *Other options*: other helpers, rules only, your own key, and **Tell the AI what you like** in plain words |
| **Look & feel** | *Day or night*: **Vellum** (warm light) or **Spartan** (dark). *What covers the junk*: **Mix** (default), **Screensaver** or **Jokes** |
| **Help everyone** | **Report a bug** (opens a filled-in GitHub issue for you to check and send), the **Shared rules** version with an on/off switch for updates, and **Star** and **Sponsor** |
| **Privacy** | What stays on your device |

What the three treatments look like:

| Treatment | What you see |
|---|---|
| **Fold it** | A cover as tall as the post, with a screensaver or a joke and a **Show** button |
| **Dim it** | The post stays but is faded, with a small **Show** button |
| **Hide it** | The post disappears. A thin line marks the spot; point at it to see **Show** |

If a whole page or video looks made by AI, Bravest shows a small note at the top of the page instead.

### On the page itself

- Every cover has **Show**. After Show you get **Hide again** and **Not slop**.
- A small **"N hidden"** button sits in the corner of the page. Click it to **review everything hidden on
  this page** in one list: peek at each item, mark it **Correct ✓** or **Not slop**, or **Reveal all**.
  The **×** next to it hides the button for this page.
- Right-click a page for **Pause Bravest on this site** or **Bravest: mark this page's domain as slop**.

## How Bravest gets smarter

**1. On your computer, from your clicks.** Every **Not slop** you press is remembered, so that post is not
hidden again. Bravest also keeps simple tallies of which of its clues you agree with, and slowly trusts
the ones that keep being wrong less. This never leaves your device.

**2. For everyone, from shared rules.** The rule lists live in this repository. People report mistakes and
suggest junk sites through GitHub issues; maintainers turn good reports into rule changes; every Bravest
picks up the new rules by itself.

```mermaid
flowchart LR
  A["You spot a mistake<br/>or a junk site"] --> B["Open a GitHub issue<br/>(you read it before sending)"]
  B --> C["Maintainers turn it<br/>into a rules/ change"]
  C --> D["Rules published<br/>to dist-rules/"]
  D --> E["Every Bravest checks<br/>for new rules"]
  E --> A
```

- **Rules update by themselves.** Bravest checks when the browser starts, when it is installed or updated,
  and then every 6 hours. It downloads two small public files: the rule list (`rules.json`) and the
  jokes (`quips.json`). It only downloads them if they changed, never goes back to an older rule list,
  and throws away a list that fails its safety checks.
- Turn it off any time: *Settings > Help everyone > Shared rules* (the switch labelled
  **Get new rules every day**). Bravest then keeps the rules it shipped with.
- Privacy: the check fetches public files from GitHub. It sends no identifiers, no history, nothing about you.
- Note for the maintainer: automatic updates only work while this repository is **public**, because
  extensions download the files anonymously from `raw.githubusercontent.com`.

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
| Your settings (treatment, pickiness, AI helper, paused sites, theme, your note to the AI) | Extension storage | Until you change them or remove Bravest |
| Your own AI key, if you add one (or the OpenRouter key from signing in) | Extension storage on this device only | Until you delete it or remove Bravest |
| Daily spending on your own key, if you use one | Extension storage | Until you remove Bravest |
| Verdict cache: a one-way hash of each item plus the verdict (slop or not, score, reason). **No text.** | IndexedDB | AI verdicts 30 days; your own "Not slop" choices are kept |
| Counters and impact history (how much was kept out, per day and per site) and local tallies of which clues you agreed with | Extension storage | Daily history 90 days; the rest until you remove Bravest |
| Account ids that keep posting junk, with a score that fades over time | Extension storage | Up to 5,000 accounts, until you remove Bravest |
| "Check 5 random catches" pool: domain, title and up to 200 characters of recently hidden items | Extension storage | The latest 300 items, until you remove Bravest |
| "Review what was hidden" list for open tabs: domain, title and up to 200 characters of each hidden item | Session storage (memory) | Erased when you close the browser |
| The latest shared rule list and jokes | Extension storage | Replaced when newer ones arrive |

**To delete everything**, remove the extension (right-click the icon > *Remove*). If you used the local
AI helper, run it again with the uninstall option (see [uninstall](#uninstall)).

### Network requests Bravest can make

| When | To | What is sent |
|---|---|---|
| Browser start, install/update, every 6 hours (if *Shared rules* updates are on, the default) | `raw.githubusercontent.com` (GitHub) | A plain download of two public files. No identifiers or cookies. Like any website, GitHub sees your IP address and browser version. |
| Only if you use a local AI (Ollama, LM Studio, llama.cpp) | `localhost` (your own computer) | Item text, to your own computer only |
| Only if you use Chrome built-in AI | Nowhere: runs inside Chrome | Chrome itself may download its on-device model from Google |
| Only if the experimental Transformers.js engine is turned on (not offered in Settings) | `huggingface.co` | A one-time download of the open model files. Content is then analysed locally. |
| Only if you **Sign in with OpenRouter** or add **your own key** | `openrouter.ai`, or the AI service address **you** typed (for example Groq or DeepInfra) | The text of posts the rules find suspicious (and, for image-capable models, a small downscaled thumbnail). The browser asks your permission for that address first. Content from private sites (webmail, chat, docs and similar) is **never** sent, and neither is anything you type into forms or private messages. That service's own privacy policy applies. |
| Only with an image-capable AI | The site's own image server (for example `i.ytimg.com`) | Bravest fetches a thumbnail the page already shows, without cookies or referrer, to shrink it for the model |
| Only when you press **Create GitHub issue** | `github.com`, in a new tab | Nothing is sent automatically. GitHub opens with a filled-in issue (your description, browser, system, Bravest version and settings) that you can read and edit. It is submitted only if you press *Submit*, under your own GitHub account, as a public issue. |

Bravest never sells data, never shows ads, never uses data for credit or lending decisions, and never
lets humans read your data. **Chrome Web Store Limited Use:** the use of information received from
Google APIs and browser extension APIs will adhere to the Chrome Web Store User Data Policy, including
the Limited Use requirements. Bravest uses page content solely to provide its single purpose, hiding
low-signal AI-generated content, and does not transfer it except to an AI service you explicitly configure.

The local AI helper scripts only change the things they list on screen: they install Ollama or llama.cpp,
download a model, add browser extensions to Ollama's allowed origins (`OLLAMA_ORIGINS`) and make that
survive a restart. They send nothing about you anywhere.

Bravest is not directed at children and collects no personal information from anyone. If this policy
changes, the change will be visible in this file's history. Questions: [open an issue](https://github.com/wweverma1/bravest/issues).

## Accuracy and limitations

Please read this. It matters.

- **No tool can reliably tell whether a text was written by AI.** Research keeps finding that AI-text
  detectors are unreliable, easy to fool, and biased against non-native writers. Bravest does not claim
  to be an AI detector.
- **Bravest targets slop, not AI use.** It looks for mass-produced patterns: boilerplate openers,
  engagement bait, robotic listicle rhythm, pasted chatbot replies ("Certainly! Here's a post..."),
  known content-farm sites, platform "Made with AI" labels, and channels that pump out AI-voiced videos.
  See [What counts as slop](#what-counts-as-slop-and-what-doesnt).
- **The AI helper only reads posts the rules find suspicious.** On **Strict**, if your AI is a free one
  on your own computer (not a paid key, and not Transformers.js), it also reads all the other posts, and
  hides one of those only if it is at least 90% sure.
- **Robot-voice clues alone never hide a video.** They only ask the AI to take a look.
- **Its scores are guesses, not facts.** A score of 72% means "this looks a lot like mass-produced
  filler", not "a machine wrote this".
- **It is careful on purpose.** Short comments, non-Latin scripts, code and quotes are skipped rather than
  guessed. The default treatment only covers posts, so a mistake costs you one click.
- **Mistakes are bugs.** Please press **Not slop**, and tell us with *Settings > Help everyone >
  Report a bug*.

**Measured results.** We checked Bravest on 739 labelled practice posts, using the local `qwen3:4b`
model. This is a measurement we use while building, not a blind test, so real life may differ.

| Setting | Junk caught | Real posts wrongly hidden |
|---|---|---|
| Balanced (default) | about 35% | about 0.7% (3 of 402, all jokes written to sound like ChatGPT) |
| Strict | about 60% | about 2% (8 of 402) |

**Still hard for Bravest:**

- made-up "Am I the jerk?" style stories (AITA)
- image bait with a short caption
- fake disaster or breaking-news posts
- anything that only shows in an image, video or audio. Bravest reads text and titles only.

## Troubleshooting

| Problem | Fix |
|---|---|
| The popup says *Basic shield* | That's normal and works well. For extra accuracy, press the button next to it, or run the [local AI helper](#optional-add-a-free-ai-helper). |
| The helper says *NOT READY* | Read the lines under it: each failure prints what to do. Running it again is always safe. |
| *Ollama is refusing browser extensions* | Quit Ollama completely (Windows: right-click the llama icon in the taskbar tray > Quit; Mac: menu bar llama > Quit), then run the helper again. |
| LM Studio is running but blocks browser extensions | In LM Studio: Developer tab > Settings > turn on **Enable CORS**. |
| The AI stopped after a restart (Linux without a desktop session) | The helper warns about this. Run `ollama serve`, or run the helper again. |
| Bravest doesn't work on a site | Open the popup on that site and press **Protect this site**, or check the switch isn't paused. |
| Something good was hidden | Press **Show**, then **Not slop**. If it keeps happening on a site, pause Bravest there and [tell us](https://github.com/wweverma1/bravest/issues/new?template=bug.yml). |
| llama.cpp: *Another program is already using port 8080* | Close the other program, or use the default Ollama engine. |

## Support the project

Bravest is free and has no ads, trackers or paid tier. If it saves you time, you can support its development
through **[GitHub Sponsors](https://github.com/sponsors/wweverma1)**.

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-wweverma1-FF5C35?logo=githubsponsors&logoColor=white&style=for-the-badge)](https://github.com/sponsors/wweverma1)

Starring the repository and reporting mistakes help just as much.

---

# Technical reference

## How it works

Bravest is a funnel. Cheap checks run on everything; the AI runs only on the few items that are
suspicious (plus, on Strict with a free local AI, a careful second pass over the rest).

```mermaid
flowchart TD
  P["Page content"] --> L0["Layer 0: site adapters<br/>YouTube, Reddit, LinkedIn, X, Google, Medium + generic<br/>find posts, comments, videos, results"]
  L0 --> C{"Seen before?<br/>(verdict cache, by content hash)"}
  C -- yes --> T["Apply treatment<br/>fold / dim / hide"]
  C -- no --> L1["Layer 1: rules + heuristics (no network)<br/>shared domain / channel / pattern / template lists,<br/>template openers, engagement bait, cadence,<br/>pasted chatbot output, 'Made with AI' labels, AI-voiceover clues"]
  L1 -- "decisive or score above the slop threshold" --> T
  L1 -- "uncertain band" --> L2["Layer 2: AI judge<br/>Chrome Nano / llama.cpp / Ollama / LM Studio / your key"]
  L1 -- "below the uncertain threshold" --> SW{"Strict + free local AI?"}
  SW -- no --> OK["Leave it alone"]
  SW -- yes --> L2S["Layer 2 sweep<br/>hide only if at least 90% sure"]
  L2 --> T
  L2S --> T
  L2 -- "no engine available" --> OK
```

- **Thresholds** (`SENSITIVITY_THRESHOLD` in `src/shared/types.ts`). In the UI, *Relaxed* is the code value `chill`.

  | Setting | Acts on its own when the score is at least | Asks the AI from |
  |---|---|---|
  | **Relaxed** (`chill`) | 85% | 60% |
  | **Balanced** (default) | 70% | 45% |
  | **Strict** | 55% | 30% |

- **Strict sweep.** `wantsSweep` (`src/content/scheduler.ts`) sends items below the uncertain band to the AI
  only on Strict, and never items the rules deliberately skipped. `canSweep` (`src/background/queue.ts`) allows
  it only for non-remote judges other than Transformers.js, and `gateSweep` drops any sweep verdict under
  `SWEEP_MIN_CONFIDENCE` (0.9). Sweep batches queue behind normal ones.
- **Robot-voice cap.** When the only evidence is `ai-voiceover`, the score is capped at `VIDEO_ALONE_CEILING`
  (0.54), just under Strict's 0.55, so those videos can only reach the AI, never be hidden by rules alone.
- **Layer 0** (`src/adapters/`) uses semantic markup (`article`, `role="feed"`, `ytd-rich-item-renderer` and similar),
  never hashed CSS class names. `MutationObserver` handles infinite scroll; `IntersectionObserver` means off-screen
  items cost nothing.
- **Layer 1** (`src/filters/`) is synchronous and deterministic. Shared lists live in `rules/*.yaml`, compiled and
  validated into JSON at build time and refreshed from GitHub every 6 hours.
- **Layer 2** (`src/judges/`) sits behind one interface, `SlopJudge`. Page text is treated as untrusted data: it is
  wrapped in delimiters, the model is told to ignore instructions inside it, and only strict JSON
  `{isSlop, confidence, reasonCode, shortLabel}` is accepted. Anything malformed counts as "no verdict".
- **Treatment** (`src/content/treatment.ts`, `src/content/stack.ts`) renders every cover inside a shadow root so site
  CSS can't break it, and matches the page's light or dark theme. In Fold mode the cover takes the post's height
  and margins (capped at 1600 px). The screensaver drops up to 13 helmets that stack on the floor; every few
  seconds one helmet hops between screensavers that are on screen. In *Mix*, about one cover in four shows a joke.
- **In-page review** (`src/content/review.ts`) is the "N hidden" button and its review panel.

Module contracts (types every module builds against) live in `src/shared/types.ts`; runtime contexts are the
content script (adapters, scheduling, treatment, in-page review), the service worker (settings, verdict cache,
judge routing, batching, rule sync, menus), the Chrome-only offscreen document (on-device AI), the popup, the
Settings page (`src/dashboard/`) and the first-run onboarding (`src/onboarding/`).

## AI engines

| Engine | Where it runs | Setup | Privacy | Notes |
|---|---|---|---|---|
| **Rules only** ("Basic shield") | In the extension | None | Nothing leaves the browser | Always on; the fallback for everything |
| **Chrome built-in AI** (Gemini Nano, Prompt API) | On device, inside Chrome | One click; Chrome downloads the model when supported | Nothing leaves the device | Chrome desktop only; first in *Automatic* |
| **llama.cpp** (`llama-server`) | Your computer, `localhost:8080` | [helper script](#local-ai-setup-scripts-reference) with the `llamacpp` option, or your own server | Nothing leaves the device | Fastest on GPUs, for power users |
| **Ollama** | Your computer, `localhost:11434` | [one-click helper](#optional-add-a-free-ai-helper) | Nothing leaves the device | Recommended for most people |
| **LM Studio** | Your computer, `localhost:1234` | Install LM Studio, load a model, turn on *Enable CORS* | Nothing leaves the device | Detected automatically |
| **Transformers.js** (experimental) | In the browser (WebAssembly) | Not offered in Settings; the model downloads once from Hugging Face when turned on | Content stays on the device | Chromium only; a small AI-text classifier, less reliable on its own; never used for the Strict sweep |
| **OpenRouter sign-in** / **your own key** (OpenAI-compatible) | The provider you choose | *Sign in with OpenRouter*, or address + key + model under *Other options* | **Content goes to that provider.** Private sites are never sent. Key stays on your device | Never chosen automatically. Optional prices and a daily limit; at the limit Bravest falls back to rules until tomorrow. Never used for the Strict sweep |

*Automatic* tries, in order: Chrome built-in AI, llama.cpp, Ollama, LM Studio, Transformers.js, then rules only.

You can also give the AI a plain-words note (*Settings > AI helper > Other options > Tell the AI what you like*,
up to 1,000 characters). The built-in safety rules and answer format stay the same.

## Permissions explained

| Permission | Why Bravest needs it |
|---|---|
| `storage` | Save your settings, counters, verdict cache and the rule list on your device |
| `activeTab` | Run Bravest on the current tab when you ask (popup) without access to all sites |
| `scripting` | Inject the Bravest content script on sites you protect |
| `offscreen` (Chrome) | Run on-device AI (Gemini Nano, Transformers.js) in a hidden extension page, because service workers can't |
| `alarms` | Check for rule and joke updates every 6 hours |
| `contextMenus` | The right-click *Pause Bravest on this site* and *mark this page's domain as slop* items |
| `identity` | The *Sign in with OpenRouter* window, which returns a key without you copying it |
| Host: `localhost` / `127.0.0.1` ports `11434`, `8080` and `1234` | Talk to Ollama, llama.cpp and LM Studio running on your own computer |
| Host: `raw.githubusercontent.com/wweverma1/bravest/*` | Download the public shared rule list and jokes |
| Content scripts on YouTube, Reddit, LinkedIn, X, Google Search, Medium | Work on those sites out of the box |
| Optional: site access | Requested only for the one site where you press *Protect this site*. You can revoke it any time |
| Optional, at runtime: your AI provider's address | Requested when you sign in with OpenRouter or save your own key, for that address only |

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
- **Surviving a restart**:
  - Windows: `OLLAMA_ORIGINS` is saved as a user environment variable, then the Ollama app is restarted. The
    Ollama app itself starts at sign-in.
  - macOS: `launchctl setenv`, plus a login item (`~/Library/LaunchAgents/io.github.wweverma1.bravest.ollama-origins.plist`)
    that re-applies it after a reboot, waits for Ollama, and restarts Ollama if it is not running or refuses
    extensions (HTTP 403).
  - Linux with the system `ollama.service`: a systemd drop-in `/etc/systemd/system/ollama.service.d/zz-bravest.conf`
    (named to load last, so it merges with and wins over your own overrides). Without it: a systemd *user*
    service that runs `ollama serve` with the right origins and starts at login. Without any systemd:
    `~/.config/bravest/ollama.env` loaded from `~/.profile`, and the script warns that Ollama won't start by
    itself after a reboot.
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
3. In `about:addons` > Bravest > *Permissions*, allow site access where you want Bravest.
   Firefox treats host permissions as opt-in, so you may also need to allow `localhost` there for local AI.

Differences: Firefox has no offscreen documents and no Gemini Nano, so Chrome built-in AI and Transformers.js are
unavailable; rules, Ollama, LM Studio, llama.cpp and your own key all work. Add-on id: `bravest@wweverma1.github.io`.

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
| `npm run typecheck` | Compile the rules, then TypeScript check |
| `npm test` | Unit tests (vitest, jsdom, fake-indexeddb); compiles the rules first |
| `npm run rules` | Validate and compile `rules/*.yaml` and `quips/quips.yaml` |
| `npm run eval` | Precision and recall of the rules (Layer 1) on the labelled corpus in `tests/fixtures/corpus` |
| `npm run e2e` | Browser end-to-end checks (playwright-core) |
| `npm run package` | Zip `dist/` and `dist-firefox/` into `bravest-<target>-<version>.zip` |

Load `dist/` with *Load unpacked* as in [Install](#install-in-3-steps). Code layout:

```text
rules/            shared lists (YAML): domains, authors, patterns, templates
quips/            the jokes shown on covers (YAML)
scripts/          one-click local AI setup (Windows / macOS / Linux)
src/adapters/     Layer 0 site adapters
src/filters/      Layer 1 heuristics, rules, hashing, verdict cache
src/judges/       Layer 2 engines behind the SlopJudge interface, provider detection
src/content/      scheduler, covers and screensaver (treatment, stack), in-page review
src/background/   service worker: settings, cache, routing, queue, rule and joke sync, menus, OpenRouter sign-in
src/offscreen/    Chrome on-device AI host
src/popup/        the one-screen popup
src/dashboard/    the Settings page
src/onboarding/   first-run welcome and AI setup
src/ui/           shared helmet, counter and provider helpers
src/shared/       shared types and settings (the only cross-module contract)
tools/            build, rule and joke compilers, eval, e2e, packaging
tests/            unit tests and labelled corpus
```

CI (`.github/workflows/ci.yml`) runs typecheck, tests, both builds, packaging, rule validation and script checks on
every push and pull request. `.github/workflows/publish-rules.yml` republishes `dist-rules/rules.json` and
`dist-rules/quips.json` whenever `rules/` or `quips/` changes on `main`.

## Contributing

The easiest and most valuable contribution is **better rules**. You don't need to write TypeScript.

To report a problem instead, use *Settings > Help everyone > Report a bug* (it fills in the
[bug template](https://github.com/wweverma1/bravest/issues/new?template=bug.yml) for you). There are also issue
templates for a [wrongly hidden post](https://github.com/wweverma1/bravest/issues/new?template=false-positive.yml),
a [slop site](https://github.com/wweverma1/bravest/issues/new?template=slop-domain.yml) and a
[slop channel or account](https://github.com/wweverma1/bravest/issues/new?template=slop-channel.yml).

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
- `weight`: greater than 0 and at most 0.5. A single pattern should never decide alone; most are 0.06 to 0.3.
- `code`: one of `rule-pattern`, `template-opener`, `template-cadence`, `engagement-bait`, `low-density`,
  `ai-voiceover`, `paste-artifact`.
- `label`: the short text shown on the cover (32 characters max).

**`rules/templates.yaml`**: fingerprints (simhash) of known copy-paste post templates, each with a maximum
distance and a label (at most 500 entries).

### Regex safety rules (enforced by `npm run rules`)

Patterns run on every item of every page, so the compiler rejects anything that could be slow:

- At most 300 characters; no backreferences (`\1`, `\k<name>`).
- No nested unbounded quantifiers such as `(a+)+` or `(a|b)*` around groups that can repeat; no adjacent repeats of
  the same token such as `\s*\s*`; at most 6 unbounded quantifiers and at most 2 `.*` / `.+` per pattern.
  A range above `{0,50}` counts as unbounded. Use bounded ranges like `[^.!?\n]{1,40}` instead.
- Every pattern must compile, and must stay fast on long, adversarial test strings.

### Before you open a pull request

1. `npm run rules` passes (validation).
2. `npm run eval` shows no drop in precision. Add a labelled example of what you're catching to
   `tests/fixtures/corpus/dev.jsonl` (one JSON object per line: `text`, `label` `slop` or `clean`, `kind`, `domain`, `note`).
3. `npm test` passes if you changed code.
4. The pull request says *why*, with links.

**What we don't accept**: whole platforms (medium.com, substack.com, youtube.com...), sites or people listed for
their opinions or politics, unverified or guessed account ids, and patterns that catch ordinary human writing
("I think", "great question?" on its own, em dashes, formal English). False positives are the cardinal sin.

Code contributions are welcome too: read [How it works](#how-it-works), keep shared types in
`src/shared/`, add tests, and run `npm run typecheck && npm test`.

## Maintainer guide: turning feedback into rules

Feedback arrives as GitHub issues from the templates in `.github/ISSUE_TEMPLATE`: bug reports from the Settings
page (`bug`), wrongly hidden posts (`false-positive`), slop sites (`slop-domain`) and slop channels or accounts
(`slop-channel`). The `feedback-batch` template (label `community-feedback`) accepts a JSON list of
`{domain, linkDomain, authorId, kind, reasonCode, confidence, signals, ruleIds, decision, hash}` items, but the
extension no longer opens it by itself.

**Triage, weekly or so:**

1. **Group by signal.** Several wrongly hidden posts that hit the same pattern mean it is too broad: lower its
   `weight`, tighten its regex, or delete it.
2. **Group by source.** The same domain or account reported by several *different* people is a candidate for
   `domains.yaml` / `authors.yaml`. Still require a public `source` before listing it. Never list from a single report.
3. **Watch for brigading.** Several reports against one account at the same time, from new GitHub accounts, are a red flag.
4. **Make the change** in `rules/*.yaml`, add a corpus example, run `npm run rules && npm run eval`,
   and open a PR that links the issues (`Closes #123`).
5. **Merge.** `publish-rules.yml` compiles `dist-rules/rules.json` and commits it to `main`; every installed Bravest
   picks it up within about 6 hours.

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
> The web is filling up with content mass-produced by AI to farm clicks: template LinkedIn posts, copy-paste
> "great insights!" replies, faceless AI-voiced YouTube channels and content-farm articles. Bravest covers that
> content with a calm little screensaver or a joke, so you can scroll past it, or press Show to read it anyway.
>
> • Works instantly on YouTube, Reddit, LinkedIn, X, Google Search and Medium, and on any site you protect
> • Non-destructive: Fold, Dim or Hide, with Show, Hide again and Not slop
> • Review everything hidden on a page and correct it in one place
> • Fast built-in rules first; an optional AI helper (Chrome built-in AI, Ollama, LM Studio, llama.cpp) for the unsure cases
> • One-click local AI setup for Windows, macOS and Linux
> • Shared rule lists, updated automatically
> • Private: no account, no analytics, no Bravest servers. Your content stays on your device unless you choose a cloud AI
> • Free and open source (MIT): github.com/wweverma1/bravest
>
> Bravest targets mass-produced slop, not "anything made with AI". No tool can perfectly detect AI text;
> Bravest is cautious by default and every decision is one click to undo.

**Category:** Productivity (Tools if offered). **Language:** English.

**Single purpose:** Bravest identifies low-signal, mass-produced AI-generated content on web pages and
covers, dims or hides it, with one-click controls to show it again.

**Permission justifications** (paste into the Privacy practices tab):

| Permission | Justification |
|---|---|
| storage | Saves the user's settings, counters, a local verdict cache (content hashes, no text) and the shared rule list. |
| activeTab | Lets the user enable Bravest on the current tab from the popup without granting access to all sites. |
| scripting | Injects the content script into a site after the user presses "Protect this site". |
| offscreen | Hosts Chrome's on-device Prompt API (Gemini Nano) and an optional in-browser classifier, which cannot run in a service worker. |
| alarms | Schedules the 6-hourly check for updated shared rules and jokes. |
| contextMenus | Adds "Pause Bravest on this site" and "Mark this page's domain as slop" to the right-click menu. |
| identity | Runs the optional "Sign in with OpenRouter" flow so the user doesn't have to copy an API key. |
| Host: localhost / 127.0.0.1 ports 11434, 8080, 1234 | Connects to the user's own local AI server (Ollama, llama.cpp, LM Studio) running on their computer. |
| Host: raw.githubusercontent.com/wweverma1/bravest/* | Downloads the public, open-source shared rule list and jokes. No user data is sent. |
| Content scripts on youtube.com, reddit.com, linkedin.com, x.com/twitter.com, google.com/search, medium.com | Detects and covers AI slop on these sites, the extension's core function. |
| Optional host permission <all_urls> | Requested one site at a time, only when the user presses "Protect this site". |

**Remote code:** No. All JavaScript and WebAssembly is packaged in the extension. The optional Transformers.js
engine downloads model *weights* (data, not code) from Hugging Face.

**Data usage disclosures:**
- Collected data types: **none** are collected by the developer. Conservative option: tick *Website content*
  and explain it is processed locally and is only sent to an AI provider the user configures themselves.
- Certify all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose;
  not used or transferred to determine creditworthiness or for lending.
- Privacy policy URL: `https://github.com/wweverma1/bravest#privacy-policy`

**Images:**
- Store icon 128x128: `public/assets/icon-128.png`
- Small promo tile 440x280: `public/assets/promo-440x280.png`
- Marquee 1400x560: `public/assets/promo-1400x560.png`
- Screenshots, 1280x800 PNG, up to 5: start from the images in `screenshots/` (feed, popup, Settings,
  welcome). The store wants exactly 1280x800, so place them on a 1280x800 canvas first.

**Submission checklist:**

- [ ] Bump `version` in `package.json` (the build copies it into the manifest).
- [ ] `npm ci && npm run typecheck && npm test && npm run eval`.
- [ ] `npm run build:all && npm run package` creates `bravest-chrome-<version>.zip` and `bravest-firefox-<version>.zip`.
- [ ] Load `dist/` unpacked in a clean profile: check YouTube, Reddit, LinkedIn, X, Google, Medium, the popup, the
      Settings page, the onboarding, Show / Hide again / Not slop, "Protect this site", and that nothing errors in
      `chrome://extensions`.
- [ ] Repository is public, so the privacy policy link and rule updates work.
- [ ] Make the 1280x800 store screenshots and upload the Chrome zip; fill in the listing, permission justifications, data
      disclosures and privacy policy URL.
- [ ] Test account: none needed (no login).
- [ ] Attach the same zip to a GitHub Release (`v<version>`) so people can install it without the store.

**Microsoft Edge Add-ons:** the same Chrome zip works. Paste the same texts in Partner Center. Edge has no Gemini Nano,
and *Automatic* falls back to the local engines or rules only.

**Firefox AMO:** upload `bravest-firefox-<version>.zip` plus a source zip (see [Firefox](#firefox-128-or-newer)).
Mark it as compatible with Firefox desktop 128+. AMO requires the data-collection declaration: none.

## License

[MIT](LICENSE) © 2026 Bravest contributors.

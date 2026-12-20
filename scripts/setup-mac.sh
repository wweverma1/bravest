#!/usr/bin/env bash
set -euo pipefail

BRAVEST_ORIGINS="chrome-extension://*,moz-extension://*,safari-web-extension://*"
OLLAMA_URL="http://127.0.0.1:11434"
LLAMA_PORT=8080
LLAMA_URL="http://127.0.0.1:${LLAMA_PORT}"
STATE_DIR="${HOME}/Library/Application Support/Bravest"
LOG_DIR="${HOME}/Library/Logs/Bravest"
AGENTS_DIR="${HOME}/Library/LaunchAgents"
ORIGINS_AGENT_LABEL="io.github.wweverma1.bravest.ollama-origins"
LLAMA_AGENT_LABEL="io.github.wweverma1.bravest.llama-server"
DEFAULT_EXTENSION_MODEL="qwen3:1.7b"
FAKE_EXTENSION_ORIGIN="chrome-extension://bravestbravestbravestbravestbrav"

RUNTIME="${BRAVEST_RUNTIME:-}"
MODEL="${BRAVEST_MODEL:-}"
VISION=0
ASSUME_YES=0
DRY_RUN=0
UNINSTALL=0
REMOVE_MODEL=0
AUTOSTART=1
STEP=0

is_truthy() { case "${1:-}" in 1|true|TRUE|yes|YES|y|on) return 0 ;; *) return 1 ;; esac; }
is_truthy "${BRAVEST_VISION:-}" && VISION=1
is_truthy "${BRAVEST_YES:-}" && ASSUME_YES=1
is_truthy "${BRAVEST_DRYRUN:-}" && DRY_RUN=1
is_truthy "${BRAVEST_UNINSTALL:-}" && UNINSTALL=1
is_truthy "${BRAVEST_REMOVE_MODEL:-}" && REMOVE_MODEL=1

if [ -t 1 ]; then
  C_CYAN=$'\033[36m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RED=$'\033[31m'; C_GRAY=$'\033[90m'; C_ORANGE=$'\033[38;5;208m'; C_BOLD=$'\033[1m'; C_OFF=$'\033[0m'
else
  C_CYAN=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_GRAY=""; C_ORANGE=""; C_BOLD=""; C_OFF=""
fi

say_step() { STEP=$((STEP + 1)); printf '\n%s[%s] %s%s\n' "$C_CYAN" "$STEP" "$1" "$C_OFF"; }
say_ok()   { printf '    %s\xe2\x9c\x93 %s%s\n' "$C_GREEN" "$1" "$C_OFF"; }
say_info() { printf '    %s%s%s\n' "$C_GRAY" "$1" "$C_OFF"; }
say_warn() { printf '    %s! %s%s\n' "$C_YELLOW" "$1" "$C_OFF"; }
say_bad()  { printf '    %sx %s%s\n' "$C_RED" "$1" "$C_OFF"; }

show_usage() {
  cat <<'EOF'
Bravest local AI setup for macOS

  curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash
  curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash -s -- --yes

Options (environment variable in brackets):
  --runtime ollama|llamacpp   Which local AI engine to use. Default: ollama   [BRAVEST_RUNTIME]
  --model <name>              Ollama tag (qwen3:1.7b) or, for llamacpp, a
                              Hugging Face repo:quant (ggml-org/Qwen3-1.7B-GGUF:Q4_K_M)  [BRAVEST_MODEL]
  --vision                    Pick a model that can also judge images       [BRAVEST_VISION=1]
  --yes, -y                   Do not ask for confirmation                    [BRAVEST_YES=1]
  --dry-run                   Only detect hardware and print the plan        [BRAVEST_DRYRUN=1]
  --uninstall                 Remove the Bravest configuration               [BRAVEST_UNINSTALL=1]
  --remove-model              With --uninstall, also delete the model        [BRAVEST_REMOVE_MODEL=1]
  --no-autostart              llamacpp: do not start llama-server at login
  --help                      Show this text
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --runtime) RUNTIME="${2:-}"; shift ;;
    --runtime=*) RUNTIME="${1#*=}" ;;
    --model) MODEL="${2:-}"; shift ;;
    --model=*) MODEL="${1#*=}" ;;
    --vision) VISION=1 ;;
    -y|--yes) ASSUME_YES=1 ;;
    --dry-run|--dryrun) DRY_RUN=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --remove-model) REMOVE_MODEL=1 ;;
    --no-autostart) AUTOSTART=0 ;;
    -h|--help) show_usage; exit 0 ;;
    *) say_bad "Unknown option: $1"; show_usage; exit 1 ;;
  esac
  shift
done

RUNTIME="$(printf '%s' "${RUNTIME:-ollama}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z')"
case "$RUNTIME" in ollama|llamacpp) ;; *) say_bad "Unknown engine '$RUNTIME'. Use ollama or llamacpp."; exit 1 ;; esac

banner() {
  printf '%s' "$C_ORANGE"
  cat <<'EOF'

  ____                           _
 | __ ) _ __ __ ___   _____  ___| |_
 |  _ \| '__/ _` \ \ / / _ \/ __| __|
 | |_) | | | (_| |\ V /  __/\__ \ |_
 |____/|_|  \__,_| \_/ \___||___/\__|
EOF
  printf '%s\n  %sBrave blocks ads. Bravest blocks the slop.%s\n  %sLocal AI setup for macOS%s\n' "$C_OFF" "$C_BOLD" "$C_OFF" "$C_GRAY" "$C_OFF"
}

say_ready() {
  local line="=============================================================="
  printf '\n%s%s\n   \xe2\x9c\x93  READY - Bravest will auto-connect%s\n' "$C_GREEN" "$line" "$C_OFF"
  printf '      Engine : %s\n      Model  : %s\n' "$1" "$2"
  [ -n "${3:-}" ] && printf '      Speed  : %s\n' "$3"
  printf '   %sOpen the Bravest popup > Engine tab and press "Test" to see it.%s\n' "$C_GRAY" "$C_OFF"
  printf '%s%s%s\n' "$C_GREEN" "$line" "$C_OFF"
  printf 'READY\n'
}

fail_with() {
  local what="$1"; shift
  local line="=============================================================="
  printf '\n%s%s\n   NOT READY: %s%s\n' "$C_RED" "$line" "$what" "$C_OFF"
  local fix
  for fix in "$@"; do printf '    - %s\n' "$fix"; done
  printf '   %sBravest still works without local AI (built-in rules only).%s\n' "$C_GRAY" "$C_OFF"
  printf '   %sNeed help? https://github.com/wweverma1/bravest/issues%s\n' "$C_GRAY" "$C_OFF"
  printf '%s%s%s\nFAILED\n' "$C_RED" "$line" "$C_OFF"
  exit 1
}

confirm() {
  [ "$ASSUME_YES" = 1 ] && return 0
  local answer=""
  if [ -r /dev/tty ] && { : < /dev/tty; } 2>/dev/null; then
    printf '    %s [Y/n] ' "$1" > /dev/tty
    IFS= read -r answer < /dev/tty || answer="n"
  else
    say_warn "This terminal cannot ask questions. Re-run with --yes to continue."
    return 1
  fi
  case "$answer" in ""|y|Y|yes|YES|Yes) return 0 ;; *) return 1 ;; esac
}

http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time "${2:-3}" "$1" 2>/dev/null || true; }
url_ok() { [ "$(http_code "$1" "${2:-3}")" = "200" ]; }

wait_for_url() {
  local url="$1" seconds="$2" label="$3" waited=0 dotted=0
  while [ "$waited" -lt "$seconds" ]; do
    if url_ok "$url" 3; then [ "$dotted" = 1 ] && printf '\n'; return 0; fi
    sleep 2; waited=$((waited + 2))
    if [ $((waited % 6)) -eq 0 ]; then
      [ "$dotted" = 0 ] && printf '    %s%s ' "$C_GRAY" "$label"
      dotted=1; printf '.'
    fi
  done
  [ "$dotted" = 1 ] && printf '%s\n' "$C_OFF"
  return 1
}

extension_origin_status() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H "Origin: ${FAKE_EXTENSION_ORIGIN}" "$1" 2>/dev/null || true
}

extension_allow_origin_header() {
  curl -s -D - -o /dev/null --max-time 5 -H "Origin: ${FAKE_EXTENSION_ORIGIN}" "$1" 2>/dev/null | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}' || true
}

merge_origins() {
  local existing="$1" out="" item
  local IFS=","
  set -f
  for item in $existing $BRAVEST_ORIGINS; do
    item="$(printf '%s' "$item" | sed 's/^ *//;s/ *$//')"
    [ -z "$item" ] && continue
    case ",$out," in *",$item,"*) ;; *) out="${out:+$out,}$item" ;; esac
  done
  set +f
  printf "%s" "$out"
}

strip_bravest_origins() {
  local existing="$1" out="" item
  local IFS=","
  set -f
  for item in $existing; do
    item="$(printf '%s' "$item" | sed 's/^ *//;s/ *$//')"
    [ -z "$item" ] && continue
    case ",$BRAVEST_ORIGINS," in *",$item,"*) continue ;; esac
    out="${out:+$out,}$item"
  done
  set +f
  printf "%s" "$out"
}

RAM_GB=0
ARCH=""
APPLE_SILICON=0
GPU_NAME="unknown"
VRAM_GB=0
MACOS_VERSION=""
FREE_DISK_GB=0
CPU_NAME=""

detect_hardware() {
  ARCH="$(uname -m)"
  MACOS_VERSION="$(sw_vers -productVersion 2>/dev/null || echo unknown)"
  local bytes
  bytes="$(sysctl -n hw.memsize 2>/dev/null || echo 0)"
  RAM_GB=$((bytes / 1073741824))
  CPU_NAME="$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo unknown)"
  FREE_DISK_GB="$(df -g "$HOME" 2>/dev/null | awk 'NR==2{print $4}' || echo 0)"
  if [ "$ARCH" = "arm64" ]; then
    APPLE_SILICON=1
    GPU_NAME="Apple Silicon GPU (shares ${RAM_GB} GB unified memory)"
    VRAM_GB="$RAM_GB"
  else
    local info
    info="$(system_profiler SPDisplaysDataType 2>/dev/null || true)"
    GPU_NAME="$(printf '%s\n' "$info" | awk -F': ' '/Chipset Model/{print $2; exit}')"
    [ -z "$GPU_NAME" ] && GPU_NAME="unknown"
    local vram
    vram="$(printf '%s\n' "$info" | awk -F': ' '/VRAM/{print $2; exit}')"
    case "$vram" in
      *GB*) VRAM_GB="$(printf '%s' "$vram" | tr -cd '0-9')" ;;
      *MB*) VRAM_GB=$(( $(printf '%s' "$vram" | tr -cd '0-9') / 1024 )) ;;
      *) VRAM_GB=0 ;;
    esac
  fi
}

TIER_NAME=""; TIER_OLLAMA=""; TIER_HF=""; TIER_SIZE=""; TIER_WHY=""
set_tier() {
  case "$1" in
    lite)     TIER_NAME="Lite";     TIER_OLLAMA="qwen3:0.6b"; TIER_HF="ggml-org/Qwen3-0.6B-GGUF:Q8_0";      TIER_SIZE="0.6"; TIER_WHY="small memory: the tiniest model that still gives useful answers" ;;
    standard) TIER_NAME="Standard"; TIER_OLLAMA="qwen3:1.7b"; TIER_HF="ggml-org/Qwen3-1.7B-GGUF:Q4_K_M";    TIER_SIZE="1.4"; TIER_WHY="fast on almost any Mac (Bravest default)" ;;
    plus)     TIER_NAME="Plus";     TIER_OLLAMA="qwen3:4b";   TIER_HF="ggml-org/Qwen3-4B-GGUF:Q4_K_M";      TIER_SIZE="2.5"; TIER_WHY="plenty of unified memory: smarter verdicts, still fast" ;;
    vision)   TIER_NAME="Vision";   TIER_OLLAMA="gemma3:4b";  TIER_HF="ggml-org/gemma-3-4b-it-GGUF:Q4_K_M"; TIER_SIZE="3.4"; TIER_WHY="can also judge thumbnails and images" ;;
  esac
}

choose_tier() {
  if [ "$VISION" = 1 ]; then set_tier vision
  elif [ "$RAM_GB" -gt 0 ] && [ "$RAM_GB" -lt 6 ]; then set_tier lite
  elif [ "$APPLE_SILICON" = 1 ] && [ "$RAM_GB" -ge 16 ]; then set_tier plus
  else set_tier standard
  fi
  if [ -n "$MODEL" ]; then
    local known="" t
    for t in lite standard plus vision; do
      set_tier "$t"
      if [ "$TIER_OLLAMA" = "$MODEL" ] || [ "$TIER_HF" = "$MODEL" ]; then known="$TIER_SIZE"; fi
    done
    TIER_NAME="Custom"; TIER_WHY="you chose this model"; TIER_SIZE="$known"
    TIER_OLLAMA="$MODEL"; TIER_HF="$MODEL"
  fi
}

print_plan() {
  if [ "$RUNTIME" = "llamacpp" ]; then
    say_info "Engine  : llama.cpp llama-server on ${LLAMA_URL}"
    say_info "Model   : ${TIER_HF}  [${TIER_NAME}: ${TIER_WHY}]"
  else
    say_info "Engine  : Ollama on ${OLLAMA_URL}"
    say_info "Model   : ${TIER_OLLAMA}  [${TIER_NAME}: ${TIER_WHY}]"
    say_info "Allow   : ${BRAVEST_ORIGINS}"
  fi
  if [ -n "$TIER_SIZE" ]; then say_info "Download: about ${TIER_SIZE} GB, one time. Everything runs on this Mac."
  else say_info "Download: size depends on the model you chose. Everything runs on this Mac."; fi
  [ "${FREE_DISK_GB:-0}" -gt 0 ] 2>/dev/null && [ "$FREE_DISK_GB" -lt 5 ] && say_warn "Low disk space: ${FREE_DISK_GB} GB free."
  case "$MACOS_VERSION" in 1[0-3].*) [ "$RUNTIME" = "ollama" ] && say_warn "Ollama needs macOS 14 Sonoma or newer (you have ${MACOS_VERSION}). Try --runtime llamacpp." ;; esac
  return 0
}

OLLAMA_BIN=""
find_ollama() {
  OLLAMA_BIN=""
  local c
  for c in "$(command -v ollama 2>/dev/null || true)" \
           "/Applications/Ollama.app/Contents/Resources/ollama" \
           "${HOME}/Applications/Ollama.app/Contents/Resources/ollama" \
           "/opt/homebrew/bin/ollama" "/usr/local/bin/ollama"; do
    if [ -n "$c" ] && [ -x "$c" ]; then OLLAMA_BIN="$c"; return 0; fi
  done
  return 1
}

ollama_app_path() {
  local p
  for p in "/Applications/Ollama.app" "${HOME}/Applications/Ollama.app"; do
    [ -d "$p" ] && { printf '%s' "$p"; return 0; }
  done
  return 1
}

ollama_is_brew_service() {
  command -v brew >/dev/null 2>&1 || return 1
  brew services list 2>/dev/null | awk '$1=="ollama"{print $2}' | grep -q '^started$'
}

install_ollama_from_dmg() {
  local tmp mnt dest
  tmp="$(mktemp -d)"
  mnt="${tmp}/mnt"
  say_info "Downloading the official app from https://ollama.com/download/Ollama.dmg ..."
  curl -fL --progress-bar -o "${tmp}/Ollama.dmg" "https://ollama.com/download/Ollama.dmg"
  mkdir -p "$mnt"
  hdiutil attach -nobrowse -quiet -mountpoint "$mnt" "${tmp}/Ollama.dmg"
  if ! codesign --verify --deep --strict "${mnt}/Ollama.app" >/dev/null 2>&1; then
    hdiutil detach -quiet "$mnt" || true
    rm -rf "$tmp"
    fail_with "The downloaded Ollama app is not correctly signed. Stopped for your safety." "Download it yourself from https://ollama.com/download"
  fi
  dest="/Applications"
  [ -w "$dest" ] || { dest="${HOME}/Applications"; mkdir -p "$dest"; }
  rm -rf "${dest}/Ollama.app"
  ditto "${mnt}/Ollama.app" "${dest}/Ollama.app"
  hdiutil detach -quiet "$mnt" || true
  rm -rf "$tmp"
  say_ok "Installed Ollama.app to ${dest}"
}

install_ollama() {
  if command -v brew >/dev/null 2>&1; then
    say_info "Installing the Ollama app with Homebrew (brew install --cask ollama-app)..."
    if brew install --cask ollama-app; then return 0; fi
    say_warn "Homebrew could not install it. Using the official download instead."
  fi
  install_ollama_from_dmg
}

write_origins_launch_agent() {
  local value="$1" plist="${AGENTS_DIR}/${ORIGINS_AGENT_LABEL}.plist" helper="${STATE_DIR}/ollama-login.sh"
  mkdir -p "$AGENTS_DIR" "$STATE_DIR" "$LOG_DIR"
  cat > "$helper" <<HELPER
#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:\$PATH"
launchctl setenv OLLAMA_ORIGINS '${value}'
probe() { curl -s -o /dev/null -m 2 -w '%{http_code}' -H 'Origin: chrome-extension://bravest' '${OLLAMA_URL}/api/version' 2>/dev/null; }
app=""
for p in "/Applications/Ollama.app" "\$HOME/Applications/Ollama.app"; do [ -d "\$p" ] && app="\$p" && break; done
brew_service() { command -v brew >/dev/null 2>&1 && brew services list 2>/dev/null | awk '\$1=="ollama"{print \$2}' | grep -q '^started\$'; }
start_ollama() {
  if brew_service; then brew services restart ollama >/dev/null 2>&1; return; fi
  osascript -e 'tell application "Ollama" to quit' >/dev/null 2>&1
  sleep 2
  pkill -f 'ollama serve' >/dev/null 2>&1
  if [ -n "\$app" ]; then open -g -a "\$app"; else OLLAMA_ORIGINS='${value}' nohup ollama serve >>'${LOG_DIR}/ollama.log' 2>&1 & fi
}
code=000
for i in \$(seq 1 20); do code=\$(probe); [ "\$code" != "000" ] && break; sleep 1; done
if [ "\$code" = "000" ] || [ "\$code" = "403" ]; then start_ollama; fi
exit 0
HELPER
  chmod +x "$helper"
  cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${ORIGINS_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${helper}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>${LOG_DIR}/ollama-login.log</string>
</dict>
</plist>
PLIST
  launchctl unload "$plist" >/dev/null 2>&1 || true
  launchctl setenv OLLAMA_ORIGINS "$value"
  launchctl load -w "$plist" >/dev/null 2>&1 || true
}

restart_ollama() {
  local app
  if ollama_is_brew_service; then
    brew services restart ollama >/dev/null
    return 0
  fi
  osascript -e 'tell application "Ollama" to quit' >/dev/null 2>&1 || true
  sleep 2
  pkill -x ollama >/dev/null 2>&1 || true
  pkill -f 'ollama serve' >/dev/null 2>&1 || true
  sleep 1
  if app="$(ollama_app_path)"; then
    open -g -a "$app"
  else
    mkdir -p "$LOG_DIR"
    OLLAMA_ORIGINS="$(launchctl getenv OLLAMA_ORIGINS)" nohup "$OLLAMA_BIN" serve >"${LOG_DIR}/ollama.log" 2>&1 &
  fi
}

classify_body_ollama() {
  cat <<EOF
{"model":"$1","stream":false,"think":false,"keep_alive":"30m","options":{"temperature":0,"num_predict":64},
"format":{"type":"object","properties":{"isSlop":{"type":"boolean"},"confidence":{"type":"number"}},"required":["isSlop","confidence"]},
"messages":[{"role":"system","content":"You classify web content. Reply only with JSON {\"isSlop\": boolean, \"confidence\": number}. isSlop is true for low-signal, templated, mass-produced AI-style filler."},
{"role":"user","content":"In today's fast-paced digital landscape, it's important to note that unlocking your potential is a journey, not a destination. Let's delve into 10 game-changing tips! Like and share if you agree!"}]}
EOF
}

classify_body_openai() {
  cat <<'EOF'
{"temperature":0,"max_tokens":64,"response_format":{"type":"json_object"},"chat_template_kwargs":{"enable_thinking":false},
"messages":[{"role":"system","content":"You classify web content. Reply only with JSON {\"isSlop\": boolean, \"confidence\": number}. isSlop is true for low-signal, templated, mass-produced AI-style filler."},
{"role":"user","content":"In today's fast-paced digital landscape, it's important to note that unlocking your potential is a journey, not a destination. Let's delve into 10 game-changing tips! Like and share if you agree!"}]}
EOF
}

TEST_MS=0
TEST_ANSWER=""
run_classify_test() {
  local url="$1" body="$2" out secs
  curl -s --max-time 300 -H 'Content-Type: application/json' -d "$body" "$url" >/dev/null 2>&1 || true
  out="$(curl -s --max-time 120 -w '\n%{time_total}' -H 'Content-Type: application/json' -d "$body" "$url" 2>/dev/null || true)"
  secs="$(printf '%s' "$out" | tail -n 1)"
  TEST_ANSWER="$(printf '%s' "$out" | sed '$d' | grep -o 'isSlop[^,}]*' | head -n 1 | tr -d '\\"' || true)"
  TEST_MS="$(awk -v s="${secs:-0}" 'BEGIN{printf "%d", s*1000}')"
  [ -n "$TEST_ANSWER" ]
}

save_state() {
  mkdir -p "$STATE_DIR"
  printf 'runtime=%s\nmodel=%s\nupdated=%s\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "${STATE_DIR}/setup-state"
}

state_model() {
  [ -f "${STATE_DIR}/setup-state" ] && sed -n 's/^model=//p' "${STATE_DIR}/setup-state" | head -n 1
  return 0
}

ollama_has_model() {
  curl -s --max-time 10 "${OLLAMA_URL}/api/tags" 2>/dev/null | grep -q "\"name\":\"$1\""
}

setup_ollama() {
  say_step "Checking for Ollama"
  if find_ollama; then
    say_ok "Ollama is already installed: ${OLLAMA_BIN}"
  else
    say_info "Ollama is not installed yet (free, about 1 GB download)."
    confirm "Install Ollama now?" || fail_with "Ollama was not installed" "Run this setup again when you are ready."
    install_ollama
    find_ollama || fail_with "Ollama install could not be confirmed" "Install it from https://ollama.com/download then run this setup again."
    say_ok "Ollama installed: ${OLLAMA_BIN}"
  fi

  say_step "Letting the Bravest extension talk to Ollama (OLLAMA_ORIGINS)"
  local current merged
  current="$(launchctl getenv OLLAMA_ORIGINS 2>/dev/null || true)"
  merged="$(merge_origins "$current")"
  if [ "$merged" = "$current" ]; then say_ok "Already allowed. Nothing to change."; else say_ok "Allowed: ${BRAVEST_ORIGINS}"; fi
  launchctl setenv OLLAMA_ORIGINS "$merged"
  write_origins_launch_agent "$merged"
  say_ok "Saved so it survives restarts (${AGENTS_DIR}/${ORIGINS_AGENT_LABEL}.plist)"
  say_info "OLLAMA_ORIGINS = ${merged}"
  say_info "Only browser extensions are added. Websites still cannot use your Ollama."

  say_step "Restarting Ollama so the change takes effect"
  restart_ollama
  wait_for_url "${OLLAMA_URL}/api/version" 90 "waiting for Ollama" || fail_with "Ollama did not start" "Open Ollama from your Applications folder, wait 10 seconds, then run this setup again."
  local version
  version="$(curl -s --max-time 5 "${OLLAMA_URL}/api/version" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p' || true)"
  say_ok "Ollama ${version} is running"
  local status
  status="$(extension_origin_status "${OLLAMA_URL}/api/tags")"
  if [ "$status" = "200" ]; then say_ok "Browser extensions are allowed in."
  else fail_with "Ollama is refusing browser extensions (HTTP ${status})" "Quit Ollama from the menu bar (llama icon > Quit Ollama), then run this setup again." "If you run 'ollama serve' yourself, start it with: OLLAMA_ORIGINS='${merged}' ollama serve"
  fi

  say_step "Downloading the AI model ${TIER_OLLAMA} (one time only)"
  if ollama_has_model "$TIER_OLLAMA"; then say_ok "Already downloaded."
  else
    "$OLLAMA_BIN" pull "$TIER_OLLAMA" || fail_with "Could not download ${TIER_OLLAMA}" "Check your internet connection and free disk space, then run this setup again." "You can also try a smaller model: --model qwen3:0.6b"
    say_ok "Downloaded ${TIER_OLLAMA}"
  fi

  say_step "Testing a real slop check (the first one loads the model, so it is slower)"
  run_classify_test "${OLLAMA_URL}/api/chat" "$(classify_body_ollama "$TIER_OLLAMA")" || fail_with "The model did not answer correctly" "Run this setup again; if it repeats, try --model qwen3:0.6b"
  say_ok "Model answered: ${TEST_ANSWER} in ${TEST_MS} ms"

  save_state ollama "$TIER_OLLAMA"
  say_ready "Ollama ${version} (${OLLAMA_URL})" "$TIER_OLLAMA" "${TEST_MS} ms per item"
  [ "$TIER_OLLAMA" != "$DEFAULT_EXTENSION_MODEL" ] && say_info "Bravest picks an installed model automatically. To be sure, choose ${TIER_OLLAMA} in the popup > Engine tab."
  return 0
}

LLAMA_BIN=""
find_llama_server() {
  LLAMA_BIN=""
  local c
  for c in "$(command -v llama-server 2>/dev/null || true)" "/opt/homebrew/bin/llama-server" "/usr/local/bin/llama-server"; do
    if [ -n "$c" ] && [ -x "$c" ]; then LLAMA_BIN="$c"; return 0; fi
  done
  return 1
}

llama_args() {
  local help
  help="$("$LLAMA_BIN" --help 2>&1 || true)"
  LLAMA_ARGS=(-hf "$TIER_HF" --host 127.0.0.1 --port "$LLAMA_PORT" -c 8192)
  if printf '%s' "$help" | grep -q -- '--fit'; then LLAMA_ARGS+=(--fit on); fi
}

write_llama_launch_agent() {
  local plist="${AGENTS_DIR}/${LLAMA_AGENT_LABEL}.plist" a args_xml=""
  for a in "$LLAMA_BIN" "${LLAMA_ARGS[@]}"; do args_xml="${args_xml}    <string>${a}</string>
"; done
  mkdir -p "$AGENTS_DIR" "$LOG_DIR"
  cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LLAMA_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args_xml}  </array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/llama-server.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/llama-server.log</string>
</dict>
</plist>
EOF
  launchctl unload "$plist" >/dev/null 2>&1 || true
  launchctl load -w "$plist"
}

setup_llamacpp() {
  case "$TIER_HF" in */*) ;; *) fail_with "For llama.cpp, --model must be a Hugging Face repo like ggml-org/Qwen3-1.7B-GGUF:Q4_K_M" ;; esac
  say_step "Checking for llama.cpp (llama-server)"
  if find_llama_server; then say_ok "Found: ${LLAMA_BIN}"
  else
    command -v brew >/dev/null 2>&1 || fail_with "llama.cpp needs Homebrew on macOS" "Install Homebrew from https://brew.sh, or use the default engine: run this setup without --runtime llamacpp"
    confirm "Install llama.cpp with Homebrew now?" || fail_with "llama.cpp was not installed" "Run this setup again when you are ready."
    brew install llama.cpp
    find_llama_server || fail_with "llama.cpp install could not be confirmed" "Run: brew install llama.cpp"
    say_ok "Installed: ${LLAMA_BIN}"
  fi

  say_step "Starting llama-server on port ${LLAMA_PORT}"
  launchctl unload "${AGENTS_DIR}/${LLAMA_AGENT_LABEL}.plist" >/dev/null 2>&1 || true
  pkill -x llama-server >/dev/null 2>&1 || true
  sleep 1
  url_ok "${LLAMA_URL}/health" 2 && fail_with "Another program is already using port ${LLAMA_PORT}" "Close the other program that uses port ${LLAMA_PORT}, then run this setup again."
  llama_args
  say_info "llama-server ${LLAMA_ARGS[*]}"
  mkdir -p "$LOG_DIR"
  if [ "$AUTOSTART" = 1 ]; then
    write_llama_launch_agent
    say_ok "llama-server will also start by itself when you log in."
  else
    nohup "$LLAMA_BIN" "${LLAMA_ARGS[@]}" >"${LOG_DIR}/llama-server.log" 2>&1 &
  fi
  say_info "Log: ${LOG_DIR}/llama-server.log"
  say_info "The first start downloads the model. This can take a few minutes."
  wait_for_url "${LLAMA_URL}/health" 1800 "downloading and loading the model" || fail_with "llama-server did not become ready" "Look at the log: ${LOG_DIR}/llama-server.log"
  say_ok "llama-server is healthy."
  local allow
  allow="$(extension_allow_origin_header "${LLAMA_URL}/health")"
  if [ -n "$allow" ]; then say_ok "Browser extensions are allowed in (CORS: ${allow})."
  else say_warn "The server answered without a CORS header. If Bravest cannot connect, update llama.cpp (brew upgrade llama.cpp)."; fi

  say_step "Testing a real slop check"
  run_classify_test "${LLAMA_URL}/v1/chat/completions" "$(classify_body_openai)" || fail_with "The model did not answer correctly" "Look at the log: ${LOG_DIR}/llama-server.log"
  say_ok "Model answered: ${TEST_ANSWER} in ${TEST_MS} ms"

  save_state llamacpp "$TIER_HF"
  say_ready "llama.cpp (${LLAMA_URL})" "$TIER_HF" "${TEST_MS} ms per item"
}

remove_models() {
  local target="$1" stem cache
  say_step "Removing downloaded model(s)"
  case "$target" in
    */*)
      stem="${target#*/}"; stem="${stem%%:*}"; stem="${stem%-GGUF}"
      cache="${HOME}/Library/Caches/llama.cpp"
      if find "$cache" -maxdepth 1 -type f -name "*${stem}*" 2>/dev/null | grep -q .; then
        if confirm "Delete cached files for ${target} in ${cache}?"; then find "$cache" -maxdepth 1 -type f -name "*${stem}*" -delete; say_ok "Deleted ${target}"; fi
      else say_info "No cached files for ${target} in ${cache}"; fi
      ;;
    *)
      if find_ollama && ollama_has_model "$target"; then
        if confirm "Delete Ollama model ${target}?"; then "$OLLAMA_BIN" rm "$target"; say_ok "Deleted ${target}"; fi
      else say_info "Model ${target} is not installed."; fi
      ;;
  esac
  return 0
}

do_uninstall() {
  if [ "$DRY_RUN" = 1 ]; then
    say_info "Dry run: would remove Bravest from OLLAMA_ORIGINS, the login helpers, and (with --remove-model) the model."
    printf 'DRYRUN\n'; return 0
  fi
  confirm "Remove the Bravest local AI configuration?" || exit 2
  say_step "Removing Bravest from OLLAMA_ORIGINS"
  local current rest
  current="$(launchctl getenv OLLAMA_ORIGINS 2>/dev/null || true)"
  rest="$(strip_bravest_origins "$current")"
  launchctl unload "${AGENTS_DIR}/${ORIGINS_AGENT_LABEL}.plist" >/dev/null 2>&1 || true
  rm -f "${STATE_DIR}/ollama-login.sh"
  rm -f "${AGENTS_DIR}/${ORIGINS_AGENT_LABEL}.plist"
  if [ -n "$rest" ]; then
    launchctl setenv OLLAMA_ORIGINS "$rest"
    say_ok "Kept your other origins for this session: ${rest}"
  else
    launchctl unsetenv OLLAMA_ORIGINS
    say_ok "OLLAMA_ORIGINS removed."
  fi
  if find_ollama && url_ok "${OLLAMA_URL}/api/version" 2; then say_info "Restarting Ollama so the change takes effect..."; restart_ollama; fi

  say_step "Removing the llama.cpp login helper"
  launchctl unload "${AGENTS_DIR}/${LLAMA_AGENT_LABEL}.plist" >/dev/null 2>&1 || true
  rm -f "${AGENTS_DIR}/${LLAMA_AGENT_LABEL}.plist"
  pkill -x llama-server >/dev/null 2>&1 || true
  say_ok "Done."

  if [ "$REMOVE_MODEL" = 1 ]; then
    local target
    target="${MODEL:-$(state_model)}"
    if [ -n "$target" ]; then remove_models "$target"
    else for target in qwen3:0.6b qwen3:1.7b qwen3:4b gemma3:4b; do remove_models "$target"; done; fi
  fi
  rm -rf "$STATE_DIR"
  printf '\n  %sDone. Ollama itself is still installed; drag it from Applications to the Trash if you want.%s\n' "$C_GREEN" "$C_OFF"
}

main() {
  banner
  if [ "$UNINSTALL" = 1 ]; then do_uninstall; exit 0; fi
  say_step "Looking at your Mac"
  detect_hardware
  say_info "macOS    : ${MACOS_VERSION} (${ARCH})"
  say_info "CPU      : ${CPU_NAME}"
  say_info "Memory   : ${RAM_GB} GB"
  if [ "$APPLE_SILICON" = 1 ]; then say_info "GPU      : ${GPU_NAME}"; else say_info "GPU      : ${GPU_NAME} (${VRAM_GB} GB VRAM)"; fi
  say_info "Free disk: ${FREE_DISK_GB} GB"
  choose_tier
  say_step "The plan"
  print_plan
  if [ "$DRY_RUN" = 1 ]; then printf '\n  %sDry run: nothing was changed.%s\nDRYRUN\n' "$C_YELLOW" "$C_OFF"; exit 0; fi
  confirm "Go ahead?" || { say_info "Cancelled. Nothing was changed."; exit 2; }
  if [ "$RUNTIME" = "llamacpp" ]; then setup_llamacpp; else setup_ollama; fi
}

main

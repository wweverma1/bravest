#!/usr/bin/env bash
set -euo pipefail

BRAVEST_ORIGINS="chrome-extension://*,moz-extension://*,safari-web-extension://*"
OLLAMA_URL="http://127.0.0.1:11434"
LLAMA_PORT=8080
LLAMA_URL="http://127.0.0.1:${LLAMA_PORT}"
DATA_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/bravest"
CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/bravest"
ENV_FILE="${CONFIG_DIR}/ollama.env"
PROFILE_FILE="${HOME}/.profile"
PROFILE_LINE='[ -f "${XDG_CONFIG_HOME:-$HOME/.config}/bravest/ollama.env" ] && . "${XDG_CONFIG_HOME:-$HOME/.config}/bravest/ollama.env"'
DROPIN_DIR="/etc/systemd/system/ollama.service.d"
DROPIN_FILE="${DROPIN_DIR}/zz-bravest.conf"
USER_UNIT_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/systemd/user"
LLAMA_UNIT="bravest-llama-server.service"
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
Bravest local AI setup for Linux

  curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash
  curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash -s -- --yes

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
  printf '%s\n  %sBrave blocks ads. Bravest blocks the slop.%s\n  %sLocal AI setup for Linux%s\n' "$C_OFF" "$C_BOLD" "$C_OFF" "$C_GRAY" "$C_OFF"
}

say_ready() {
  local line="=============================================================="
  printf '\n%s%s\n   \xe2\x9c\x93  READY - Bravest will auto-connect%s\n' "$C_GREEN" "$line" "$C_OFF"
  printf '      Engine : %s\n      Model  : %s\n' "$1" "$2"
  if [ -n "${3:-}" ]; then printf '      Speed  : %s\n' "$3"; fi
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
  if [ "$ASSUME_YES" = 1 ]; then return 0; fi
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

SUDO=""
need_root() {
  if [ "$(id -u)" = 0 ]; then SUDO=""; return 0; fi
  command -v sudo >/dev/null 2>&1 || fail_with "This step needs administrator rights, but 'sudo' is not available" "Run this setup as root, or install sudo."
  SUDO="sudo"
  say_info "Next step needs your password (sudo) to $1"
}

http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time "${2:-3}" "$1" 2>/dev/null || true; }
url_ok() { [ "$(http_code "$1" "${2:-3}")" = "200" ]; }

wait_for_url() {
  local url="$1" seconds="$2" label="$3" waited=0 dotted=0
  while [ "$waited" -lt "$seconds" ]; do
    if url_ok "$url" 3; then
      if [ "$dotted" = 1 ]; then printf '%s\n' "$C_OFF"; fi
      return 0
    fi
    sleep 2; waited=$((waited + 2))
    if [ $((waited % 6)) -eq 0 ]; then
      if [ "$dotted" = 0 ]; then printf '    %s%s ' "$C_GRAY" "$label"; fi
      dotted=1; printf '.'
    fi
  done
  if [ "$dotted" = 1 ]; then printf '%s\n' "$C_OFF"; fi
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


RAM_GB=0
ARCH=""
DISTRO="Linux"
CPU_NAME=""
GPU_NAME="none detected"
VRAM_GB=0
FREE_DISK_GB=0
IS_WSL=0

detect_nvidia_gpu() {
  command -v nvidia-smi >/dev/null 2>&1 || return 1
  local rows best=0 name mib
  rows="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>/dev/null || true)"
  while IFS=',' read -r name mib; do
    [ -z "$name" ] && continue
    mib="$(printf '%s' "$mib" | tr -cd '0-9')"
    [ -z "$mib" ] && continue
    if [ "$mib" -gt "$best" ]; then best="$mib"; GPU_NAME="$(printf '%s' "$name" | sed 's/^ *//;s/ *$//')"; fi
  done <<EOF
$rows
EOF
  [ "$best" -gt 0 ] || return 1
  VRAM_GB=$(( (best + 512) / 1024 ))
  return 0
}

detect_amd_gpu() {
  local f bytes gb found=0
  for f in /sys/class/drm/card*/device/mem_info_vram_total; do
    [ -r "$f" ] || continue
    bytes="$(cat "$f" 2>/dev/null || echo 0)"
    gb=$((bytes / 1073741824))
    found=1
    if [ "$gb" -gt "$VRAM_GB" ]; then VRAM_GB="$gb"; fi
  done
  [ "$found" = 1 ] || return 1
  GPU_NAME="$(lspci 2>/dev/null | grep -iE 'vga|3d|display' | grep -iE 'amd|ati|radeon' | head -n 1 | sed 's/^[^:]*: //' || true)"
  [ -n "$GPU_NAME" ] || GPU_NAME="AMD Radeon GPU"
  if [ "$VRAM_GB" -lt 2 ]; then GPU_NAME="${GPU_NAME} (integrated, shares system memory)"; VRAM_GB=0; fi
  return 0
}

detect_gpu() {
  detect_nvidia_gpu && return 0
  detect_amd_gpu && return 0
  local name
  name="$(lspci 2>/dev/null | grep -iE 'vga|3d|display' | head -n 1 | sed 's/^[^:]*: //' || true)"
  if [ -n "$name" ]; then GPU_NAME="$name"; fi
  return 0
}

detect_hardware() {
  ARCH="$(uname -m)"
  if [ -r /etc/os-release ]; then DISTRO="$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-Linux}")"; fi
  if grep -qi microsoft /proc/version 2>/dev/null; then IS_WSL=1; fi
  local kb
  kb="$(awk '/^MemTotal:/{print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  RAM_GB=$(( (${kb:-0} + 524288) / 1048576 ))
  CPU_NAME="$(awk -F': ' '/^model name/{print $2; exit}' /proc/cpuinfo 2>/dev/null || true)"
  [ -n "$CPU_NAME" ] || CPU_NAME="$ARCH"
  FREE_DISK_GB="$(df -Pk "$HOME" 2>/dev/null | awk 'NR==2{printf "%d", $4/1048576}' || echo 0)"
  detect_gpu
}

TIER_NAME=""; TIER_OLLAMA=""; TIER_HF=""; TIER_SIZE=""; TIER_WHY=""
set_tier() {
  case "$1" in
    lite)     TIER_NAME="Lite";     TIER_OLLAMA="qwen3:0.6b"; TIER_HF="ggml-org/Qwen3-0.6B-GGUF:Q8_0";      TIER_SIZE="0.6"; TIER_WHY="small memory: the tiniest model that still gives useful answers" ;;
    standard) TIER_NAME="Standard"; TIER_OLLAMA="qwen3:1.7b"; TIER_HF="ggml-org/Qwen3-1.7B-GGUF:Q4_K_M";    TIER_SIZE="1.4"; TIER_WHY="fast on almost any computer (Bravest default)" ;;
    plus)     TIER_NAME="Plus";     TIER_OLLAMA="qwen3:4b";   TIER_HF="ggml-org/Qwen3-4B-GGUF:Q4_K_M";      TIER_SIZE="2.5"; TIER_WHY="you have a capable GPU: smarter verdicts, still fast" ;;
    vision)   TIER_NAME="Vision";   TIER_OLLAMA="gemma3:4b";  TIER_HF="ggml-org/gemma-3-4b-it-GGUF:Q4_K_M"; TIER_SIZE="3.4"; TIER_WHY="can also judge thumbnails and images" ;;
  esac
}

choose_tier() {
  if [ "$VISION" = 1 ]; then set_tier vision
  elif [ "$RAM_GB" -gt 0 ] && [ "$RAM_GB" -lt 6 ]; then set_tier lite
  elif [ "$VRAM_GB" -ge 6 ] && [ "$RAM_GB" -ge 12 ]; then set_tier plus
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
  if [ -n "$TIER_SIZE" ]; then say_info "Download: about ${TIER_SIZE} GB, one time. Everything runs on this computer."
  else say_info "Download: size depends on the model you chose. Everything runs on this computer."; fi
  if [ "${FREE_DISK_GB:-0}" -gt 0 ] && [ "$FREE_DISK_GB" -lt 5 ]; then say_warn "Low disk space: ${FREE_DISK_GB} GB free."; fi
  if [ "$IS_WSL" = 1 ]; then say_warn "You are inside WSL. If your browser runs on Windows, use setup-windows.ps1 instead."; fi
  return 0
}

has_systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; }
has_ollama_service() { has_systemd && systemctl cat ollama.service >/dev/null 2>&1; }

OLLAMA_BIN=""
find_ollama() {
  OLLAMA_BIN=""
  local c
  for c in "$(command -v ollama 2>/dev/null || true)" /usr/local/bin/ollama /usr/bin/ollama /home/linuxbrew/.linuxbrew/bin/ollama; do
    if [ -n "$c" ] && [ -x "$c" ]; then OLLAMA_BIN="$c"; return 0; fi
  done
  return 1
}

current_service_origins() {
  systemctl show ollama.service --property=Environment --value 2>/dev/null | tr ' ' '\n' | sed -n 's/^"\{0,1\}OLLAMA_ORIGINS=\(.*\)$/\1/p' | tr -d '"' | tail -n 1 || true
}

write_service_dropin() {
  local value="$1"
  need_root "save ${DROPIN_FILE} and restart the ollama service"
  $SUDO mkdir -p "$DROPIN_DIR"
  printf '[Service]\nEnvironment="OLLAMA_ORIGINS=%s"\n' "$value" | $SUDO tee "$DROPIN_FILE" >/dev/null
  $SUDO systemctl daemon-reload
}

write_user_env() {
  local value="$1"
  mkdir -p "$CONFIG_DIR"
  printf 'export OLLAMA_ORIGINS="%s"\n' "$value" > "$ENV_FILE"
  touch "$PROFILE_FILE"
  grep -qF "$PROFILE_LINE" "$PROFILE_FILE" || printf '\n%s\n' "$PROFILE_LINE" >> "$PROFILE_FILE"
}

OLLAMA_USER_UNIT="bravest-ollama.service"

write_ollama_user_unit() {
  local value="$1"
  mkdir -p "$USER_UNIT_DIR" "$DATA_DIR"
  cat > "${USER_UNIT_DIR}/${OLLAMA_USER_UNIT}" <<UNIT
[Unit]
Description=Bravest local AI (ollama serve)
After=network-online.target

[Service]
Environment="OLLAMA_ORIGINS=${value}"
ExecStart="${OLLAMA_BIN}" serve
Restart=on-failure
StandardOutput=append:${DATA_DIR}/ollama.log
StandardError=append:${DATA_DIR}/ollama.log

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable "$OLLAMA_USER_UNIT" >/dev/null 2>&1
  systemctl --user restart "$OLLAMA_USER_UNIT" >/dev/null 2>&1
}

restart_ollama() {
  if has_ollama_service; then
    need_root "restart the ollama service"
    $SUDO systemctl restart ollama.service
    return 0
  fi
  if has_user_systemd; then systemctl --user stop "$OLLAMA_USER_UNIT" >/dev/null 2>&1 || true; fi
  pkill -f 'ollama serve' >/dev/null 2>&1 || true
  sleep 1
  mkdir -p "$DATA_DIR"
  if has_user_systemd; then
    write_ollama_user_unit "$1"
    say_ok "Ollama will also start by itself when you log in (systemd user service ${OLLAMA_USER_UNIT})."
  else
    OLLAMA_ORIGINS="$1" nohup "$OLLAMA_BIN" serve >"${DATA_DIR}/ollama.log" 2>&1 &
    say_warn "No systemd user session: Ollama will not start by itself after a reboot. Run 'ollama serve' or this setup again then."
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
  mkdir -p "$DATA_DIR"
  printf 'runtime=%s\nmodel=%s\nupdated=%s\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "${DATA_DIR}/setup-state"
}

state_model() {
  if [ -f "${DATA_DIR}/setup-state" ]; then sed -n 's/^model=//p' "${DATA_DIR}/setup-state" | head -n 1; fi
  return 0
}

ollama_has_model() {
  curl -s --max-time 10 "${OLLAMA_URL}/api/tags" 2>/dev/null | grep -q "\"name\":\"$1\""
}

install_ollama() {
  say_info "Ollama is not installed yet. Bravest will run the official installer:"
  say_info "  curl -fsSL https://ollama.com/install.sh | sh"
  say_info "It asks for your password (sudo) to install to /usr/local and create an 'ollama' service."
  confirm "Install Ollama now?" || fail_with "Ollama was not installed" "Run this setup again when you are ready."
  curl -fsSL https://ollama.com/install.sh | sh
  find_ollama || fail_with "Ollama install could not be confirmed" "See https://docs.ollama.com/linux then run this setup again."
}

setup_ollama() {
  say_step "Checking for Ollama"
  if find_ollama; then
    say_ok "Ollama is already installed: ${OLLAMA_BIN}"
  else
    install_ollama
    say_ok "Ollama installed: ${OLLAMA_BIN}"
  fi

  say_step "Letting the Bravest extension talk to Ollama (OLLAMA_ORIGINS)"
  local current merged
  if has_ollama_service; then
    current="$(current_service_origins)"
    merged="$(merge_origins "$current")"
    write_service_dropin "$merged"
    say_ok "Saved in ${DROPIN_FILE}"
  else
    current="${OLLAMA_ORIGINS:-}"
    merged="$(merge_origins "$current")"
    write_user_env "$merged"
    say_ok "Saved in ${ENV_FILE} (loaded from ${PROFILE_FILE})"
    say_info "No ollama system service found, so Bravest starts 'ollama serve' for you."
  fi
  say_info "OLLAMA_ORIGINS = ${merged}"
  say_info "Only browser extensions are added. Websites still cannot use your Ollama."

  say_step "Restarting Ollama so the change takes effect"
  restart_ollama "$merged"
  wait_for_url "${OLLAMA_URL}/api/version" 90 "waiting for Ollama" || fail_with "Ollama did not start" "Try: sudo systemctl restart ollama   then run this setup again." "Logs: journalctl -u ollama --no-pager | tail -n 50"
  local version status
  version="$(curl -s --max-time 5 "${OLLAMA_URL}/api/version" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p' || true)"
  say_ok "Ollama ${version} is running"
  status="$(extension_origin_status "${OLLAMA_URL}/api/tags")"
  if [ "$status" = "200" ]; then say_ok "Browser extensions are allowed in."
  else fail_with "Ollama is refusing browser extensions (HTTP ${status})" "If Ollama runs in Docker or as a snap, set OLLAMA_ORIGINS='${merged}' in that environment." "Then run this setup again."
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
  if [ "$TIER_OLLAMA" != "$DEFAULT_EXTENSION_MODEL" ]; then say_info "Bravest picks an installed model automatically. To be sure, choose ${TIER_OLLAMA} in the popup > Engine tab."; fi
  return 0
}

LLAMA_BIN=""
find_llama_server() {
  LLAMA_BIN=""
  local c
  for c in "$(command -v llama-server 2>/dev/null || true)" /home/linuxbrew/.linuxbrew/bin/llama-server; do
    if [ -n "$c" ] && [ -x "$c" ]; then LLAMA_BIN="$c"; return 0; fi
  done
  c="$(find "${DATA_DIR}/llama.cpp" -type f -name llama-server 2>/dev/null | head -n 1 || true)"
  if [ -n "$c" ] && [ -x "$c" ]; then LLAMA_BIN="$c"; return 0; fi
  return 1
}

llama_release_flavor() {
  local arch="x64"
  case "$ARCH" in aarch64|arm64) arch="arm64" ;; esac
  if ldconfig -p 2>/dev/null | grep -q 'libvulkan\.so\.1'; then printf 'ubuntu-vulkan-%s' "$arch"
  elif [ "$arch" = "arm64" ]; then printf 'ubuntu-arm64'
  else printf 'ubuntu-x64'; fi
}

install_llamacpp_from_release() {
  local flavor url tmp
  flavor="$(llama_release_flavor)"
  url="$(curl -fsSL -H 'User-Agent: bravest-setup' 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15' \
    | grep -o '"browser_download_url": *"[^"]*"' | sed 's/.*"\(https[^"]*\)"/\1/' \
    | grep -E "/llama-b[0-9]+-bin-${flavor}\.tar\.gz$" | head -n 1 || true)"
  [ -n "$url" ] || fail_with "Could not find a llama.cpp build for ${flavor}" "Install llama.cpp yourself (https://github.com/ggml-org/llama.cpp/blob/master/docs/install.md) and run this setup again."
  say_info "Downloading ${url##*/} from github.com/ggml-org/llama.cpp ..."
  tmp="$(mktemp -d)"
  curl -fL --progress-bar -o "${tmp}/llama.tar.gz" "$url"
  rm -rf "${DATA_DIR}/llama.cpp"
  mkdir -p "${DATA_DIR}/llama.cpp"
  tar -xzf "${tmp}/llama.tar.gz" -C "${DATA_DIR}/llama.cpp"
  rm -rf "$tmp"
}

llama_args() {
  local help
  help="$("$LLAMA_BIN" --help 2>&1 || true)"
  LLAMA_ARGS=(-hf "$TIER_HF" --host 127.0.0.1 --port "$LLAMA_PORT" -c 8192)
  if printf '%s' "$help" | grep -q -- '--fit'; then LLAMA_ARGS+=(--fit on); fi
}

has_user_systemd() { has_systemd && systemctl --user show-environment >/dev/null 2>&1; }

write_llama_user_unit() {
  local exec_line="" a
  for a in "$LLAMA_BIN" "${LLAMA_ARGS[@]}"; do exec_line="${exec_line:+$exec_line }\"${a}\""; done
  mkdir -p "$USER_UNIT_DIR" "$DATA_DIR"
  cat > "${USER_UNIT_DIR}/${LLAMA_UNIT}" <<EOF
[Unit]
Description=Bravest local AI (llama.cpp llama-server)
After=network-online.target

[Service]
ExecStart=${exec_line}
Restart=on-failure
StandardOutput=append:${DATA_DIR}/llama-server.log
StandardError=append:${DATA_DIR}/llama-server.log

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now "$LLAMA_UNIT" >/dev/null 2>&1
}

setup_llamacpp() {
  case "$TIER_HF" in */*) ;; *) fail_with "For llama.cpp, --model must be a Hugging Face repo like ggml-org/Qwen3-1.7B-GGUF:Q4_K_M" ;; esac
  say_step "Checking for llama.cpp (llama-server)"
  if find_llama_server; then say_ok "Found: ${LLAMA_BIN}"
  else
    confirm "Install llama.cpp now (no password needed)?" || fail_with "llama.cpp was not installed" "Run this setup again when you are ready."
    if command -v brew >/dev/null 2>&1; then brew install llama.cpp; else install_llamacpp_from_release; fi
    find_llama_server || fail_with "llama.cpp install could not be confirmed" "See https://github.com/ggml-org/llama.cpp/blob/master/docs/install.md"
    say_ok "Installed: ${LLAMA_BIN}"
  fi

  say_step "Starting llama-server on port ${LLAMA_PORT}"
  if has_user_systemd; then systemctl --user stop "$LLAMA_UNIT" >/dev/null 2>&1 || true; fi
  pkill -x llama-server >/dev/null 2>&1 || true
  sleep 1
  if url_ok "${LLAMA_URL}/health" 2; then fail_with "Another program is already using port ${LLAMA_PORT}" "Close the other program that uses port ${LLAMA_PORT}, then run this setup again."; fi
  llama_args
  say_info "llama-server ${LLAMA_ARGS[*]}"
  mkdir -p "$DATA_DIR"
  if [ "$AUTOSTART" = 1 ] && has_user_systemd; then
    write_llama_user_unit
    say_ok "llama-server will also start by itself when you log in (systemd user service ${LLAMA_UNIT})."
  else
    nohup "$LLAMA_BIN" "${LLAMA_ARGS[@]}" >"${DATA_DIR}/llama-server.log" 2>&1 &
    if [ "$AUTOSTART" = 1 ]; then say_warn "No systemd user session: llama-server will not start by itself after a reboot. Run this setup again then."; fi
  fi
  say_info "Log: ${DATA_DIR}/llama-server.log"
  say_info "The first start downloads the model. This can take a few minutes."
  wait_for_url "${LLAMA_URL}/health" 1800 "downloading and loading the model" || fail_with "llama-server did not become ready" "Look at the log: ${DATA_DIR}/llama-server.log"
  say_ok "llama-server is healthy."
  local allow
  allow="$(extension_allow_origin_header "${LLAMA_URL}/health")"
  if [ -n "$allow" ]; then say_ok "Browser extensions are allowed in (CORS: ${allow})."
  else say_warn "The server answered without a CORS header. If Bravest cannot connect, update llama.cpp."; fi

  say_step "Testing a real slop check"
  run_classify_test "${LLAMA_URL}/v1/chat/completions" "$(classify_body_openai)" || fail_with "The model did not answer correctly" "Look at the log: ${DATA_DIR}/llama-server.log"
  say_ok "Model answered: ${TEST_ANSWER} in ${TEST_MS} ms"

  save_state llamacpp "$TIER_HF"
  say_ready "llama.cpp (${LLAMA_URL})" "$TIER_HF" "${TEST_MS} ms per item"
}

remove_models() {
  local target="$1" stem cache
  case "$target" in
    */*)
      stem="${target#*/}"; stem="${stem%%:*}"; stem="${stem%-GGUF}"
      cache="${XDG_CACHE_HOME:-${HOME}/.cache}/llama.cpp"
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

remove_profile_line() {
  [ -f "$PROFILE_FILE" ] || return 0
  local tmp
  tmp="$(mktemp)"
  grep -vF "$PROFILE_LINE" "$PROFILE_FILE" > "$tmp" || true
  cat "$tmp" > "$PROFILE_FILE"
  rm -f "$tmp"
}

remove_service_dropin() {
  [ -f "$DROPIN_FILE" ] || return 0
  need_root "remove ${DROPIN_FILE} and restart the ollama service"
  $SUDO rm -f "$DROPIN_FILE"
  say_ok "Removed ${DROPIN_FILE}. Any OLLAMA_ORIGINS you set in your own files is untouched."
  $SUDO systemctl daemon-reload
  $SUDO systemctl restart ollama.service || true
}

remove_llama_service() {
  if has_user_systemd; then
    systemctl --user disable --now "$LLAMA_UNIT" >/dev/null 2>&1 || true
    systemctl --user disable --now "$OLLAMA_USER_UNIT" >/dev/null 2>&1 || true
    rm -f "${USER_UNIT_DIR}/${OLLAMA_USER_UNIT}"
    rm -f "${USER_UNIT_DIR}/${LLAMA_UNIT}"
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
  pkill -x llama-server >/dev/null 2>&1 || true
  rm -rf "${DATA_DIR}/llama.cpp"
}

do_uninstall() {
  if [ "$DRY_RUN" = 1 ]; then
    say_info "Dry run: would remove ${DROPIN_FILE}, ${ENV_FILE}, the llama.cpp user service, and (with --remove-model) the model."
    printf 'DRYRUN\n'; return 0
  fi
  confirm "Remove the Bravest local AI configuration?" || exit 2
  say_step "Removing Bravest from OLLAMA_ORIGINS"
  remove_service_dropin
  rm -f "$ENV_FILE"
  remove_profile_line
  say_ok "Removed ${ENV_FILE} and its line in ${PROFILE_FILE}"

  say_step "Removing the llama.cpp service"
  remove_llama_service
  say_ok "Done."

  if [ "$REMOVE_MODEL" = 1 ]; then
    say_step "Removing downloaded model(s)"
    local target
    target="${MODEL:-$(state_model)}"
    if [ -n "$target" ]; then remove_models "$target"
    else for target in qwen3:0.6b qwen3:1.7b qwen3:4b gemma3:4b; do remove_models "$target"; done; fi
  fi
  rm -f "${DATA_DIR}/setup-state"
  printf '\n  %sDone. Ollama itself is still installed (see https://docs.ollama.com/linux to remove it).%s\n' "$C_GREEN" "$C_OFF"
}

main() {
  banner
  if [ "$UNINSTALL" = 1 ]; then do_uninstall; exit 0; fi
  say_step "Looking at your computer"
  detect_hardware
  say_info "System   : ${DISTRO} (${ARCH})"
  say_info "CPU      : ${CPU_NAME}"
  say_info "Memory   : ${RAM_GB} GB"
  if [ "$VRAM_GB" -gt 0 ]; then say_info "GPU      : ${GPU_NAME} (${VRAM_GB} GB VRAM)"; else say_info "GPU      : ${GPU_NAME}"; fi
  say_info "Free disk: ${FREE_DISK_GB} GB"
  choose_tier
  say_step "The plan"
  print_plan
  if [ "$DRY_RUN" = 1 ]; then printf '\n  %sDry run: nothing was changed.%s\nDRYRUN\n' "$C_YELLOW" "$C_OFF"; exit 0; fi
  confirm "Go ahead?" || { say_info "Cancelled. Nothing was changed."; exit 2; }
  if [ "$RUNTIME" = "llamacpp" ]; then setup_llamacpp; else setup_ollama; fi
}

main

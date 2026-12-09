#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
port=${GATEWAY_PORT:-$(tr -d '\r' < .env 2>/dev/null | sed -n 's/^GATEWAY_PORT=\([0-9]*\)$/\1/p' || true)}
ngrok_domain=${NGROK_DOMAIN:-$(tr -d '\r' < .env 2>/dev/null | sed -n 's/^NGROK_DOMAIN=\([^[:space:]#]*\)$/\1/p' || true)}
gateway="http://127.0.0.1:${port:-3000}"

gateway_ready() {
  curl -fsS --max-time 2 "$gateway/health" 2>/dev/null |
    python3 -c 'import json, sys; sys.exit(json.load(sys.stdin).get("service") != "api-gateway")' 2>/dev/null
}

if ! gateway_ready; then
  echo "Đang khởi động các container FinVault hiện có..." >&2
  docker compose start
  for attempt in {1..30}; do
    gateway_ready && break
    sleep 1
  done
  gateway_ready || { echo "Gateway chưa sẵn sàng ở $gateway/health. Kiểm tra stack FinVault." >&2; exit 1; }
fi

agent=$(command -v ngrok || true)
if [[ -z "$agent" ]]; then
  agent="$HOME/.local/bin/ngrok"
  if [[ ! -x "$agent" ]]; then
    archive=$(mktemp)
    trap 'rm -f "$archive"' EXIT
    curl -fsSL https://bin.ngrok.com/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz -o "$archive"
    mkdir -p "$(dirname "$agent")"
    tar -xzf "$archive" -C "$(dirname "$agent")" ngrok
  fi
fi

config_dir=${XDG_CONFIG_HOME:-$HOME/.config}
if [[ -z "${NGROK_AUTHTOKEN:-}" ]] && ! grep -qsE '^[[:space:]]*authtoken:[[:space:]]*[^[:space:]#]' "$config_dir/ngrok/ngrok.yml" "$HOME/.ngrok2/ngrok.yml"; then
  read -rsp 'Dán authtoken từ dashboard.ngrok.com rồi nhấn Enter (nhập ẩn): ' NGROK_AUTHTOKEN
  echo
  export NGROK_AUTHTOKEN
fi

ngrok_args=(http "$gateway" --log=stdout --log-format=json)
if [[ -n "$ngrok_domain" ]]; then
  ngrok_args=(http --url="$ngrok_domain" "$gateway" --log=stdout --log-format=json)
fi

"$agent" "${ngrok_args[@]}" | python3 -uc '
import json, sys
for line in sys.stdin:
    entry = json.loads(line)
    url = entry.get("url", "")
    if entry.get("msg") == "started tunnel" and url.startswith("https://"):
        print("IPN URL cho VNPAY:", url.rstrip("/") + "/api/payments/topups/vnpay/ipn")
        print("Giữ terminal này mở. Nhấn Ctrl+C để đóng tunnel.")
    elif entry.get("lvl") in ("warn", "eror", "error", "crit"):
        print(entry.get("msg"), entry.get("err", ""), file=sys.stderr)
'

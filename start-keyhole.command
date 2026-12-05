#!/bin/zsh
# Double-click launcher for macOS: starts Keyhole locally with Electrum routed through Tor, then
# opens it. Start Tor first (Tor Browser, or the Tor service). Stop Keyhole with Ctrl+C or by
# closing this window.

cd "$(dirname "$0")" || exit 1
PORT=5199
URL="http://localhost:$PORT"

# Already running? Just open it.
if nc -z localhost $PORT 2>/dev/null; then
  echo "Keyhole is already running at $URL"
  open "$URL"
  exit 0
fi

# Use whichever Tor proxy is up: Tor Browser listens on 9150 while it's open; the Tor service, or an
# app's built-in Tor such as Sparrow's while it runs, on 9050.
if [[ -n "$KEYHOLE_TOR_PROXY" ]]; then
  echo "Using Tor proxy $KEYHOLE_TOR_PROXY"
elif nc -z 127.0.0.1 9150 2>/dev/null; then
  export KEYHOLE_TOR_PROXY=127.0.0.1:9150
  echo "Using Tor Browser's proxy (127.0.0.1:9150). Keep Tor Browser open while scanning."
elif nc -z 127.0.0.1 9050 2>/dev/null; then
  export KEYHOLE_TOR_PROXY=127.0.0.1:9050
  echo "Using the Tor proxy on 127.0.0.1:9050 (the Tor service, or an app's built-in Tor such as Sparrow's)."
  echo "If that's an app's Tor, it stops when you quit the app."
else
  echo "⚠️  Tor isn't running (nothing on port 9150 or 9050)."
  echo "   Open Tor Browser, start the Tor service, or open Sparrow if it uses its built-in Tor."
  echo "   Until then Electrum scans fail; nothing leaks."
  echo
fi

# Node 22.12+ is required. Use nvm if it's installed; otherwise the node on PATH.
if [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  source "$NVM_DIR/nvm.sh"
  nvm use 22 >/dev/null 2>&1 || nvm use node >/dev/null 2>&1
fi
if ! command -v node >/dev/null; then
  echo "Node.js isn't installed. Install Node 22.12 or newer from https://nodejs.org and try again."
  exit 1
fi
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)'; then
  echo "Keyhole needs Node.js 22.12 or newer; this is $(node -v). Install a newer one from https://nodejs.org."
  exit 1
fi

[[ -d node_modules ]] || npm install || exit 1

# Open the browser once the server is up.
( until nc -z localhost $PORT 2>/dev/null; do sleep 0.5; done; open "$URL" ) &

echo "Starting Keyhole at $URL (Ctrl+C to stop)…"
# KEYHOLE_TOR=1 sends every Electrum server through Tor, not just .onion addresses.
KEYHOLE_TOR=1 exec npm run dev

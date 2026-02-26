#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

log() {
  printf '[setup] %s\n' "$1"
}

warn() {
  printf '[setup] WARNING: %s\n' "$1"
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf '[setup] ERROR: missing required command: %s\n' "$1"
    exit 1
  fi
}

log "Checking required tools..."
require_cmd node
require_cmd npm
require_cmd python3

node_major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
if [ "${node_major:-0}" -lt 20 ]; then
  warn "Detected Node $(node -v). Node 20+ is recommended for Vite 7."
fi

if ! command -v pdflatex >/dev/null 2>&1; then
  warn "pdflatex not found. PDF compile will fail until TeX is installed."
fi

log "Installing frontend dependencies..."
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

if [ ! -d .venv ]; then
  log "Creating Python virtual environment at .venv..."
  python3 -m venv .venv
fi

log "Installing backend dependencies..."
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
deactivate

log "Preparing local data directories..."
mkdir -p data/Tailored/current

if [ ! -f .env ]; then
  cp .env.example .env
  log "Created .env from .env.example. Edit .env if you need OpenAI/Sheets features."
else
  log ".env already exists. Leaving it unchanged."
fi

cat <<'EOF'
[setup] Done.
[setup] Start both services with:
  ./scripts/dev.sh

[setup] Or start separately:
  ./scripts/run_backend.sh
  ./scripts/run_frontend.sh
EOF

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -d .venv ]; then
  echo "[backend] .venv missing. Run ./scripts/setup.sh first."
  exit 1
fi

source .venv/bin/activate

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

mkdir -p "${TAILORED_DIR:-./data/Tailored}" "${CURRENT_DIR:-./data/Tailored/current}"
python backend/server.py

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

./scripts/run_backend.sh &
BACKEND_PID=$!

cleanup() {
  if kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    kill "$BACKEND_PID"
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

sleep 2
if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
  echo "[dev] Backend exited early. Check backend logs."
  exit 1
fi

./scripts/run_frontend.sh

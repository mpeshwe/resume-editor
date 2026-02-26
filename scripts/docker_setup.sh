#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v docker >/dev/null 2>&1; then
  echo "[docker_setup] docker is not installed."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "[docker_setup] docker compose is not available."
  exit 1
fi

docker compose up --build -d

cat <<'EOF'
[docker_setup] Services started.
[docker_setup] Frontend: http://localhost:5173
[docker_setup] Backend:  http://localhost:5000
[docker_setup] Stop with: ./scripts/docker_stop.sh
EOF

#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${WEB_DIR}/../.." && pwd)"

echo "=== 1. Frontend typecheck ==="
npm --prefix "${WEB_DIR}" run typecheck

echo "=== 2. Frontend lint (zero warnings) ==="
npm --prefix "${WEB_DIR}" run lint -- --max-warnings=0

echo "=== 3. Frontend tests ==="
npm --prefix "${WEB_DIR}" test

echo "=== 4. Frontend production build ==="
npm --prefix "${WEB_DIR}" run build

echo "=== 5. Git diff --check ==="
git -C "${REPO_ROOT}" diff --check

echo "=== 6. Git status ==="
git -C "${REPO_ROOT}" status --short

echo "=== Validation passed ==="

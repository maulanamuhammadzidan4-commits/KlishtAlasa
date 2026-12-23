#!/usr/bin/env bash
# Consolidated M5 backend validation. Uses a throwaway database only.
# Usage: services/api/scripts/validate_m5.sh [python-with-project-deps]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PY="${1:-${PYTHON:-python3}}"
API="$ROOT/services/api"
step() { printf '\n=== %s ===\n' "$1"; }

cd "$API"
export PYTHONPATH="$API"
export KLISHTALASA_AI_ENABLED=false
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
export KLISHTALASA_DATABASE_URL="sqlite:///$TMP/validate.db"

step "1/6 migration: single head, empty database -> pl01"
heads="$("$PY" -m alembic heads | grep -c '(head)')"
[ "$heads" = "1" ] || { echo "expected exactly one Alembic head, found $heads"; exit 1; }
"$PY" -m alembic upgrade head
"$PY" -m alembic current | grep -q "pl01 (head)" || { echo "head is not pl01"; exit 1; }

step "2/6 migration: models match migrations (alembic check)"
"$PY" -m alembic check

step "3/6 migration: downgrade to pt01 and upgrade again"
"$PY" -m alembic downgrade pt01
"$PY" -m alembic upgrade head

step "4/6 targeted tests: policies + migrations"
"$PY" -m pytest -q tests/test_policies.py tests/test_migrations.py

step "5/6 full backend test suite"
"$PY" -m pytest -q

step "6/6 git diff --check and git status"
cd "$ROOT"
git diff --check
git diff --cached --check
git status --short
echo
echo "VALIDATION PASSED"

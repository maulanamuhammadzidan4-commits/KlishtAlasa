#!/usr/bin/env bash
# Consolidated M4 validation: migration checks, targeted tests, full backend suite,
# git diff --check and git status. Exit code is non-zero on the first failure.
#
# Usage: services/api/scripts/validate_m4.sh [python-with-project-deps]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PY="${1:-${PYTHON:-python3}}"
API="$ROOT/services/api"
step() { printf '\n=== %s ===\n' "$1"; }

cd "$API"
export PYTHONPATH="$API"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
export KLISHTALASA_DATABASE_URL="sqlite:///$TMP/validate.db"

step "1/6 migration: single head and empty database -> head"
heads="$("$PY" -m alembic heads | grep -c '(head)')"
[ "$heads" = "1" ] || { echo "expected exactly one Alembic head, found $heads"; exit 1; }
"$PY" -m alembic upgrade head
"$PY" -m alembic current | grep -q "pt01 (head)" || { echo "head is not pt01"; exit 1; }

step "2/6 migration: models match migrations (alembic check)"
"$PY" -m alembic check

step "3/6 migration: downgrade to ai03 and upgrade again"
"$PY" -m alembic downgrade ai03
"$PY" -m alembic upgrade head

step "4/6 targeted tests: achievements + migrations"
"$PY" -m pytest -q tests/test_achievements.py tests/test_migrations.py

step "5/6 full backend test suite"
"$PY" -m pytest -q

step "6/6 git diff --check and git status"
cd "$ROOT"
git diff --check
git diff --cached --check
git status --short
echo
echo "VALIDATION PASSED"

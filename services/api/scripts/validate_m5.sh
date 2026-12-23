#!/usr/bin/env bash
# Consolidated M5 backend validation. Uses throwaway databases only.
# Usage: services/api/scripts/validate_m5.sh [python-with-project-deps]
#
# validate_m4.sh asserts that the head is pt01, so it is a statement about the M4
# tree. It is left unchanged and run here against a snapshot of the M4 baseline.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PY="${1:-${PYTHON:-python3}}"
case "$PY" in */*) PY="$(cd "$(dirname "$PY")" && pwd)/$(basename "$PY")" ;; esac
API="$ROOT/services/api"
M4_BASELINE=9fe603ea3cb359d40f5242d43a51d3fe4fa08b41
step() { printf '\n=== %s ===\n' "$1"; }

export KLISHTALASA_AI_ENABLED=false
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

step "1/7 historical M4 validation, on the M4 baseline snapshot"
git clone -q --shared --no-checkout "$ROOT" "$TMP/m4"
git -C "$TMP/m4" checkout -q --detach "$M4_BASELINE"
"$TMP/m4/services/api/scripts/validate_m4.sh" "$PY"

cd "$API"
export PYTHONPATH="$API"
export KLISHTALASA_DATABASE_URL="sqlite:///$TMP/validate.db"

step "2/7 migration: single head, empty database -> pl02"
heads="$("$PY" -m alembic heads | grep -c '(head)')"
[ "$heads" = "1" ] || { echo "expected exactly one Alembic head, found $heads"; exit 1; }
"$PY" -m alembic upgrade head
"$PY" -m alembic current | grep -q "pl02 (head)" || { echo "head is not pl02"; exit 1; }

step "3/7 migration: models match migrations (alembic check)"
"$PY" -m alembic check

step "4/7 migration: downgrade to pl01, to pt01, and upgrade again"
"$PY" -m alembic downgrade pl01
"$PY" -m alembic downgrade pt01
"$PY" -m alembic upgrade head

step "5/7 targeted tests: contract, policies, overrides, migrations"
"$PY" -m pytest -q tests/test_policy_contract.py tests/test_policies.py \
    tests/test_policy_overrides.py tests/test_migrations.py

step "6/7 full backend test suite"
"$PY" -m pytest -q

step "7/7 repository checks: apps/ untouched, historical scripts unchanged, clean diff"
cd "$ROOT"
git diff --exit-code --stat "$M4_BASELINE" -- apps scripts services/api/scripts/validate_m4.sh
git diff --check "$M4_BASELINE"
git status --short
echo
echo "VALIDATION PASSED"

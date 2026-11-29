#!/usr/bin/env bash
# KostHub — pemeriksaan kesehatan layanan.
# Pemakaian: bash scripts/healthcheck.sh [BASE_URL]
# Keluar dengan kode nonzero bila ada pemeriksaan yang gagal.

set -uo pipefail

BASE_URL="${1:-${BASE_URL:-http://127.0.0.1:8000}}"
FAILED=0

check() {
  local name="$1" url="$2" expected="$3" code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "${url}" 2>/dev/null || true)"
  if [[ "${code}" == "${expected}" ]]; then
    printf 'PASS  %-10s %s (HTTP %s)\n' "${name}" "${url}" "${code}"
  else
    printf 'FAIL  %-10s %s (HTTP %s, diharapkan %s)\n' "${name}" "${url}" "${code:-000}" "${expected}"
    FAILED=1
  fi
}

check health    "${BASE_URL}/api/health"    200
check dashboard "${BASE_URL}/api/dashboard" 401

if [[ "${FAILED}" -ne 0 ]]; then
  echo "Hasil: FAIL"
  exit 1
fi
echo "Hasil: PASS"

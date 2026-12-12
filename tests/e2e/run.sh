#!/usr/bin/env bash
# Headless walkthrough of every player + admin flow against a FAKE backend
# (Playwright intercepts all Supabase calls). Also asserts every RPC is called
# with exactly the parameter names the SQL functions declare (BAD SIGNATURES: [])
# and that only /admin pages send the x-admin-device header.
# One-time: pip install playwright && python -m playwright install --with-deps chromium
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p tests/e2e/shots
VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_test npx vite build --outDir /tmp/dumpling-e2e >/dev/null
DIST=/tmp/dumpling-e2e python3 tests/e2e/serve.py & SRV=$!
trap 'kill $SRV' EXIT
sleep 1
python3 tests/e2e/mock_e2e.py

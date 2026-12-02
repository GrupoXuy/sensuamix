#!/bin/sh
# SensuaMix Phase 3: local, credential-free launch smoke checks.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT"

command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js is required." >&2; exit 1; }

node --check --input-type=module < sensuamix-admin.js
node --check --input-type=module < sensuamix-customer.js
sh -n scripts/build.sh

node --input-type=module <<'NODE'
import fs from 'node:fs';
import assert from 'node:assert/strict';

const admin = fs.readFileSync('sensuamix-admin.js', 'utf8');
const customer = fs.readFileSync('sensuamix-customer.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const build = fs.readFileSync('scripts/build.sh', 'utf8');

const checks = [
  ['Admin panel exposes the Financeiro section', /cashflow\s*:\s*['"]Financeiro['"]/.test(admin)],
  ['Admin panel includes manual cash sales', /cash_manual_sales/.test(admin)],
  ['Admin panel includes expense records', /cash_expenses/.test(admin)],
  ['Admin panel includes PDF report generation', /generateCashPdf/.test(admin)],
  ['Customer profile is loaded by authenticated user ID', /customer_profiles[\s\S]{0,180}\.eq\(['"]id['"],\s*u\.id\)/.test(customer)],
  ['Customer orders are scoped to the logged-in customer', /orders[\s\S]{0,180}\.eq\(['"]customer_id['"],\s*u\.id\)/.test(customer)],
  ['Customer history includes payment receipts', /order_payment_receipts/.test(customer)],
  ['Homepage includes Suh entrance video', /id=['"]suh-entrance['"]/.test(html)],
  ['Age gate is hidden on admin/account routes', /data-sensuamix-route=['"]admin['"][\s\S]{0,160}#ageGate/.test(html)],
  ['Build requires Supabase URL and publishable key', /SUPABASE_URL[\s\S]{0,100}SUPABASE_PUBLISHABLE_KEY/.test(build)],
  ['Build verifies approved media archive checksum', /MEDIA_ARCHIVE_SHA256[\s\S]{0,260}sha256sum/.test(build)]
];

for (const [label, ok] of checks) {
  if (!ok) {
    console.error('FAIL:', label);
    process.exitCode = 1;
  } else {
    console.log('PASS:', label);
  }
}
if (process.exitCode) process.exit(process.exitCode);
console.log('SensuaMix Phase 3 smoke checks passed.');
NODE

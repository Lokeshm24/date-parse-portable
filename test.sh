#!/usr/bin/env bash
# Runs date-parse-portable on the files in fixtures/ and compares the exact output.
HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/date-parse-portable.js"
PASS=0
FAILS=0

ok() { PASS=$((PASS + 1)); echo "ok: $1"; }
bad() { FAILS=$((FAILS + 1)); echo "FAIL: $1"; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp "$HERE"/fixtures/* "$TMP"/
# binary fixture is made here, so the repo stays plain text
printf 'new Date("2026-12-31 10:00")\000\001\002' > "$TMP/binary.js"

# 1. full scan matches the expected text
(cd "$TMP" && node "$TOOL" .) > "$TMP.out" 2>&1
CODE=$?
if diff -u "$HERE/expected-scan.txt" "$TMP.out" > "$TMP.diff"; then ok "scan output matches expected-scan.txt"; else bad "scan output differs"; echo "--- actual ---"; cat "$TMP.diff"; fi
[ "$CODE" = "0" ] && ok "scan without --fail exits 0" || bad "scan exit code was $CODE"

# 2. --fail exits 1 when risky strings exist
(cd "$TMP" && node "$TOOL" . --fail) > /dev/null 2>&1
[ "$?" = "1" ] && ok "--fail exits 1 on risky strings" || bad "--fail did not exit 1"

# 3. --fail exits 0 on the safe file alone
node "$TOOL" "$HERE/fixtures/safe.js" --fail > "$TMP.safe" 2>&1
[ "$?" = "0" ] && grep -q "risky: 0" "$TMP.safe" && ok "safe file passes --fail" || bad "safe file failed"

# 4. --check, one string
node "$TOOL" --check "2026-12-31 10:00" > "$TMP.check" 2>&1
grep -q 'RISKY: space instead of T' "$TMP.check" && grep -q 'fix: "2026-12-31T10:00"' "$TMP.check" && ok "--check names the problem and the fix" || { bad "--check output"; cat "$TMP.check"; }

# 5. --check on a spec string
node "$TOOL" --check "2026-12-31T10:00:00Z" 2>&1 | grep -q 'SAFE' && ok "--check marks a spec string SAFE" || bad "--check SAFE"

# 6. binary file is skipped, not scanned
grep -q 'skipped binary.js (binary)' "$TMP.out" && ok "binary file skipped" || bad "binary file not skipped"

# 7. bad usage exits 2, missing path exits 2
node "$TOOL" /no/such/dir > /dev/null 2>&1
[ "$?" = "2" ] && ok "missing path exits 2" || bad "missing path exit code"

# 8. a read-only scan changes nothing
(cd "$HERE" && cat fixtures/*) > "$TMP.a"
node "$TOOL" "$HERE/fixtures" > /dev/null 2>&1
(cd "$HERE" && cat fixtures/*) > "$TMP.b"
cmp -s "$TMP.a" "$TMP.b" && ok "fixtures unchanged after scan" || bad "fixtures changed"

rm -f "$TMP.out" "$TMP.diff" "$TMP.safe" "$TMP.check" "$TMP.a" "$TMP.b"
if [ "$FAILS" = "0" ]; then echo "TESTS PASSED: $PASS"; exit 0; fi
echo "TESTS FAILED: $FAILS"
exit 1

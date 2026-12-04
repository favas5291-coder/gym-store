#!/usr/bin/env bash
set -uo pipefail
failed=0
for trial in 1 2 3 4 5; do
  if ! GYM_RECORD_OUT="test-results/native-android/trial-$trial" node tests/native-android-qa.mjs; then
    failed=$((failed+1))
  fi
done
test "$failed" -eq 0

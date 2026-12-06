#!/usr/bin/env bash
set -u
root=$PWD
export SHOPPABLE_TLS_KEY="$root/tls/fixture.key" SHOPPABLE_TLS_CERT="$root/tls/fixture.crt"
export GYMDROBE_TEST_CERT_PIN
GYMDROBE_TEST_CERT_PIN=$(openssl x509 -in "$SHOPPABLE_TLS_CERT" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64 -A)
export TEST_ARTIFACTS="$root/results/journey" QA_FROZEN_API=https://127.0.0.1:4474/api
for port in 4474 4475 4476; do adb reverse "tcp:$port" "tcp:$port"; done
status=0
if [[ "$QA_ROUND" = 0 ]]; then
  (cd app && node "$root/harness/tests/scoped-android/shop-flow.mjs" --android)
  exit $?
fi
# Every fresh emulator needs Chrome configured with the fixture certificate
# and first-launch onboarding dismissed before timed routes begin.
(cd app && node --input-type=module -e "const d=await import('../harness/tests/scoped-android/qa-android-driver.mjs');const {browser}=await d.launchChrome('https://127.0.0.1:4476/robots.txt');await browser.close()") || exit 1

start_chrome() {
  adb shell am force-stop com.android.chrome || return 1
  adb shell am start -W -a android.intent.action.VIEW -d "$SHOPPABLE_ORIGIN/robots.txt" -p com.android.chrome || return 1
  adb forward tcp:9245 localabstract:chrome_devtools_remote || return 1
  for _ in $(seq 1 30); do
    if curl --max-time 1 -fsS "$SHOPPABLE_CDP/json/version" 2>/dev/null | jq -e '.webSocketDebuggerUrl' >/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}

export SHOPPABLE_CDP=http://127.0.0.1:9245 SHOPPABLE_PROFILE=android390
export SHOPPABLE_TRIALS=1 SHOPPABLE_TIMEOUT=45000 SHOPPABLE_PREVIEWS="$root/app/src/utils/cataloguePhotoPreviews.json"
for round in "${QA_ROUND:?missing round}"; do
  export SHOPPABLE_FIRST_TRIAL=$round
  arms=(app baseline)
  if [[ $round = 2 ]]; then arms=(baseline app); fi
  routes=(shop department filter home search product typing cart checkout)
  if [[ "$QA_HOME_TRACE" = true ]]; then
    routes=(home)
    export SHOPPABLE_TRACE=1
  fi
  for route in "${routes[@]}"; do
    export SHOPPABLE_ROUTES=$route
    for arm in "${arms[@]}"; do
      port=4475
      if [[ "$arm" = app ]]; then port=4476; fi
      export SHOPPABLE_ORIGIN="https://127.0.0.1:$port"
      SHOPPABLE_REVISION=$(git -C "$arm" rev-parse HEAD)
      export SHOPPABLE_REVISION
      base="$root/results/timing-$arm"
      ok=0
      for attempt in 1 2; do
        export SHOPPABLE_OUTPUT="$base/round-$round-$route-attempt-$attempt"
        mkdir -p "$SHOPPABLE_OUTPUT"
        if start_chrome && timeout 200 node "$root/harness/tests/shoppable-browser.mjs"; then
          cat "$SHOPPABLE_OUTPUT/$SHOPPABLE_REVISION-$SHOPPABLE_PROFILE.jsonl" >> "$base/qualified.jsonl"
          ok=1
          break
        fi
        adb shell dumpsys meminfo com.android.chrome > "$SHOPPABLE_OUTPUT/android-memory.txt" || true
      done
      if [[ $ok = 0 ]]; then status=1; fi
    done
  done
done
exit "$status"

#!/usr/bin/env bash
set -u
root=$PWD
export SHOPPABLE_TLS_KEY="$root/tls/fixture.key" SHOPPABLE_TLS_CERT="$root/tls/fixture.crt"
export GYMDROBE_TEST_CERT_PIN
GYMDROBE_TEST_CERT_PIN=$(openssl x509 -in "$SHOPPABLE_TLS_CERT" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64 -A)
export TEST_ARTIFACTS="$root/results/journey" QA_FROZEN_API=https://127.0.0.1:4474/api
for port in 4474 4475 4476; do adb reverse "tcp:$port" "tcp:$port"; done
status=0
(cd app && node "$root/harness/tests/scoped-android/shop-flow.mjs" --android) || status=1
for arm in baseline app; do
 port=4475
 if [[ "$arm" = app ]]; then port=4476; fi
 revision=$(git -C "$arm" rev-parse HEAD)
 adb shell am start -W -a android.intent.action.VIEW -d "https://127.0.0.1:$port/robots.txt" -p com.android.chrome
 adb forward tcp:9245 localabstract:chrome_devtools_remote
 export SHOPPABLE_ORIGIN="https://127.0.0.1:$port" SHOPPABLE_REVISION="$revision" SHOPPABLE_PROFILE=android390
 export SHOPPABLE_CDP=http://127.0.0.1:9245 SHOPPABLE_OUTPUT="$root/results/timing-$arm"
 export SHOPPABLE_TRIALS=3 SHOPPABLE_PREVIEWS="$root/app/src/utils/cataloguePhotoPreviews.json"
 node "$root/harness/tests/shoppable-browser.mjs" || status=1
done
exit "$status"

#!/usr/bin/env bash
set -euo pipefail
root=$PWD
fixture="$root/harness/tests/shoppable-server.mjs"
mkdir -p "$root/results" "$root/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' -addext 'subjectAltName=IP:127.0.0.1,DNS:localhost' -keyout "$root/tls/fixture.key" -out "$root/tls/fixture.crt" >/dev/null 2>&1
export SHOPPABLE_TLS_KEY="$root/tls/fixture.key" SHOPPABLE_TLS_CERT="$root/tls/fixture.crt"
export NODE_EXTRA_CA_CERTS="$SHOPPABLE_TLS_CERT" VITE_API_URL=https://127.0.0.1:4474/api VITE_SITE_URL=https://www.gymdrobe.com
node "$fixture" 4474 > "$root/results/api.log" 2>&1 &
for attempt in $(seq 1 30); do
 if curl -fsS --cacert "$SHOPPABLE_TLS_CERT" "$VITE_API_URL/products" -o /dev/null; then break; fi
 sleep 1
done
for arm in baseline app; do
 (cd "$arm" && npm ci && npm run build) > "$root/results/$arm-build.log" 2>&1 || { tail -30 "$root/results/$arm-build.log"; exit 1; }
done
(cd app && npm install --no-save --package-lock=false --ignore-scripts playwright@1.62.1)
ln -s "$root/app/node_modules" "$root/harness/node_modules"
node "$fixture" 4475 "$root/baseline/dist" > "$root/results/baseline-server.log" 2>&1 &
node "$fixture" 4476 "$root/app/dist" > "$root/results/final-server.log" 2>&1 &
for port in 4475 4476; do
 curl --retry 8 --retry-connrefused --cacert "$SHOPPABLE_TLS_CERT" --fail --silent "https://127.0.0.1:$port/shop?gender=Men" -o /dev/null
done

#!/bin/bash
set -euo pipefail
umask 077
mode=${1:-test}
if [[ "$mode" == release ]]; then
  : "${DAY_KEYSTORE:?서명 키 저장소 절대 경로}" "${DAY_ALIAS:?서명 키 별칭}" "${DAY_CERT_SHA256:?예상 서명 인증서 SHA-256}" "${DAY_OUTPUT:?새 출력 디렉터리 절대 경로}"
  [[ "$DAY_KEYSTORE" == /* && -f "$DAY_KEYSTORE" && "$DAY_OUTPUT" == /* && ! -e "$DAY_OUTPUT" ]]
  [[ "$DAY_CERT_SHA256" =~ ^[[:xdigit:]]{64}$ ]]
elif [[ "$mode" != test ]]; then
  echo "bash android/build.sh [test|release]" >&2
  exit 2
fi
cd "$(dirname "$0")"
tools=${TOOLS:-$ANDROID_HOME/build-tools/35.0.0}
sdk=${SDK_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
if [ -n "${ECJ:-}" ]; then
 java -jar "$ECJ" -1.8 -proc:none -bootclasspath "$sdk:$tools/core-lambda-stubs.jar" -d "$dir" Gateway.java
else
 javac -source 8 -target 8 -bootclasspath "$sdk:$tools/core-lambda-stubs.jar" -d "$dir" Gateway.java
fi
"$tools/d8" --lib "$sdk" --min-api 28 --output "$dir" "$dir"/kr/daycenter/sms/*.class
"$tools/aapt" package -M AndroidManifest.xml -I "$sdk" -F "$dir/app.apk"
(cd "$dir" && "$tools/aapt" add app.apk classes.dex)
"$tools/zipalign" 4 "$dir/app.apk" "$dir/aligned.apk"
if [[ "$mode" == release ]]; then
  # apksigner prompts for credentials. Never include passwords in command arguments.
  "$tools/apksigner" sign --ks "$DAY_KEYSTORE" --ks-key-alias "$DAY_ALIAS" --out "$dir/signed.apk" "$dir/aligned.apk"
  TOOLS="$tools" bash verify.sh "$dir/signed.apk" "$DAY_CERT_SHA256"
  mkdir -m 700 -- "$DAY_OUTPUT"
  install -m 600 "$dir/signed.apk" "$DAY_OUTPUT/daycenter-v0.6.apk"
  (cd "$DAY_OUTPUT" && sha256sum daycenter-v0.6.apk > SHA256SUMS)
else
  keytool -genkeypair -keystore "$dir/test.jks" -storepass android -alias debug -keyalg RSA -dname CN=Test -validity 365
  "$tools/apksigner" sign --ks "$dir/test.jks" --ks-pass pass:android --out daycenter-v0.6.apk "$dir/aligned.apk"
  TOOLS="$tools" bash verify.sh
fi

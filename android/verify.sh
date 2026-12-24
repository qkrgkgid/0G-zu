#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tools=${TOOLS:-$ANDROID_HOME/build-tools/35.0.0}
file=${1:-daycenter-v0.7.apk}
certs=$("$tools/apksigner" verify --verbose --print-certs "$file")
printf '%s\n' "$certs"
if [[ $# -ge 2 ]]; then
  expected=$2
  digest=$(awk '/^Signer #[0-9]+ certificate SHA-256 digest:/ {print $NF}' <<<"$certs")
  if [[ ! "$expected" =~ ^[[:xdigit:]]{64}$ || "${digest,,}" != "${expected,,}" ]]; then
    echo "서명 인증서 SHA-256 불일치" >&2
    exit 1
  fi
fi
"$tools/zipalign" -c 4 "$file"
info=$("$tools/aapt" dump badging "$file")
grep -Fq "package: name='kr.daycenter.sms' versionCode='7' versionName='0.7'" <<<"$info"
grep -Fq "sdkVersion:'28'" <<<"$info"
grep -Fq "targetSdkVersion:'35'" <<<"$info"
grep -Fq "launchable-activity: name='kr.daycenter.sms.Gateway'" <<<"$info"
permissions=$(grep '^uses-permission' <<<"$info" | LC_ALL=C sort)
expected=$(printf "%s\n" "uses-permission: name='android.permission.INTERNET'" "uses-permission: name='android.permission.READ_SMS'" "uses-permission: name='android.permission.SEND_SMS'")
test "$permissions" = "$expected"
tree=$("$tools/aapt" dump xmltree "$file" AndroidManifest.xml)
for flag in allowBackup usesCleartextTraffic; do
  grep -Eq "android:$flag.*=\\(type 0x12\\)0x0$" <<<"$tree"
done
if grep -Eq "android:debuggable.*=\\(type 0x12\\)0xffffffff" <<<"$tree"; then exit 1; fi
sha256sum "$file"
echo '서명·정렬·버전·권한·백업·평문 통신 설정 검사 통과'

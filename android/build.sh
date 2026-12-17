#!/bin/bash
set -eu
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
keytool -genkeypair -keystore "$dir/test.jks" -storepass android -alias debug -keyalg RSA -dname CN=Test -validity 365
"$tools/apksigner" sign --ks "$dir/test.jks" --ks-pass pass:android --out daycenter-v0.6.apk "$dir/aligned.apk"
TOOLS="$tools" bash verify.sh

#!/usr/bin/env bash
# PHOTO ART STUDIO — Android APK build (no Gradle: aapt2 + javac + d8 + apksigner)
set -euo pipefail

SDK=/home/user/.tools/android-sdk
BT=$SDK/build-tools/34.0.0
AJ=$SDK/platforms/android-34/android.jar
PROJ=/home/user/android-build
OUT=$PROJ/out
APK_NAME=PhotoArtStudio.apk

rm -rf "$OUT"
mkdir -p "$OUT/res-flat" "$OUT/classes"

echo "[1/7] compile resources"
"$BT/aapt2" compile --dir "$PROJ/res" -o "$OUT/res.zip"

echo "[2/7] link APK (manifest + resources + assets)"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$AJ" \
  --manifest "$PROJ/AndroidManifest.xml" \
  "$OUT/res.zip" \
  -A "$PROJ/assets" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --auto-add-overlay

echo "[3/7] javac"
javac -encoding UTF-8 -source 8 -target 8 \
  -classpath "$AJ" \
  -d "$OUT/classes" \
  "$PROJ"/src/com/photoartstudio/app/*.java 2>&1 | grep -v "deprecat\|bootstrap\|source value\|target value\|options" || true

# fail if no class files produced
test -f "$OUT/classes/com/photoartstudio/app/MainActivity.class"

echo "[4/7] dex"
if ! "$BT/d8" --release --min-api 24 --lib "$AJ" --output "$OUT" \
     $(find "$OUT/classes" -name '*.class') 2>/tmp/d8.log; then
  echo "d8 wrapper failed, retrying with jdk-11 runtime…"
  java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 \
    --release --min-api 24 --lib "$AJ" --output "$OUT" \
    $(find "$OUT/classes" -name '*.class')
fi
test -f "$OUT/classes.dex"

echo "[5/7] package dex + zipalign"
cp "$OUT/base.apk" "$OUT/app-unsigned.apk"
(cd "$OUT" && zip -q -j app-unsigned.apk classes.dex)
"$BT/zipalign" -p -f 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"

echo "[6/7] sign"
KS=$PROJ/photoartstudio.keystore
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass android -keypass android \
    -alias photoartstudio \
    -dname "CN=PHOTO ART STUDIO, OU=Photo Art Studio, O=Photo Art Studio, C=IN" \
    -keyalg RSA -keysize 2048 -validity 10000
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --out "$PROJ/$APK_NAME" "$OUT/app-aligned.apk"

echo "[7/7] verify"
"$BT/apksigner" verify --print-certs "$PROJ/$APK_NAME" | head -6
echo "---- badging ----"
"$BT/aapt2" dump badging "$PROJ/$APK_NAME" | grep -E "package:|application-label|launchable|sdkVersion|targetSdk|icon|permission" | head -12
echo "---- contents ----"
unzip -l "$PROJ/$APK_NAME" | grep -E "classes.dex|index.html|assets/js|AndroidManifest" | head -10
echo "---- artifact ----"
ls -la "$PROJ/$APK_NAME"
sha256sum "$PROJ/$APK_NAME"
echo "BUILD OK: $PROJ/$APK_NAME"

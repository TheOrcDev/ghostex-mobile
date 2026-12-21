#!/usr/bin/env bash
# Run on an unlocked, disposable Pixel emulator with ANDROID_SERIAL and ANDROID_HOME set.
# JDK 17, SDK 37 and Gradle 9.4.1's bundled Kotlin compiler. No Expo prebuild required.
# Only the Expo bridge, resource IDs and clipboard are stand-ins. Touch dispatch,
# selection, scroll interception and the production message view run on Android.
set -euo pipefail
cd "$(dirname "$0")"
src=$PWD
view=${1:-$src/../../modules/ghostex-native/android/src/main/java/expo/modules/ghostexnative/GhostexSelectionMenuView.kt}
[[ ${ANDROID_SERIAL:-} == emulator-* ]] || { echo 'Set ANDROID_SERIAL to a test emulator' >&2; exit 1; }
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/37.0.0:$PATH"
libs=("${GRADLE_USER_HOME:-$HOME/.gradle}"/wrapper/dists/gradle-9.4.1-bin/*/gradle-9.4.1/lib)
lib=${KOTLIN_LIB:-${libs[0]}}
stdlib=("$lib"/kotlin-stdlib-[0-9]*.jar)
jar=$ANDROID_HOME/platforms/android-37.0/android.jar
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
java -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect \
  -cp "$jar:${stdlib[0]}" -d test.jar "$src"/*.kt "$view"
d8 --min-api 28 --lib "$jar" test.jar "${stdlib[0]}"
aapt package -f -M "$src/AndroidManifest.xml" -I "$jar" -F test.apk
aapt add test.apk classes.dex
keytool -genkeypair -alias test -storepass android -keypass android -keystore debug.jks -dname CN=Test -keyalg RSA
apksigner sign --ks debug.jks --ks-pass pass:android test.apk
adb install --no-incremental test.apk
trap 'adb uninstall dev.ghostex.dragtest; rm -rf "$work"' EXIT
adb shell am start -W -n dev.ghostex.dragtest/expo.modules.ghostexnative.DragTest
pid=$(adb shell pidof dev.ghostex.dragtest)
for i in {1..60}; do
  adb logcat -d --pid="$pid" -s DragTest:I AndroidRuntime:E >results
  if grep -q 'failures=' results; then
    cat results
    grep -q 'failures=0$' results
    exit $?
  fi
  sleep 1
done
cat results
exit 1

#!/bin/bash
# Build the Android release and sign it: scripts/sign-release.sh <out.apk>
# The web part has to be in android/ already (see docs/HANDOFF.md). The keys are never in this
# repository. KEYS is a folder with bookbuddy-release.p12, password.txt, lineage and old-debug.keystore.
set -euo pipefail
OUT=$(realpath -m "${1:?Where should the APK go?}")
KEYS=${KEYS:-$HOME/.config/bookbuddy-signing}
cd "$(dirname "$0")/.."
TOOLS="$ANDROID_HOME/build-tools/35.0.0"
(cd android && bash gradlew :app:assembleRelease -q ${GRADLE_FLAGS:-})
ALIGNED=$(mktemp --suffix=.apk); trap 'rm -f "$ALIGNED"' EXIT
"$TOOLS/zipalign" -p -f 4 android/app/build/outputs/apk/release/app-release-unsigned.apk "$ALIGNED"
# The old key signs for Android 8 and older, which can't follow a change of keys. Newer ones see the new key,
# and the lineage tells them that it replaces the old one.
"$TOOLS/apksigner" sign \
  --ks "$KEYS/old-debug.keystore" --ks-pass pass:android \
  --next-signer --ks "$KEYS/bookbuddy-release.p12" --ks-pass "file:$KEYS/password.txt" \
  --lineage "$KEYS/lineage" --rotation-min-sdk-version 28 --out "$OUT" "$ALIGNED"
rm -f "$OUT.idsig"
"$TOOLS/apksigner" verify --print-certs "$OUT" | grep -E "DN|SHA-256"
"$TOOLS/aapt2" dump badging "$OUT" | head -1 | cut -c1-90

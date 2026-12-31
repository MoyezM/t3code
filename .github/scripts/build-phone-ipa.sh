#!/usr/bin/env bash
# M3 Code: builds the iPhone app that a free Apple ID can install, without signing it.
# The person's own tool (Sideloadly, AltStore) signs it when it installs it.
# Runs on Expo's Mac builders, started by apps/mobile/.eas/build/iphone.yml.
#   build-phone-ipa.sh iphone    <build number> <output.ipa>
#   build-phone-ipa.sh simulator <build number> <output folder>   the same app, to run in CI
set -euo pipefail
target="$1" build="$2" output="$3"
mkdir -p "$(dirname "$output")"
output="$(cd "$(dirname "$output")" && pwd)/$(basename "$output")"
cd "$(dirname "$0")/../../apps/mobile"

# The free-account variant: no widgets, share extension, push or Sign in with Apple. The bundle
# id is not used anywhere else, so a free account that registers it blocks no later store app.
export APP_VARIANT=preview T3CODE_IOS_PERSONAL_TEAM=1
export T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID=com.moyezm.m3code.sideload
# No updates from Expo: every new version is a new file.
export T3CODE_MOBILE_UPDATES_ENABLED=0 MOBILE_VERSION_POLICY=appVersion
export EXPO_NO_GIT_STATUS=1 CI=1 LANG=en_US.UTF-8

npx expo prebuild --clean --platform ios --no-install
project="$(basename "$(ls -d ios/*.xcodeproj)" .xcodeproj)"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $build" "ios/$project/Info.plist"
(cd ios && pod install)

work="$(mktemp -d)"
args=(-workspace "ios/$project.xcworkspace" -scheme "$project" -configuration Release
  -derivedDataPath "$work/derived" COMPILER_INDEX_STORE_ENABLE=NO)
if [ "$target" = iphone ]; then
  xcodebuild archive "${args[@]}" -destination generic/platform=iOS -archivePath "$work/app.xcarchive" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= > "$work/build.log" 2>&1 ||
    { grep -E "error:|fatal|FAILED" "$work/build.log" | sort -u | head -40; tail -60 "$work/build.log"; exit 1; }
  mkdir "$work/Payload"
  cp -R "$work/app.xcarchive/Products/Applications/"*.app "$work/Payload/"
  rm -f "$output"
  (cd "$work" && zip -qry "$output" Payload)
else
  xcodebuild build "${args[@]}" -destination "generic/platform=iOS Simulator" ARCHS=arm64 \
    > "$work/build.log" 2>&1 ||
    { grep -E "error:|fatal|FAILED" "$work/build.log" | sort -u | head -40; tail -60 "$work/build.log"; exit 1; }
  mkdir -p "$output"
  cp -R "$work/derived/Build/Products/Release-iphonesimulator/"*.app "$output/"
fi
ls -lh "$output"

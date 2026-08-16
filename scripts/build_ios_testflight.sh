#!/usr/bin/env bash
# Archive RetroScope and upload to TestFlight (App Store Connect).
#
# One-time setup:
#   1. App Store Connect → Apps → + → New App
#      Bundle ID: com.echelondigital.retroscope.carplaytest
#   2. Xcode → Settings → Accounts → your team signed in
#   3. Optional for CI: store App Store Connect API key env vars
#      APP_STORE_CONNECT_API_KEY_ID, APP_STORE_CONNECT_API_ISSUER_ID,
#      APP_STORE_CONNECT_API_KEY_PATH
#
# Usage:
#   ./scripts/build_ios_testflight.sh
#   ./scripts/build_ios_testflight.sh --archive-only
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$ROOT/ios/RetroScope.xcodeproj"
SCHEME="RetroScope"
TEAM_ID="UP67ASF489"
ARCHIVE_PATH="$ROOT/build/ios/RetroScope.xcarchive"
EXPORT_DIR="$ROOT/build/ios/export"
EXPORT_PLIST="$ROOT/ios/ExportOptions.appstore.plist"
ARCHIVE_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --archive-only) ARCHIVE_ONLY=1 ;;
    -h|--help)
      sed -n '2,18p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "xcodebuild not found. Install Xcode from the Mac App Store." >&2
  exit 1
fi

mkdir -p "$ROOT/build/ios"

echo "==> Cleaning previous archive"
rm -rf "$ARCHIVE_PATH" "$EXPORT_DIR"

echo "==> Archiving $SCHEME (Release)"
xcodebuild archive \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -archivePath "$ARCHIVE_PATH" \
  -destination "generic/platform=iOS" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Automatic

if [[ "$ARCHIVE_ONLY" -eq 1 ]]; then
  echo "==> Archive ready: $ARCHIVE_PATH"
  echo "Open Xcode → Window → Organizer to upload manually."
  exit 0
fi

echo "==> Uploading to App Store Connect / TestFlight"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$EXPORT_PLIST" \
  -exportPath "$EXPORT_DIR" \
  -allowProvisioningUpdates

echo
echo "Upload started. In ~5–15 minutes:"
echo "  1. Open the TestFlight app on your iPhone"
echo "  2. Install RetroScope under Echelon Digital Inc."
echo "  3. After that, you do not need Xcode to launch the app."
echo
echo "When you change visualizer code, run this script again and update in TestFlight."

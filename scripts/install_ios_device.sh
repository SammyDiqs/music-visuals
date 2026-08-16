#!/usr/bin/env bash
# Build RetroScope and install it on a connected iPhone (no Xcode GUI).
# Good for a one-time install; TestFlight is better for daily use without a cable.
#
# Usage:
#   ./scripts/install_ios_device.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$ROOT/ios/RetroScope.xcodeproj"
SCHEME="RetroScope"
TEAM_ID="UP67ASF489"
DERIVED="$ROOT/build/ios/DerivedData"
APP_PATH="$DERIVED/Build/Products/Release-iphoneos/RetroScope.app"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "xcodebuild not found. Install Xcode from the Mac App Store." >&2
  exit 1
fi

if ! xcrun devicectl list devices 2>/dev/null | grep -q "connected"; then
  if ! system_profiler SPUSBDataType 2>/dev/null | grep -qi "iphone"; then
    echo "No iPhone detected. Connect your phone, unlock it, and trust this Mac." >&2
    exit 1
  fi
fi

echo "==> Building $SCHEME for device (Release)"
xcodebuild build \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -derivedDataPath "$DERIVED" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Automatic \
  -allowProvisioningUpdates

if [[ ! -d "$APP_PATH" ]]; then
  echo "Build succeeded but app not found at: $APP_PATH" >&2
  exit 1
fi

echo "==> Installing on connected iPhone"
if xcrun devicectl device install app --device "$(xcrun devicectl list devices | awk '/iPhone/{print $1; exit}')" "$APP_PATH" 2>/dev/null; then
  echo "Installed. RetroScope should appear on your home screen."
  exit 0
fi

# Fallback for older Xcode toolchains
if command -v ios-deploy >/dev/null 2>&1; then
  ios-deploy --bundle "$APP_PATH" --no-wifi
  exit 0
fi

echo "Built app at: $APP_PATH"
echo "Could not auto-install. Either:"
echo "  • Open Xcode → Window → Devices and Simulators → drag the .app onto your phone"
echo "  • Or run: ./scripts/build_ios_testflight.sh  (recommended for daily use)"

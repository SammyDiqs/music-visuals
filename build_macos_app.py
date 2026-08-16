from __future__ import annotations

import os
import plistlib
import subprocess
from pathlib import Path

APP_NAME = "Music Oscilloscope 2"
BUNDLE_ID = "ai.glitching.music-oscilloscope-2"
APP_VERSION = "2.1.3"
MICROPHONE_USAGE_DESCRIPTION = (
    "Music Oscilloscope 2 needs audio input access when using a loopback input device."
)
AUDIO_CAPTURE_USAGE_DESCRIPTION = (
    "Music Oscilloscope 2 captures audio output from apps on your Mac so it can "
    "visualize the music you're listening to."
)
ROOT = Path(__file__).resolve().parent
ENTRYPOINT = ROOT / "audio_visualizer" / "desktop.py"
STATIC_DIR = ROOT / "audio_visualizer" / "static"
ICON_PATH = ROOT / "app-icon.icns"


def patch_info_plist(app_path: Path) -> None:
    info_path = app_path / "Contents" / "Info.plist"
    if not info_path.is_file():
        raise FileNotFoundError(f"App Info.plist not found: {info_path}")

    with info_path.open("rb") as fh:
        payload = plistlib.load(fh)

    payload["CFBundleShortVersionString"] = APP_VERSION
    payload["CFBundleVersion"] = APP_VERSION
    payload["NSMicrophoneUsageDescription"] = MICROPHONE_USAGE_DESCRIPTION
    payload["NSAudioCaptureUsageDescription"] = AUDIO_CAPTURE_USAGE_DESCRIPTION

    with info_path.open("wb") as fh:
        plistlib.dump(payload, fh, sort_keys=True)


def clear_extended_attributes(path: Path) -> None:
    subprocess.run(["xattr", "-cr", str(path)], check=False)


def sign_app(app_path: Path) -> None:
    subprocess.run(
        ["codesign", "--force", "--deep", "--sign", "-", str(app_path)],
        check=True,
    )


def main() -> int:
    try:
        import PyInstaller.__main__
    except ImportError:
        print(
            "PyInstaller is not installed. "
            "Install it with `python3 -m pip install -r requirements-build.txt`."
        )
        return 2

    if not ENTRYPOINT.is_file():
        print(f"Desktop entrypoint not found: {ENTRYPOINT}")
        return 2

    if not STATIC_DIR.is_dir():
        print(f"Static assets directory not found: {STATIC_DIR}")
        return 2

    os.environ.setdefault("PYINSTALLER_CONFIG_DIR", str(ROOT / ".pyinstaller"))

    data_arg = f"{STATIC_DIR}{os.pathsep}audio_visualizer/static"
    args = [
        "--noconfirm",
        "--windowed",
        "--name",
        APP_NAME,
        "--osx-bundle-identifier",
        BUNDLE_ID,
        "--paths",
        str(ROOT),
        "--add-data",
        data_arg,
        "--collect-all",
        "webview",
        "--collect-all",
        "catap",
        "--hidden-import",
        "webview.platforms.cocoa",
        "--hidden-import",
        "audio_visualizer.spotify",
        "--hidden-import",
        "audio_visualizer.spotify.service",
    ]
    if ICON_PATH.is_file():
        args.extend(["--icon", str(ICON_PATH)])
    args.append(str(ENTRYPOINT))

    PyInstaller.__main__.run(args)

    app_path = ROOT / "dist" / f"{APP_NAME}.app"
    patch_info_plist(app_path)
    clear_extended_attributes(app_path)
    sign_app(app_path)
    print(f"Built app bundle at {app_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

from __future__ import annotations

import contextlib
import os
import time
import urllib.error
import urllib.request

try:
    from .app import VisualizerRuntime, list_devices, parse_args, prepare_args
except ImportError:
    from audio_visualizer.app import VisualizerRuntime, list_devices, parse_args, prepare_args

APP_TITLE = "Music Oscilloscope 2"


class DesktopBridge:
    def __init__(self) -> None:
        self.window = None

    def toggle_fullscreen(self) -> bool:
        if self.window is None:
            return False
        self.window.toggle_fullscreen()
        return True

    def open_external_url(self, url: str) -> bool:
        """Open OAuth / external links in the system browser (pywebview blocks popups)."""
        import webbrowser
        from urllib.parse import urlparse

        raw = str(url or "").strip()
        parsed = urlparse(raw)
        if parsed.scheme not in {"http", "https"}:
            return False
        host = (parsed.hostname or "").lower()
        if host not in {"accounts.spotify.com", "127.0.0.1", "localhost"}:
            return False
        return bool(webbrowser.open_new_tab(raw))


def terminate_app() -> None:
    with contextlib.suppress(Exception):
        import AppKit

        AppKit.NSApp.terminate_(None)


def stop_runtime_and_exit(runtime: VisualizerRuntime) -> None:
    runtime.stop()
    terminate_app()
    # Force a clean app relaunch path from the Dock even if Cocoa/webview threads linger.
    os._exit(0)


def wait_for_server(url: str, *, timeout: float = 5.0) -> None:
    health_url = f"{url.rstrip('/')}/health"
    deadline = time.time() + timeout
    last_error: Exception | None = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=0.5) as response:
                if response.status == 200:
                    return
        except (OSError, urllib.error.URLError) as exc:
            last_error = exc
            time.sleep(0.1)
    raise RuntimeError(f"Desktop window could not connect to {health_url}: {last_error}")


def main(argv: list[str] | None = None) -> int:
    try:
        import webview
    except ImportError as exc:
        print(
            "The desktop shell requires pywebview. "
            "Install it with `python3 -m pip install -r requirements-live.txt`."
        )
        return 2

    args = prepare_args(parse_args(argv))
    if args.list_devices:
        return list_devices()
    args.open = "never"

    runtime = VisualizerRuntime.from_args(args)

    try:
        status = runtime.start_background()
        wait_for_server(status.url)
    except Exception as exc:
        runtime.stop()
        print(exc)
        return 2

    bridge = DesktopBridge()
    desktop_url = status.url
    desktop_url += "&desktop=1" if "?" in desktop_url else "?desktop=1"
    window = webview.create_window(
        APP_TITLE,
        desktop_url,
        js_api=bridge,
        width=1440,
        height=900,
        resizable=True,
    )
    bridge.window = window
    with contextlib.suppress(Exception):
        window.events.closed += lambda: stop_runtime_and_exit(runtime)

    try:
        webview.start()
    finally:
        runtime.stop()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

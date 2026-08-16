# Music Oscilloscope

Live oscilloscope-style visuals for whatever is playing on your Mac — Spotify, Apple Music, browser, etc. No file uploads.

The app captures audio in real time and renders the waveform in a browser tab or desktop app window.

> **Note:** `visualizer.py` is a separate offline tool for rendering MP4s from audio files. For Spotify, use the live app below.

## Desktop app (recommended)

Use the native desktop shell if you want this to feel like a normal Mac app instead of a localhost tab.

```bash
cd "/Users/sammyd/Documents/music visuals"
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-live.txt
python -m audio_visualizer.desktop --spotify
```

This starts the audio engine, waits for the local server to be healthy, and opens the visualizer inside its own app window.

On macOS 14.2+, the app uses **Core Audio taps** by default — no BlackHole or Multi-Output Device setup required. macOS may ask for audio capture permission the first time you run it.

### Build a double-clickable `.app`

```bash
cd "/Users/sammyd/Documents/music visuals"
source .venv/bin/activate
python -m pip install -r requirements-build.txt
python build_macos_app.py
```

The finished bundle is written to `dist/Music Oscilloscope.app`.

## Spotify / live playback (recommended)

### macOS 14.2+ (default)

Install dependencies and run:

```bash
cd "/Users/sammyd/Documents/music visuals"
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-live.txt
python -m audio_visualizer --spotify
```

This opens the browser with a live oscilloscope trace. Play anything in Spotify, Apple Music, or your browser — the scope reacts immediately. Press **F** for fullscreen, **H** to hide UI, or **+/-** to adjust sensitivity.

If macOS prompts for permission, allow **audio capture** for Terminal (or the built `.app` if you're using the desktop shell).

### Older macOS or loopback fallback

If Core Audio taps are unavailable, the app falls back to a loopback input device:

1. Install [BlackHole 2ch](https://existential.audio/blackhole/).
2. Open **Audio MIDI Setup** → **+** → **Create Multi-Output Device**.
3. Check your **speakers/headphones** and **BlackHole 2ch**.
4. In **System Settings → Sound → Output**, select that Multi-Output Device.

Then run with explicit device mode:

```bash
python -m audio_visualizer --audio-source device --spotify
```

### Pick an input manually

```bash
python -m audio_visualizer --list-devices
python -m audio_visualizer --audio-source device --device "BlackHole" --open start
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) to view the oscilloscope.

## Demo (no audio setup)

```bash
python -m audio_visualizer --demo --open start
```

## Useful options

```bash
python -m audio_visualizer --spotify                         # live oscilloscope + open now
python -m audio_visualizer --audio-source tap                # force Core Audio taps
python -m audio_visualizer --audio-source device             # force loopback input
python -m audio_visualizer --device "Spotify"                # tap one app instead of system mix
python -m audio_visualizer --threshold 0.01                  # more sensitive
python -m audio_visualizer --open never --port 9000          # server only
```

- `--open auto` — open tab when audio starts (default)
- `--open start` — open tab immediately
- `--open never` — run server without opening a browser

The browser view is a simple oscilloscope-style waveform renderer driven by the live audio input.

If you also want the offline MP4 renderer, install the extra packages with:

```bash
python -m pip install -r requirements-offline.txt
```

## Run at login

Once the real-audio command works, you can make macOS start it at login with a LaunchAgent. Create:

`~/Library/LaunchAgents/local.audio-visualizer.plist`

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.audio-visualizer</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/you/Documents/music visuals/.venv/bin/python</string>
    <string>-m</string>
    <string>audio_visualizer.desktop</string>
    <string>--spotify</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
</dict>
</plist>
```

Adjust paths to match your machine, then load it with `launchctl load ~/Library/LaunchAgents/local.audio-visualizer.plist`.

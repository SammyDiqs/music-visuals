from __future__ import annotations

import argparse
import contextlib
import json
import math
import mimetypes
import os
import random
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import numpy as np

from .config import load_project_env


load_project_env()

try:
    from .spotify import SpotifyService
except ImportError:  # pragma: no cover
    SpotifyService = None  # type: ignore[misc, assignment]


def bundled_path(*parts: str) -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        bundle_root = Path(getattr(sys, "_MEIPASS"))
        package_root = bundle_root / "audio_visualizer"
        if package_root.is_dir():
            return package_root.joinpath(*parts)
        return bundle_root.joinpath(*parts)
    return Path(__file__).resolve().parent.joinpath(*parts)


STATIC_DIR = bundled_path("static")
DEFAULT_BINS = 96
DEFAULT_WAVEFORM_BINS = 160
BUTTERCHURN_PCM_SIZE = 1024
SETTINGS_PATH = Path.home() / "Library" / "Preferences" / "ai.glitching.music-oscilloscope.json"
DEFAULT_SETTINGS: dict[str, Any] = {
    "audio": {
        "gain": 1.0,
        "threshold": 0.015,
        "deviceName": "",
    },
    "visual": {
        "mode": "lissajous",
        "intensity": 0.85,
        "persistence": 0.58,
        "focus": 0.68,
        "colorTemp": "green",
    },
}


def deep_merge_settings(base: dict[str, Any], update: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in update.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = deep_merge_settings(merged[key], value)
        else:
            merged[key] = value
    return merged


class PersistentSettings:
    def __init__(self, path: Path = SETTINGS_PATH) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._settings = deep_merge_settings(DEFAULT_SETTINGS, self._read())

    def _read(self) -> dict[str, Any]:
        try:
            with self.path.open("r", encoding="utf-8") as fh:
                payload = json.load(fh)
        except (OSError, json.JSONDecodeError):
            return {}
        return payload if isinstance(payload, dict) else {}

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return json.loads(json.dumps(self._settings))

    def update(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._settings = deep_merge_settings(self._settings, payload)
            self._write_locked()
            return json.loads(json.dumps(self._settings))

    def _write_locked(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = self.path.with_suffix(".tmp")
        with temp_path.open("w", encoding="utf-8") as fh:
            json.dump(self._settings, fh, indent=2, sort_keys=True)
            fh.write("\n")
        temp_path.replace(self.path)


MEDIA_CONTROL_AVAILABLE = sys.platform == "darwin"


def _run_applescript(script: str, *, timeout: float = 0.8) -> str:
    try:
        result = subprocess.run(
            ["osascript", "-e", script],
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    if result.returncode != 0:
        return ""
    return result.stdout.strip()


def _media_app_script(source: str) -> str:
    if source == "Spotify":
        return """
            tell application "System Events"
              set appRunning to (name of processes) contains "Spotify"
            end tell
            if appRunning then
              tell application "Spotify"
                set trackState to player state as string
                if trackState is not "stopped" then
                  set trackArtist to artist of current track
                  set trackTitle to name of current track
                  set trackPosition to player position
                  set trackDuration to duration of current track
                  return trackArtist & tab & trackTitle & tab & trackPosition & tab & trackDuration & tab & trackState
                end if
              end tell
            end if
            return ""
        """
    return """
        tell application "System Events"
          set appRunning to (name of processes) contains "Music"
        end tell
        if appRunning then
          tell application "Music"
            set trackState to player state as string
            if trackState is not "stopped" then
              set trackArtist to artist of current track
              set trackTitle to name of current track
              set trackPosition to player position
              set trackDuration to duration of current track
              return trackArtist & tab & trackTitle & tab & trackPosition & tab & trackDuration & tab & trackState
            end if
          end tell
        end if
        return ""
    """


def current_track_metadata() -> dict[str, Any]:
    empty = {
        "ok": True,
        "source": None,
        "artist": "",
        "title": "",
        "display": "",
        "playing": False,
        "position": 0.0,
        "duration": 0.0,
    }
    if not MEDIA_CONTROL_AVAILABLE:
        return empty

    for source in ("Spotify", "Music"):
        text = _run_applescript(_media_app_script(source))
        if not text:
            continue
        parts = text.split("\t", 4)
        if len(parts) < 5:
            continue
        artist, title, position_raw, duration_raw, state_raw = parts
        title = title.strip()
        if not title:
            continue
        artist = artist.strip()
        try:
            position = float(position_raw)
        except ValueError:
            position = 0.0
        try:
            duration = float(duration_raw)
        except ValueError:
            duration = 0.0
        playing = state_raw.strip().lower() == "playing"
        return {
            "ok": True,
            "source": source,
            "artist": artist,
            "title": title,
            "display": f"{artist} - {title}" if artist else title,
            "playing": playing,
            "position": position,
            "duration": duration,
        }

    return empty


def media_control(action: str, position: float | None = None) -> dict[str, Any]:
    if not MEDIA_CONTROL_AVAILABLE:
        return {"ok": False, "error": "Media control is only available on macOS"}

    source = current_track_metadata().get("source")
    if not source:
        for candidate in ("Spotify", "Music"):
            if _run_applescript(
                f'tell application "System Events" to return (name of processes) contains "{candidate}"'
            ).lower() == "true":
                source = candidate
                break

    if not source:
        return {"ok": False, "error": "Open Spotify or Apple Music to control playback"}

    if action == "previous":
        command = "back track" if source == "Music" else "previous track"
    elif action == "seek":
        if position is None:
            return {"ok": False, "error": "Seek requires a position in seconds"}
        command = f"set player position to {max(0.0, float(position))}"
    elif action == "play":
        command = "play"
    elif action == "pause":
        command = "pause"
    elif action == "toggle":
        command = "playpause"
    elif action == "next":
        command = "next track"
    else:
        return {"ok": False, "error": f"Unknown action: {action}"}

    script = f'tell application "{source}" to {command}'
    _run_applescript(script, timeout=1.2)

    track = current_track_metadata()
    track["controlled"] = True
    return track


@dataclass
class AudioSnapshot:
    rms: float = 0.0
    peak: float = 0.0
    active: bool = False
    spectrum: list[float] = field(default_factory=lambda: [0.0] * DEFAULT_BINS)
    waveform: list[float] = field(default_factory=lambda: [0.0] * DEFAULT_WAVEFORM_BINS)
    pcm: list[float] = field(default_factory=lambda: [0.0] * BUTTERCHURN_PCM_SIZE)
    pcm_right: list[float] = field(default_factory=lambda: [0.0] * BUTTERCHURN_PCM_SIZE)
    metrics: dict[str, float] = field(default_factory=dict)
    device: str = "starting"
    source: str = "audio"
    updated_at: float = field(default_factory=time.time)


@dataclass(frozen=True)
class RuntimeStatus:
    url: str
    device_name: str
    demo: bool
    capture_ready: bool
    audio_source: str


class AudioState:
    def __init__(self, threshold: float, bins: int, waveform_bins: int, gain: float = 1.0) -> None:
        self.threshold = threshold
        self.gain = max(0.25, min(3.0, float(gain)))
        self.bins = bins
        self.waveform_bins = waveform_bins
        self._snapshot = AudioSnapshot(
            spectrum=[0.0] * bins,
            waveform=[0.0] * waveform_bins,
            pcm=[0.0] * BUTTERCHURN_PCM_SIZE,
            pcm_right=[0.0] * BUTTERCHURN_PCM_SIZE,
        )
        self._lock = threading.Lock()

    def set_threshold(self, value: float) -> None:
        with self._lock:
            self.threshold = max(0.001, min(0.5, float(value)))

    def set_gain(self, value: float) -> None:
        with self._lock:
            self.gain = max(0.25, min(3.0, float(value)))

    def current_gain(self) -> float:
        with self._lock:
            return self.gain

    def update(
        self,
        *,
        rms: float,
        peak: float,
        spectrum: list[float],
        waveform: list[float],
        pcm: list[float] | None = None,
        pcm_right: list[float] | None = None,
        metrics: dict[str, float] | None = None,
        device: str,
        source: str,
    ) -> None:
        with self._lock:
            self._snapshot = AudioSnapshot(
                rms=float(rms),
                peak=float(peak),
                active=float(rms) >= self.threshold,
                spectrum=spectrum,
                waveform=waveform,
                pcm=list(pcm or [0.0] * BUTTERCHURN_PCM_SIZE),
                pcm_right=list(pcm_right or pcm or [0.0] * BUTTERCHURN_PCM_SIZE),
                metrics=dict(metrics or {}),
                device=device,
                source=source,
                updated_at=time.time(),
            )

    def snapshot(self) -> AudioSnapshot:
        with self._lock:
            snap = self._snapshot
            return AudioSnapshot(
                rms=snap.rms,
                peak=snap.peak,
                active=snap.active,
                spectrum=list(snap.spectrum),
                waveform=list(snap.waveform),
                pcm=list(snap.pcm),
                pcm_right=list(snap.pcm_right),
                metrics=dict(snap.metrics),
                device=snap.device,
                source=snap.source,
                updated_at=snap.updated_at,
            )

    def to_payload(self, clients: int, *, demo: bool = False, device_index: int | None = None) -> dict[str, Any]:
        snap = self.snapshot()
        with self._lock:
            threshold = self.threshold
            gain = self.gain
        return {
            "rms": snap.rms,
            "peak": snap.peak,
            "active": snap.active,
            "spectrum": snap.spectrum,
            "waveform": snap.waveform,
            "pcm": snap.pcm,
            "pcmRight": snap.pcm_right,
            "metrics": snap.metrics,
            "device": snap.device,
            "source": snap.source,
            "threshold": threshold,
            "gain": gain,
            "demo": demo,
            "deviceIndex": device_index,
            "clients": clients,
            "ageMs": max(0, int((time.time() - snap.updated_at) * 1000)),
            "serverTime": time.time(),
        }


class AudioBlockProcessor:
    def __init__(self, state: AudioState, *, sample_rate: int) -> None:
        self.state = state
        self.sample_rate = sample_rate
        self._metrics = MetricsTracker()
        self._prev_spectrum: list[float] | None = None

    def reset(self) -> None:
        self._metrics = MetricsTracker()
        self._prev_spectrum = None

    def process(
        self,
        left: np.ndarray,
        right: np.ndarray | None,
        *,
        frames: int,
        device_name: str,
        source: str,
    ) -> None:
        if frames <= 0:
            self.state.update(
                rms=0.0,
                peak=0.0,
                spectrum=[0.0] * self.state.bins,
                waveform=[0.0] * self.state.waveform_bins,
                pcm=[0.0] * BUTTERCHURN_PCM_SIZE,
                pcm_right=[0.0] * BUTTERCHURN_PCM_SIZE,
                device=device_name,
                source=source,
            )
            return

        gain = self.state.current_gain()
        left = np.asarray(left, dtype=np.float32) * gain
        if right is not None:
            right = np.asarray(right, dtype=np.float32) * gain
            mono = (left + right) * 0.5
            pcm_right = make_pcm(right, BUTTERCHURN_PCM_SIZE)
        else:
            mono = left
            pcm_right = make_pcm(left, BUTTERCHURN_PCM_SIZE)
        spectrum_raw = make_spectrum(mono, self.sample_rate, self.state.bins)
        if self._prev_spectrum is not None and len(self._prev_spectrum) == len(spectrum_raw):
            spectrum = [
                round(prev * 0.35 + current * 0.65, 4)
                for prev, current in zip(self._prev_spectrum, spectrum_raw)
            ]
        else:
            spectrum = spectrum_raw
        self._prev_spectrum = spectrum_raw
        waveform = make_waveform(mono, self.state.waveform_bins)
        pcm = make_pcm(left, BUTTERCHURN_PCM_SIZE)
        rms = float(np.sqrt(np.mean(np.square(mono)))) if mono.size else 0.0
        peak = float(np.max(np.abs(left))) if left.size else 0.0
        if right is not None and right.size:
            peak = max(peak, float(np.max(np.abs(right))))
        metrics = self._metrics.update(
            rms=rms,
            peak=peak,
            spectrum=spectrum,
            mono=mono,
            sample_rate=self.sample_rate,
            blocksize=frames,
        )

        self.state.update(
            rms=rms,
            peak=peak,
            spectrum=spectrum,
            waveform=waveform,
            pcm=pcm,
            pcm_right=pcm_right,
            metrics=metrics,
            device=device_name,
            source=source,
        )


class SoundDeviceAnalyzer:
    def __init__(
        self,
        state: AudioState,
        *,
        device: str | int | None,
        sample_rate: int,
        blocksize: int,
    ) -> None:
        self.state = state
        self.device_selector = device
        self.sample_rate = sample_rate
        self.blocksize = blocksize
        self.stream: Any | None = None
        self.device_name = "default input"
        self._device_index: int | None = None
        self._processor = AudioBlockProcessor(state, sample_rate=sample_rate)
        self._switch_lock = threading.Lock()
        self._stream_channels = 1

    @property
    def device_index(self) -> int | None:
        return self._device_index

    def switch_device(self, device_index: int) -> None:
        with self._switch_lock:
            self.stop()
            self.stream = None
            self.device_selector = device_index
            self._processor.reset()
            self.start()

    def start(self) -> None:
        try:
            import sounddevice as sd
        except ImportError as exc:
            raise RuntimeError(
                "The sounddevice package is not installed. Run "
                "`python3 -m pip install -r requirements.txt`, or use `--demo`."
            ) from exc

        device_index = resolve_input_device(sd, self.device_selector)
        if device_index is None:
            info = sd.query_devices(kind="input")
        else:
            info = sd.query_devices(device_index, "input")
        self.device_name = str(info.get("name", "default input"))
        default_rate = int(float(info.get("default_samplerate") or self.sample_rate))
        sample_rate = self.sample_rate or default_rate
        input_channels = int(info.get("max_input_channels", 1))
        self._stream_channels = 2 if input_channels >= 2 else 1
        self.state.update(
            rms=0.0,
            peak=0.0,
            spectrum=[0.0] * self.state.bins,
            waveform=[0.0] * self.state.waveform_bins,
            pcm=[0.0] * BUTTERCHURN_PCM_SIZE,
            pcm_right=[0.0] * BUTTERCHURN_PCM_SIZE,
            device=self.device_name,
            source="input",
        )

        self.stream = sd.InputStream(
            callback=self._callback,
            channels=self._stream_channels,
            blocksize=self.blocksize,
            device=device_index,
            dtype="float32",
            samplerate=sample_rate,
        )
        self.sample_rate = sample_rate
        self._device_index = device_index
        self.stream.start()

    def stop(self) -> None:
        if self.stream is not None:
            with contextlib.suppress(Exception):
                self.stream.stop()
                self.stream.close()
            self.stream = None

    def _callback(self, indata: np.ndarray, frames: int, _time_info: Any, status: Any) -> None:
        if status:
            # Dropouts are visible in the signal; keep the callback fast and non-fatal.
            pass

        if frames <= 0:
            return

        right = np.asarray(indata[:, 1], dtype=np.float32) if indata.shape[1] >= 2 else None
        self._processor.process(
            np.asarray(indata[:, 0], dtype=np.float32),
            right,
            frames=frames,
            device_name=self.device_name,
            source="input",
        )


class DemoAnalyzer:
    def __init__(self, state: AudioState, *, sample_rate: int = 44_100) -> None:
        self.state = state
        self.sample_rate = sample_rate
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._phase = 0.0
        self._metrics = MetricsTracker()

    def start(self) -> None:
        self._stop_event.clear()
        self.state.update(
            rms=0.0,
            peak=0.0,
            spectrum=[0.0] * self.state.bins,
            waveform=[0.0] * self.state.waveform_bins,
            pcm=[0.0] * BUTTERCHURN_PCM_SIZE,
            pcm_right=[0.0] * BUTTERCHURN_PCM_SIZE,
            device="demo signal",
            source="demo",
        )
        self._thread = threading.Thread(target=self._run, name="demo-audio", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=1.0)

    def _run(self) -> None:
        blocksize = 1024
        while not self._stop_event.is_set():
            t = (np.arange(blocksize, dtype=np.float32) + self._phase) / self.sample_rate
            tempo = time.time()
            bass = math.sin(tempo * 1.8) * 0.5 + 0.5
            lead_freq = 220 + 240 * (math.sin(tempo * 0.37) * 0.5 + 0.5)
            left_tone = (
                0.36 * np.sin(2 * np.pi * 58 * t)
                + 0.18 * np.sin(2 * np.pi * lead_freq * t)
                + 0.08 * np.sin(2 * np.pi * (lead_freq * 2.01) * t)
            )
            right_tone = (
                0.28 * np.sin(2 * np.pi * 62 * t)
                + 0.22 * np.sin(2 * np.pi * (lead_freq * 1.37) * t + 0.6)
                + 0.1 * np.sin(2 * np.pi * (lead_freq * 2.47) * t)
            )
            pulse = 0.35 + 0.65 * bass
            noise_l = np.array([random.uniform(-0.02, 0.02) for _ in range(blocksize)], dtype=np.float32)
            noise_r = np.array([random.uniform(-0.02, 0.02) for _ in range(blocksize)], dtype=np.float32)
            left = np.asarray((left_tone * pulse) + noise_l, dtype=np.float32)
            right = np.asarray((right_tone * pulse) + noise_r, dtype=np.float32)
            mono = (left + right) * 0.5
            self._phase += blocksize
            rms = float(np.sqrt(np.mean(np.square(mono))))
            peak = float(max(np.max(np.abs(left)), np.max(np.abs(right))))
            spectrum = make_spectrum(mono, self.sample_rate, self.state.bins)

            self.state.update(
                rms=rms,
                peak=peak,
                spectrum=spectrum,
                waveform=make_waveform(mono, self.state.waveform_bins),
                pcm=make_pcm(left, BUTTERCHURN_PCM_SIZE),
                pcm_right=make_pcm(right, BUTTERCHURN_PCM_SIZE),
                metrics=self._metrics.update(
                    rms=rms,
                    peak=peak,
                    spectrum=spectrum,
                    mono=mono,
                    sample_rate=self.sample_rate,
                    blocksize=blocksize,
                ),
                device="demo signal",
                source="demo",
            )
            time.sleep(blocksize / self.sample_rate)


def make_spectrum(mono: np.ndarray, sample_rate: int, bins: int) -> list[float]:
    if mono.size == 0:
        return [0.0] * bins

    windowed = mono * np.hanning(mono.size)
    magnitudes = np.abs(np.fft.rfft(windowed))
    freqs = np.fft.rfftfreq(mono.size, d=1.0 / sample_rate)
    low = max(20.0, freqs[1] if freqs.size > 1 else 20.0)
    high = max(low + 1.0, sample_rate / 2)
    edges = np.geomspace(low, high, bins + 1)
    values = np.zeros(bins, dtype=np.float32)

    for i in range(bins):
        mask = (freqs >= edges[i]) & (freqs < edges[i + 1])
        if np.any(mask):
            values[i] = float(np.mean(magnitudes[mask]))

    values = np.log1p(values * 22.0)
    ceiling = float(np.percentile(values, 96)) if values.size else 0.0
    if ceiling > 0:
        values = np.clip(values / ceiling, 0.0, 1.0)
    return [round(float(v), 4) for v in values]


def make_waveform(mono: np.ndarray, bins: int) -> list[float]:
    if mono.size == 0:
        return [0.0] * bins

    if mono.size < bins:
        padded = np.pad(mono, (0, bins - mono.size), mode="constant")
        values = padded[:bins]
    else:
        positions = np.linspace(0, mono.size - 1, bins).astype(np.int32)
        values = mono[positions]
    return [round(float(np.clip(v, -1.0, 1.0)), 4) for v in values]


def make_pcm(mono: np.ndarray, size: int = BUTTERCHURN_PCM_SIZE) -> list[float]:
    if mono.size == 0:
        return [0.0] * size

    if mono.size == size:
        values = mono
    else:
        positions = np.linspace(0, mono.size - 1, size).astype(np.int32)
        values = mono[positions]
    return [round(float(np.clip(v, -1.0, 1.0)), 4) for v in values]


def band_mean(values: list[float], start: int, end: int) -> float:
    if not values:
        return 0.0
    start = max(0, start)
    end = min(len(values), end)
    if end <= start:
        return 0.0
    return float(sum(values[start:end]) / (end - start))


def spectral_flatness(magnitudes: np.ndarray) -> float:
    positive = magnitudes[magnitudes > 1e-10]
    if positive.size == 0:
        return 0.0
    geometric = float(np.exp(np.mean(np.log(positive))))
    arithmetic = float(np.mean(positive))
    return min(1.0, geometric / max(arithmetic, 1e-10))


class MetricsTracker:
    def __init__(self) -> None:
        self._prev_bass = 0.0
        self._prev_flux_bass: float | None = None
        self._bass_history: list[float] = []
        self._flux_history: list[float] = []
        self._onset_times: list[float] = []
        self._flatness = 0.0
        self._tonality = 0.0
        self._bpm = 0.0
        self._bpm_confidence = 0.0
        self._beat_times: list[float] = []
        self._last_beat_at: float | None = None
        self._beat_phase = 0.0
        self._beat_pulse = 0.0
        self._transient = 0.0
        self._rms_slow = 0.0
        self._prev_rms = 0.0

    def update(
        self,
        *,
        rms: float,
        peak: float,
        spectrum: list[float],
        mono: np.ndarray | None = None,
        sample_rate: int = 44_100,
        blocksize: int = 1024,
    ) -> dict[str, float]:
        now = time.time()
        bass = band_mean(spectrum, 0, 16)
        sub = band_mean(spectrum, 0, 8)
        high = band_mean(spectrum, 58, 78)
        treble = band_mean(spectrum, 78, len(spectrum))
        vocal = band_mean(spectrum, 20, 55)
        total = band_mean(spectrum, 0, len(spectrum))

        crest = min(1.0, (peak / max(rms, 1e-6)) / 8.0)
        sub_ratio = min(1.0, sub / max(bass, 1e-6))
        vocal_band = min(1.0, vocal / max(total, 1e-6) * 1.8)
        hf_rolloff = min(1.0, treble / max(high, 1e-6))

        beat_detected = bass - self._prev_bass > 0.07 and bass > 0.1
        if beat_detected:
            self._onset_times.append(now)
            if self._last_beat_at is not None:
                interval = now - self._last_beat_at
                if 0.25 < interval < 1.4:
                    self._beat_times.append(interval)
                    if len(self._beat_times) > 12:
                        self._beat_times.pop(0)
            self._last_beat_at = now
            self._beat_pulse = min(1.0, self._beat_pulse + 0.9)
        self._prev_bass = bass
        self._beat_pulse *= 0.82
        self._transient *= 0.88
        self._onset_times = [stamp for stamp in self._onset_times if now - stamp < 2.0]
        onset_rate = min(1.0, len(self._onset_times) / 8.0)

        self._bass_history.append(bass)
        if len(self._bass_history) > 128:
            self._bass_history.pop(0)
        rhythm = self._rhythm_regularity(self._bass_history)

        if mono is not None and mono.size:
            windowed = mono * np.hanning(mono.size)
            magnitudes = np.abs(np.fft.rfft(windowed))
            self._flatness = spectral_flatness(magnitudes)
            self._tonality = min(1.0, 1.0 - self._flatness)

            bass_energy = float(np.mean(magnitudes[: max(2, magnitudes.size // 32)]))
            if self._prev_flux_bass is not None:
                flux = max(0.0, bass_energy - self._prev_flux_bass)
                self._flux_history.append(flux)
                if len(self._flux_history) > 220:
                    self._flux_history.pop(0)
            self._prev_flux_bass = bass_energy
            self._bpm, self._bpm_confidence = MetricsTracker._bpm_from_flux(
                sample_rate, blocksize, self._flux_history
            )

        beat_interval = 60.0 / self._bpm if self._bpm > 70 else 0.0
        if len(self._beat_times) >= 2:
            beat_interval = float(np.median(self._beat_times))
        if self._last_beat_at and beat_interval > 0:
            self._beat_phase = ((now - self._last_beat_at) / beat_interval) % 1.0

        self._rms_slow = self._rms_slow * 0.992 + rms * 0.008
        if rms > self._rms_slow * 1.38 + 0.012 and rms - self._prev_rms > 0.025:
            self._transient = min(1.0, self._transient + 0.95)
        self._prev_rms = rms

        return {
            "crest": round(crest, 4),
            "subRatio": round(sub_ratio, 4),
            "vocal": round(vocal_band, 4),
            "hfRolloff": round(hf_rolloff, 4),
            "onsetRate": round(onset_rate, 4),
            "rhythm": round(rhythm, 4),
            "flatness": round(self._flatness, 4),
            "tonality": round(self._tonality, 4),
            "bpm": round(self._bpm, 2),
            "bpmConfidence": round(self._bpm_confidence, 4),
            "beatPhase": round(self._beat_phase, 4),
            "beatPulse": round(self._beat_pulse, 4),
            "transient": round(self._transient, 4),
        }

    @staticmethod
    def _rhythm_regularity(history: list[float]) -> float:
        if len(history) < 32:
            return 0.0
        arr = np.asarray(history, dtype=np.float32)
        arr -= float(np.mean(arr))
        denom = float(np.std(arr))
        if denom <= 1e-6:
            return 0.0
        arr /= denom
        corr = np.correlate(arr, arr, mode="full")
        mid = len(corr) // 2
        segment = corr[mid + 8 : mid + 24]
        if segment.size == 0:
            return 0.0
        base = float(corr[mid]) if corr[mid] > 0 else 1.0
        return min(1.0, float(np.max(segment)) / base)

    @staticmethod
    def _bpm_from_flux(sample_rate: int, blocksize: int, flux_history: list[float]) -> tuple[float, float]:
        if len(flux_history) < 48 or blocksize <= 0 or sample_rate <= 0:
            return 0.0, 0.0

        arr = np.asarray(flux_history, dtype=np.float32)
        arr -= float(np.mean(arr))
        std = float(np.std(arr))
        if std <= 1e-6:
            return 0.0, 0.0
        arr /= std

        corr = np.correlate(arr, arr, mode="full")
        mid = len(corr) // 2
        blocks_per_second = sample_rate / blocksize
        min_lag = max(2, int(blocks_per_second * 60 / 170))
        max_lag = min(len(corr) - mid - 1, int(blocks_per_second * 60 / 70))
        if max_lag <= min_lag:
            return 0.0, 0.0

        segment = corr[mid + min_lag : mid + max_lag + 1]
        best_idx = int(np.argmax(segment))
        best_lag = min_lag + best_idx
        peak = float(segment[best_idx])
        base = float(corr[mid]) if corr[mid] > 0 else 1.0
        confidence = min(1.0, peak / base)
        bpm = 60.0 * blocks_per_second / best_lag
        return bpm, confidence


LOOPBACK_DEVICE_HINTS = (
    "blackhole",
    "loopback",
    "soundflower",
    "vb-audio",
    "virtual cable",
    "stereo mix",
    "what u hear",
)


def catap_available() -> bool:
    try:
        from .audio_tap import catap_available as available
    except ImportError:
        from audio_visualizer.audio_tap import catap_available as available

    return available()


def resolve_audio_source(requested: str | None, *, device: str | int | None = None) -> str:
    del device
    source = (requested or os.environ.get("AUDIO_SOURCE") or "auto").strip().lower()
    if source == "auto":
        return "tap" if catap_available() else "device"
    if source in {"tap", "device"}:
        return source
    raise RuntimeError("Audio source must be one of: auto, tap, device.")


def create_live_analyzer(
    state: AudioState,
    *,
    audio_source: str,
    device: str | int | None,
    sample_rate: int,
    blocksize: int,
) -> SoundDeviceAnalyzer | Any:
    if audio_source == "tap":
        try:
            from .audio_tap import CatapAnalyzer
        except ImportError:
            from audio_visualizer.audio_tap import CatapAnalyzer

        process_name = resolve_tap_process_name(device)
        return CatapAnalyzer(
            state,
            sample_rate=sample_rate,
            blocksize=blocksize,
            process_name=process_name,
        )

    return SoundDeviceAnalyzer(
        state,
        device=device,
        sample_rate=sample_rate,
        blocksize=blocksize,
    )


INPUT_DEVICE_HINTS = (
    "microphone",
    " mic",
    "iphone",
    "headset",
    "airpods",
    "built-in",
    "external",
    "usb audio",
    "line in",
)


def device_looks_like_input_hardware(name: str) -> bool:
    lowered = name.lower()
    return any(hint in lowered for hint in INPUT_DEVICE_HINTS)


def resolve_tap_process_name(device: str | int | None) -> str | None:
    if not isinstance(device, str) or not device.strip():
        return None
    lowered = device.strip().lower()
    if lowered in {"tap", "system", "system audio tap"}:
        return None
    if device_looks_like_loopback(device) or device_looks_like_input_hardware(device):
        return None
    return device.strip()


def device_looks_like_loopback(name: str) -> bool:
    lowered = name.lower()
    return any(hint in lowered for hint in LOOPBACK_DEVICE_HINTS)


def find_loopback_input_device(sd: Any) -> int | None:
    devices = sd.query_devices()
    for hint in LOOPBACK_DEVICE_HINTS:
        for index, device in enumerate(devices):
            if int(device.get("max_input_channels", 0)) <= 0:
                continue
            name = str(device.get("name", "")).lower()
            if hint in name:
                return index
    return None


def resolve_input_device(sd: Any, selector: str | int | None) -> int | None:
    if selector is None or selector == "":
        return find_loopback_input_device(sd)

    if isinstance(selector, int):
        return selector

    selector_text = str(selector).strip()
    if selector_text.isdigit():
        return int(selector_text)

    devices = sd.query_devices()
    matches: list[int] = []
    for index, device in enumerate(devices):
        if int(device.get("max_input_channels", 0)) <= 0:
            continue
        if selector_text.lower() in str(device.get("name", "")).lower():
            matches.append(index)

    if not matches:
        raise RuntimeError(f"No input device matched {selector_text!r}. Try `--list-devices`.")
    return matches[0]


def list_devices() -> int:
    try:
        import sounddevice as sd
    except ImportError:
        print("sounddevice is not installed. Run: python3 -m pip install -r requirements.txt")
        return 1

    devices = sd.query_devices()
    print("Input devices:")
    for index, device in enumerate(devices):
        channels = int(device.get("max_input_channels", 0))
        if channels > 0:
            rate = int(float(device.get("default_samplerate") or 0))
            print(f"  {index:>2}  {device.get('name')}  ({channels} ch, {rate} Hz)")
    return 0


class VisualizerServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        *,
        state: AudioState,
        static_dir: Path,
        analyzer: SoundDeviceAnalyzer | DemoAnalyzer | None = None,
        demo: bool = False,
        settings: PersistentSettings | None = None,
    ) -> None:
        super().__init__(server_address, handler_class)
        self.state = state
        self.static_dir = static_dir
        self.analyzer = analyzer
        self.demo = demo
        self.settings = settings or PersistentSettings()
        self._clients = 0
        self._clients_lock = threading.Lock()
        self._analyzer_lock = threading.Lock()
        self._capture_paused = False
        self._track_cache: dict[str, Any] | None = None
        self._track_cache_time = 0.0
        self.port = int(server_address[1])
        self.spotify: SpotifyService | None = None
        if MEDIA_CONTROL_AVAILABLE and SpotifyService is not None:
            self.spotify = SpotifyService(port=self.port)

    def payload(self) -> dict[str, Any]:
        device_index = None
        sample_rate = 44_100
        if isinstance(self.analyzer, SoundDeviceAnalyzer):
            device_index = self.analyzer.device_index
            sample_rate = self.analyzer.sample_rate
        elif hasattr(self.analyzer, "sample_rate"):
            sample_rate = int(getattr(self.analyzer, "sample_rate", 44_100) or 44_100)
        payload = self.state.to_payload(self.clients, demo=self.demo, device_index=device_index)
        payload["sampleRate"] = sample_rate
        payload["settings"] = self.settings.snapshot()
        payload["mediaControl"] = MEDIA_CONTROL_AVAILABLE
        payload["spotifyEnabled"] = self.spotify is not None and self.spotify.enabled
        payload["spotifyAuthenticated"] = False
        if self.spotify is not None:
            # This payload is emitted at 60 Hz. Never call Spotify's network API here.
            spotify_status = self.spotify.cached_status()
            payload["spotifyAuthenticated"] = bool(spotify_status.get("authenticated"))
            payload["spotifyUser"] = spotify_status.get("display_name") or ""
        return payload

    def settings_payload(self) -> dict[str, Any]:
        return {"ok": True, "settings": self.settings.snapshot(), **self.payload()}

    def track_payload(self, *, force: bool = False) -> dict[str, Any]:
        now = time.time()
        if self.spotify is not None:
            try:
                status = self.spotify.cached_status()
                if status.get("authenticated"):
                    if not force and self._track_cache is not None and now - self._track_cache_time < 1.0:
                        return self._track_cache
                    state = self.spotify.player_state()
                    self._track_cache = state
                    self._track_cache_time = now
                    return state
            except RuntimeError:
                pass
        if not force and self._track_cache is not None and now - self._track_cache_time < 1.0:
            return self._track_cache
        self._track_cache = current_track_metadata()
        self._track_cache_time = now
        return self._track_cache

    def invalidate_track_cache(self) -> None:
        self._track_cache = None
        self._track_cache_time = 0.0

    def apply_settings(self, payload: dict[str, Any]) -> dict[str, Any]:
        audio_update: dict[str, Any] = {}
        if "gain" in payload:
            self.state.set_gain(float(payload["gain"]))
            audio_update["gain"] = self.state.current_gain()
        if "threshold" in payload:
            self.state.set_threshold(float(payload["threshold"]))
            audio_update["threshold"] = self.state.threshold
        settings_update = dict(payload.get("settings") or {})
        if audio_update:
            settings_update["audio"] = {
                **dict(settings_update.get("audio") or {}),
                **audio_update,
            }
        if "visual" in payload:
            settings_update["visual"] = payload["visual"]
        if settings_update:
            self.settings.update(settings_update)
        return self.payload()

    def switch_input_device(self, device_index: int) -> dict[str, Any]:
        if self.demo:
            raise RuntimeError("Device switching is unavailable in demo mode.")
        if not isinstance(self.analyzer, SoundDeviceAnalyzer):
            raise RuntimeError("No live input analyzer is available.")
        with self._analyzer_lock:
            self.analyzer.switch_device(device_index)
            self.settings.update(
                {
                    "audio": {
                        "deviceIndex": self.analyzer.device_index,
                        "deviceName": self.analyzer.device_name,
                    }
                }
            )
        return self.payload()

    def set_capture_paused(self, paused: bool) -> dict[str, Any]:
        paused = bool(paused)
        with self._analyzer_lock:
            if paused == self._capture_paused:
                return {"ok": True, "capturePaused": self._capture_paused}
            if self.analyzer is not None:
                if paused:
                    self.analyzer.stop()
                else:
                    self.analyzer.start()
            self._capture_paused = paused
        return {"ok": True, "capturePaused": self._capture_paused}

    @property
    def clients(self) -> int:
        with self._clients_lock:
            return self._clients

    def handle_error(self, request: Any, client_address: Any) -> None:
        if os.environ.get("VISUALIZER_HTTP_LOGS") == "1":
            super().handle_error(request, client_address)

    @contextlib.contextmanager
    def client_connected(self) -> Any:
        with self._clients_lock:
            self._clients += 1
        try:
            yield
        finally:
            with self._clients_lock:
                self._clients -= 1


class VisualizerHandler(BaseHTTPRequestHandler):
    server: VisualizerServer

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/":
            self.serve_file("index.html")
        elif path == "/events":
            self.serve_events()
        elif path == "/health":
            self.serve_json({"ok": True, **self.server.payload()})
        elif path == "/settings":
            self.serve_json(self.server.settings_payload())
        elif path == "/track":
            self.serve_json(self.server.track_payload())
        elif path == "/devices":
            self.serve_device_json()
        elif path.startswith("/spotify/"):
            self.serve_spotify_get(path, parsed)
        elif path.startswith("/static/"):
            self.serve_file(path.removeprefix("/static/"))
        else:
            self.send_error(404, "Not found")

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            self.send_error(400, "Invalid JSON")
            return

        try:
            if path == "/settings":
                self.serve_json(self.server.apply_settings(payload))
            elif path == "/device":
                device_index = int(payload.get("index"))
                self.serve_json(self.server.switch_input_device(device_index))
            elif path == "/visibility":
                self.serve_json(self.server.set_capture_paused(bool(payload.get("hidden"))))
            elif path == "/media/control":
                action = str(payload.get("action") or "").strip().lower()
                position = payload.get("position", payload.get("time"))
                seek_position = float(position) if position is not None else None
                self.server.invalidate_track_cache()
                if self.server.spotify and self.server.spotify.status().get("authenticated"):
                    self.serve_json(self.server.spotify.control(action, position=seek_position))
                else:
                    self.serve_json(media_control(action, seek_position))
            elif path.startswith("/spotify/"):
                self.serve_spotify_post(path, payload)
            else:
                self.send_error(404, "Not found")
        except Exception as exc:
            self.serve_json({"ok": False, "error": str(exc)}, status=400)

    def serve_events(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        with self.server.client_connected():
            while True:
                try:
                    payload = self.server.payload()
                    data = f"data: {json.dumps(payload, separators=(',', ':'))}\n\n"
                    self.wfile.write(data.encode("utf-8"))
                    self.wfile.flush()
                    time.sleep(1 / 60)
                except (BrokenPipeError, ConnectionResetError, TimeoutError):
                    break
                except OSError:
                    break

    def serve_file(self, relative_path: str) -> None:
        safe_path = Path(relative_path)
        if safe_path.is_absolute() or ".." in safe_path.parts:
            self.send_error(400, "Bad path")
            return

        file_path = self.server.static_dir / safe_path
        if not file_path.is_file():
            self.send_error(404, "Not found")
            return

        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def serve_json(self, payload: dict[str, Any], *, status: int = 200) -> None:
        data = json.dumps(payload, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def serve_device_json(self) -> None:
        try:
            import sounddevice as sd

            devices = [
                {
                    "index": index,
                    "name": device.get("name"),
                    "inputChannels": int(device.get("max_input_channels", 0)),
                    "sampleRate": int(float(device.get("default_samplerate") or 0)),
                }
                for index, device in enumerate(sd.query_devices())
                if int(device.get("max_input_channels", 0)) > 0
            ]
            self.serve_json({"devices": devices})
        except Exception as exc:
            self.serve_json({"devices": [], "error": str(exc)})

    def _spotify(self) -> SpotifyService:
        if self.server.spotify is None:
            raise RuntimeError("Spotify integration is unavailable on this platform.")
        return self.server.spotify

    def _request_is_loopback(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].strip().lower()
        return host in {"127.0.0.1", "localhost"}

    def serve_spotify_get(self, path: str, parsed: Any) -> None:
        try:
            spotify = self._spotify()
            if path == "/spotify/status":
                self.serve_json(spotify.status())
                return
            if path == "/spotify/auth/start":
                if not self._request_is_loopback():
                    self.serve_json({"ok": False, "error": "Auth must start from localhost"}, status=403)
                    return
                self.serve_json(spotify.begin_auth())
                return
            if path == "/spotify/playlists":
                self.serve_json(spotify.playlists())
                return
            if path == "/spotify/player":
                self.server.invalidate_track_cache()
                self.serve_json(spotify.player_state())
                return
            if path.startswith("/spotify/playlists/") and path.endswith("/tracks"):
                playlist_id = path.removeprefix("/spotify/playlists/").removesuffix("/tracks")
                self.serve_json(spotify.playlist_tracks(playlist_id))
                return
            if path == "/spotify/search":
                query = parse_qs(parsed.query).get("q", [""])[0]
                self.serve_json(spotify.search(query))
                return
            if path == "/spotify/callback":
                if not self._request_is_loopback():
                    self.serve_spotify_callback_page(
                        ok=False,
                        message="Callback rejected: not a local loopback request.",
                    )
                    return
                query = parse_qs(parsed.query)
                code = (query.get("code") or [""])[0]
                state = (query.get("state") or [None])[0]
                error = (query.get("error") or [None])[0]
                if error:
                    self.serve_spotify_callback_page(ok=False, message=str(error))
                    return
                if not code or not state:
                    self.serve_spotify_callback_page(
                        ok=False,
                        message="Missing authorization code or state.",
                    )
                    return
                spotify.complete_auth(code=code, state=state)
                self.server.invalidate_track_cache()
                self.serve_spotify_callback_page(
                    ok=True,
                    message="Spotify connected. You can return to Music Oscilloscope.",
                )
                return
            self.send_error(404, "Not found")
        except Exception as exc:
            if path == "/spotify/callback":
                self.serve_spotify_callback_page(ok=False, message=str(exc))
                return
            self.serve_json({"ok": False, "error": str(exc)}, status=400)

    def serve_spotify_callback_page(self, *, ok: bool, message: str) -> None:
        title = "Spotify connected" if ok else "Spotify login failed"
        status_flag = "connected" if ok else "error"
        safe_message = (
            message.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace('"', "&quot;")
        )
        html = f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
    <style>
      body {{
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #020403;
        color: #89ffb9;
        font: 14px/1.5 "IBM Plex Mono", Menlo, monospace;
      }}
      main {{
        max-width: 28rem;
        padding: 1.5rem;
        border: 1px solid rgba(137, 255, 185, 0.28);
        background: rgba(2, 4, 3, 0.96);
      }}
      h1 {{
        margin: 0 0 0.5rem;
        font-size: 1rem;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }}
      p {{ margin: 0; color: rgba(137, 255, 185, 0.72); }}
      a {{ color: #c8ffd6; }}
    </style>
  </head>
  <body>
    <main>
      <h1>{title}</h1>
      <p>{safe_message}</p>
      <p style="margin-top:1rem"><a href="/?spotify={status_flag}">Back to visualizer</a></p>
    </main>
    <script>
      try {{
        if (window.opener) {{
          window.opener.postMessage({{ type: "spotify-auth", ok: {str(ok).lower()} }}, window.location.origin);
        }}
      }} catch (e) {{}}
      window.setTimeout(function () {{
        window.location.replace("/?spotify={status_flag}");
      }}, 900);
    </script>
  </body>
</html>
"""
        data = html.encode("utf-8")
        self.send_response(200 if ok else 400)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def serve_spotify_post(self, path: str, payload: dict[str, Any]) -> None:
        try:
            spotify = self._spotify()
            if path == "/spotify/play":
                self.server.invalidate_track_cache()
                self.serve_json(
                    spotify.play_track(
                        uri=payload.get("uri"),
                        track_id=payload.get("id") or payload.get("track_id"),
                        context_uri=payload.get("context_uri"),
                    )
                )
                return
            if path == "/spotify/queue":
                self.serve_json(
                    spotify.queue_track(
                        uri=payload.get("uri"),
                        track_id=payload.get("id") or payload.get("track_id"),
                    )
                )
                return
            if path == "/spotify/control":
                action = str(payload.get("action") or "").strip().lower()
                position = payload.get("position", payload.get("time"))
                seek_position = float(position) if position is not None else None
                self.server.invalidate_track_cache()
                self.serve_json(spotify.control(action, position=seek_position))
                return
            if path == "/spotify/disconnect":
                self.server.invalidate_track_cache()
                self.serve_json(spotify.disconnect())
                return
            if path == "/spotify/auth/complete":
                redirect_url = str(payload.get("redirect_url") or payload.get("url") or "").strip()
                self.server.invalidate_track_cache()
                self.serve_json(spotify.complete_auth_from_redirect(redirect_url))
                return
            if path == "/spotify/auth/open-browser":
                if not self._request_is_loopback():
                    self.serve_json({"ok": False, "error": "Auth must start from localhost"}, status=403)
                    return
                auth_url = str(payload.get("auth_url") or payload.get("url") or "").strip()
                from urllib.parse import urlparse

                parsed = urlparse(auth_url)
                if parsed.scheme != "https" or (parsed.hostname or "").lower() != "accounts.spotify.com":
                    self.serve_json({"ok": False, "error": "Refusing to open non-Spotify URL"}, status=400)
                    return
                opened = bool(webbrowser.open_new_tab(auth_url))
                self.serve_json({"ok": opened, "opened": opened})
                return
            self.send_error(404, "Not found")
        except Exception as exc:
            self.serve_json({"ok": False, "error": str(exc)}, status=400)

    def redirect(self, location: str) -> None:
        self.send_response(302)
        self.send_header("Location", location)
        self.end_headers()

    def log_message(self, format: str, *args: Any) -> None:
        if os.environ.get("VISUALIZER_HTTP_LOGS") == "1":
            super().log_message(format, *args)


class AutoOpener:
    def __init__(
        self,
        *,
        state: AudioState,
        server: VisualizerServer,
        url: str,
        mode: str,
        cooldown: float,
    ) -> None:
        self.state = state
        self.server = server
        self.url = url
        self.mode = mode
        self.cooldown = cooldown
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_opened = 0.0
        self._was_active = False

    def start(self) -> None:
        if self.mode == "never":
            return
        if self.mode == "start":
            self.open_tab()
            return
        self._thread = threading.Thread(target=self._run, name="auto-open-browser", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=1.0)

    def _run(self) -> None:
        while not self._stop_event.wait(0.25):
            active = self.state.snapshot().active
            rising_edge = active and not self._was_active
            self._was_active = active

            if not rising_edge:
                continue
            if self.server.clients > 0:
                continue
            if time.time() - self._last_opened < self.cooldown:
                continue
            self.open_tab()

    def open_tab(self) -> None:
        self._last_opened = time.time()
        webbrowser.open_new_tab(self.url)


class VisualizerRuntime:
    def __init__(
        self,
        *,
        host: str,
        port: int,
        state: AudioState,
        analyzer: SoundDeviceAnalyzer | DemoAnalyzer | Any,
        demo: bool,
        open_mode: str,
        cooldown: float,
        settings: PersistentSettings,
        audio_source: str = "device",
    ) -> None:
        self.host = host
        self.port = port
        self.state = state
        self.analyzer = analyzer
        self.demo = demo
        self.open_mode = open_mode
        self.cooldown = cooldown
        self.settings = settings
        self.audio_source = audio_source
        self.server: VisualizerServer | None = None
        self.opener: AutoOpener | None = None
        self._serve_thread: threading.Thread | None = None
        self._stop_lock = threading.Lock()
        self._started = False

    @classmethod
    def from_args(cls, args: argparse.Namespace) -> "VisualizerRuntime":
        settings = PersistentSettings()
        saved_audio = dict(settings.snapshot().get("audio") or {})
        threshold = float(saved_audio.get("threshold") or args.threshold)
        gain = float(saved_audio.get("gain") or 1.0)
        device = args.device or saved_audio.get("deviceName") or None
        state = AudioState(
            threshold=threshold,
            bins=args.bins,
            waveform_bins=args.waveform_bins,
            gain=gain,
        )
        analyzer: SoundDeviceAnalyzer | DemoAnalyzer | Any
        if args.demo:
            analyzer = DemoAnalyzer(state, sample_rate=args.sample_rate)
        else:
            audio_source = resolve_audio_source(args.audio_source, device=device)
            tap_device = args.device if audio_source == "tap" else device
            analyzer = create_live_analyzer(
                state,
                audio_source=audio_source,
                device=tap_device,
                sample_rate=args.sample_rate,
                blocksize=args.blocksize,
            )
        return cls(
            host=args.host,
            port=args.port,
            state=state,
            analyzer=analyzer,
            demo=args.demo,
            open_mode=args.open,
            cooldown=args.cooldown,
            settings=settings,
            audio_source=resolve_audio_source(args.audio_source, device=device) if not args.demo else "demo",
        )

    def start(self) -> RuntimeStatus:
        if self._started:
            return self.status()

        try:
            self.analyzer.start()
        except Exception as exc:
            raise RuntimeError(f"Could not start audio input: {exc}") from exc

        try:
            self.server = choose_server(
                self.host,
                self.port,
                self.state,
                analyzer=self.analyzer,
                demo=self.demo,
                settings=self.settings,
            )
        except Exception:
            self.analyzer.stop()
            raise

        self.opener = AutoOpener(
            state=self.state,
            server=self.server,
            url=self.url,
            mode=self.open_mode,
            cooldown=self.cooldown,
        )
        self.opener.start()
        self._started = True
        return self.status()

    def start_background(self) -> RuntimeStatus:
        status = self.start()
        if self._serve_thread is None or not self._serve_thread.is_alive():
            self._serve_thread = threading.Thread(
                target=self.serve_forever,
                kwargs={"poll_interval": 0.25},
                name="visualizer-http",
                daemon=True,
            )
            self._serve_thread.start()
        return status

    def serve_forever(self, *, poll_interval: float = 0.25) -> None:
        if not self._started or self.server is None:
            raise RuntimeError("Visualizer runtime has not been started.")
        self.server.serve_forever(poll_interval=poll_interval)

    def stop(self) -> None:
        with self._stop_lock:
            opener = self.opener
            server = self.server
            serve_thread = self._serve_thread

            self.opener = None
            self.server = None
            self._serve_thread = None
            self._started = False

            if opener is not None:
                opener.stop()

            if server is not None:
                with contextlib.suppress(Exception):
                    server.shutdown()

            if (
                serve_thread is not None
                and serve_thread.is_alive()
                and serve_thread is not threading.current_thread()
            ):
                serve_thread.join(timeout=2.0)

            self.analyzer.stop()

            if server is not None:
                with contextlib.suppress(Exception):
                    server.server_close()

    @property
    def url(self) -> str:
        if self.server is None:
            raise RuntimeError("Visualizer server is not ready yet.")
        actual_port = int(self.server.server_address[1])
        return normalize_url(self.host, actual_port)

    def status(self) -> RuntimeStatus:
        snap = self.state.snapshot()
        capture_ready = (
            self.demo
            or self.audio_source == "tap"
            or device_looks_like_loopback(snap.device)
        )
        return RuntimeStatus(
            url=self.url,
            device_name=snap.device,
            demo=self.demo,
            capture_ready=capture_ready,
            audio_source=self.audio_source,
        )


def choose_server(
    host: str,
    port: int,
    state: AudioState,
    *,
    analyzer: SoundDeviceAnalyzer | DemoAnalyzer | None = None,
    demo: bool = False,
    settings: PersistentSettings | None = None,
) -> VisualizerServer:
    candidates = [port] if port == 0 else [port, *range(port + 1, port + 20)]
    last_error: OSError | None = None

    for candidate in candidates:
        try:
            return VisualizerServer(
                (host, candidate),
                VisualizerHandler,
                state=state,
                static_dir=STATIC_DIR,
                analyzer=analyzer,
                demo=demo,
                settings=settings,
            )
        except OSError as exc:
            last_error = exc
            if port == 0:
                break

    raise RuntimeError(f"Could not bind to {host}:{port}: {last_error}") from last_error


def normalize_url(host: str, port: int, *, mode: str | None = None) -> str:
    display_host = "127.0.0.1" if host in {"", "0.0.0.0"} else host
    url = f"http://{display_host}:{port}/"
    if mode:
        url += f"?mode={mode}"
    return url


def print_capture_setup_hint(*, capture_ready: bool, audio_source: str) -> None:
    if audio_source == "tap":
        print(
            "System audio tap active. Play music in Spotify, Apple Music, or any app.",
            flush=True,
        )
        print(
            "If macOS asks for permission, allow audio capture for this app or terminal.",
            flush=True,
        )
        return
    if capture_ready:
        print(
            "Loopback input detected. Route system audio through it if visuals stay quiet.",
            flush=True,
        )
        return
    if catap_available():
        print(
            "No loopback input found. Restart with `--audio-source tap` to use Core Audio taps.",
            flush=True,
        )
        return
    print(
        "No audio capture available. On macOS 14.2+, install requirements-live.txt for "
        "Core Audio taps, or install BlackHole and route system audio through it.",
        flush=True,
    )
    print("BlackHole setup: https://existential.audio/blackhole/", flush=True)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Monitor laptop audio and launch a live visualizer.")
    parser.add_argument("--host", default=os.environ.get("VISUALIZER_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("VISUALIZER_PORT", "8765")))
    parser.add_argument("--device", default=os.environ.get("AUDIO_DEVICE"))
    parser.add_argument(
        "--audio-source",
        choices=("auto", "tap", "device"),
        default=os.environ.get("AUDIO_SOURCE", "auto"),
        help="Capture via Core Audio taps (auto/tap) or a loopback input device (device).",
    )
    parser.add_argument(
        "--spotify",
        action="store_true",
        help="Shortcut for live playback: open the oscilloscope immediately.",
    )
    parser.add_argument("--list-devices", action="store_true")
    parser.add_argument("--demo", action="store_true", help="Use a generated signal instead of an input device.")
    parser.add_argument(
        "--open",
        choices=("auto", "start", "never"),
        default=os.environ.get("VISUALIZER_OPEN", "auto"),
        help="Open browser on audio, immediately, or never.",
    )
    parser.add_argument(
        "--threshold",
        type=float,
        default=float(os.environ.get("AUDIO_THRESHOLD", "0.015")),
        help="RMS level that counts as music being active.",
    )
    parser.add_argument("--cooldown", type=float, default=45.0)
    parser.add_argument("--sample-rate", type=int, default=44_100)
    parser.add_argument("--blocksize", type=int, default=1024)
    parser.add_argument("--bins", type=int, default=DEFAULT_BINS)
    parser.add_argument("--waveform-bins", type=int, default=DEFAULT_WAVEFORM_BINS)
    return parser.parse_args(argv)


def prepare_args(args: argparse.Namespace) -> argparse.Namespace:
    if args.spotify:
        args.open = "start"
    return args


def print_runtime_status(status: RuntimeStatus, args: argparse.Namespace) -> None:
    print(f"Visualizer listening at {status.url}", flush=True)
    print(f"Audio source: {status.device_name} ({status.audio_source})", flush=True)
    if (
        not status.demo
        and status.audio_source == "device"
        and (args.audio_source or "auto") == "auto"
        and not catap_available()
    ):
        print(
            "Core Audio taps unavailable in this Python environment. "
            "Activate the project venv and run `python -m pip install -r requirements-live.txt`, "
            "or use `python -m audio_visualizer --audio-source tap` after installing catap.",
            flush=True,
        )
    if not status.demo and (args.spotify or not status.capture_ready):
        print_capture_setup_hint(
            capture_ready=status.capture_ready,
            audio_source=status.audio_source,
        )
    if args.open == "auto":
        print("Waiting for audio before opening a browser tab.", flush=True)


def main(argv: list[str] | None = None) -> int:
    args = prepare_args(parse_args(argv))

    if args.list_devices:
        return list_devices()

    runtime = VisualizerRuntime.from_args(args)

    try:
        status = runtime.start()
    except Exception as exc:
        print(exc)
        return 2

    print_runtime_status(status, args)

    try:
        runtime.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        print("\nStopping visualizer.", flush=True)
    finally:
        runtime.stop()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

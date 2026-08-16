from __future__ import annotations

import contextlib
import os
import sys
import threading
from typing import TYPE_CHECKING, Any

import numpy as np

if TYPE_CHECKING:
    from .app import AudioBlockProcessor, AudioState


def catap_available() -> bool:
    if sys.platform != "darwin":
        return False
    try:
        import catap  # noqa: F401
    except ImportError:
        return False
    return True


def decode_tap_buffer(buffer: Any) -> tuple[np.ndarray, np.ndarray | None]:
    fmt = buffer.format
    if fmt.is_float:
        samples = np.frombuffer(buffer.data, dtype=np.float32)
    elif fmt.bits_per_sample == 16:
        samples = np.frombuffer(buffer.data, dtype=np.int16).astype(np.float32) / 32768.0
    elif fmt.bits_per_sample == 32:
        samples = np.frombuffer(buffer.data, dtype=np.int32).astype(np.float32) / 2_147_483_648.0
    else:
        raise ValueError(f"Unsupported tap bit depth: {fmt.bits_per_sample}")

    if fmt.num_channels >= 2:
        interleaved = samples.reshape(-1, fmt.num_channels)
        return interleaved[:, 0].copy(), interleaved[:, 1].copy()
    return samples.copy(), None


class _StereoBlockAccumulator:
    def __init__(self, blocksize: int) -> None:
        self.blocksize = blocksize
        self._left = np.empty(0, dtype=np.float32)
        self._right = np.empty(0, dtype=np.float32)

    def push(
        self,
        left: np.ndarray,
        right: np.ndarray | None,
    ) -> list[tuple[np.ndarray, np.ndarray]]:
        self._left = np.concatenate((self._left, np.asarray(left, dtype=np.float32)))
        if right is not None:
            self._right = np.concatenate((self._right, np.asarray(right, dtype=np.float32)))
        else:
            self._right = np.concatenate((self._right, np.asarray(left, dtype=np.float32)))

        blocks: list[tuple[np.ndarray, np.ndarray]] = []
        while self._left.size >= self.blocksize:
            block_left = self._left[: self.blocksize].copy()
            block_right = self._right[: self.blocksize].copy()
            self._left = self._left[self.blocksize :]
            self._right = self._right[self.blocksize :]
            blocks.append((block_left, block_right))
        return blocks


class CatapAnalyzer:
    """Capture macOS process output through Core Audio taps (macOS 14.2+)."""

    def __init__(
        self,
        state: AudioState,
        *,
        sample_rate: int,
        blocksize: int,
        process_name: str | None = None,
    ) -> None:
        self.state = state
        self.sample_rate = sample_rate
        self.blocksize = blocksize
        self.process_name = process_name
        self.device_name = "System audio tap"
        self._session: Any | None = None
        self._processor: AudioBlockProcessor | None = None
        self._accumulator: _StereoBlockAccumulator | None = None
        self._switch_lock = threading.Lock()

    @property
    def device_index(self) -> None:
        return None

    def start(self) -> None:
        if not catap_available():
            raise RuntimeError(
                "Core Audio taps require macOS 14.2+ and the `catap` package. "
                "Install with `python -m pip install -r requirements-live.txt`, "
                "or use `--audio-source device` with a loopback input."
            )

        from .app import BUTTERCHURN_PCM_SIZE
        from catap import record_process, record_system_audio

        processor = self._new_processor()
        self._processor = processor
        accumulator = _StereoBlockAccumulator(self.blocksize)
        self._accumulator = accumulator

        def on_buffer(buffer: Any) -> None:
            active = self._processor
            if active is None:
                return
            try:
                left, right = decode_tap_buffer(buffer)
                for block_left, block_right in accumulator.push(left, right):
                    active.process(
                        block_left,
                        block_right,
                        frames=self.blocksize,
                        device_name=self.device_name,
                        source="tap",
                    )
            except Exception as exc:
                if os.environ.get("VISUALIZER_TAP_DEBUG") == "1":
                    print(f"Tap buffer error: {exc}", flush=True)

        if self.process_name:
            self.device_name = f"{self.process_name} (audio tap)"
            self._session = record_process(
                self.process_name,
                on_buffer=on_buffer,
                max_pending_buffers=64,
            )
        else:
            self.device_name = "System audio tap"
            self._session = record_system_audio(on_buffer=on_buffer, max_pending_buffers=64)

        self._session.start()
        stream_format = self._session.stream_format
        if stream_format is not None and stream_format.sample_rate > 0 and self._processor is not None:
            self.sample_rate = int(stream_format.sample_rate)
            self._processor.sample_rate = self.sample_rate

        self.state.update(
            rms=0.0,
            peak=0.0,
            spectrum=[0.0] * self.state.bins,
            waveform=[0.0] * self.state.waveform_bins,
            pcm=[0.0] * BUTTERCHURN_PCM_SIZE,
            pcm_right=[0.0] * BUTTERCHURN_PCM_SIZE,
            device=self.device_name,
            source="tap",
        )

    def stop(self) -> None:
        if self._session is not None:
            with contextlib.suppress(Exception):
                self._session.stop()
            self._session = None
        self._processor = None
        self._accumulator = None

    def switch_device(self, device_index: int) -> None:
        raise RuntimeError("Input device switching is unavailable while using Core Audio taps.")

    def _new_processor(self) -> AudioBlockProcessor:
        from .app import AudioBlockProcessor

        return AudioBlockProcessor(self.state, sample_rate=self.sample_rate)

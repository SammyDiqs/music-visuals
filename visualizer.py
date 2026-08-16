#!/usr/bin/env python3
"""Offline Alchemy-style music visualizer: audio → frames → MP4."""

from __future__ import annotations

import argparse
import os
import shutil
import sys

import cv2
import librosa
import numpy as np
from moviepy import AudioFileClip
from moviepy.video.io.ImageSequenceClip import ImageSequenceClip

# -----------------------------
# DEFAULT SETTINGS
# -----------------------------
DEFAULT_AUDIO = "song.mp3"
DEFAULT_OUTPUT = "alchemy_visualizer.mp4"
DEFAULT_WIDTH = 1080
DEFAULT_HEIGHT = 1080
DEFAULT_FPS = 30
DEFAULT_FRAME_DIR = "frames"
DEFAULT_PARTICLE_COUNT = 1200


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Render an Alchemy-style music visualizer MP4.")
    parser.add_argument("-a", "--audio", default=DEFAULT_AUDIO, help="Input audio file")
    parser.add_argument("-o", "--output", default=DEFAULT_OUTPUT, help="Output MP4 path")
    parser.add_argument("--width", type=int, default=DEFAULT_WIDTH)
    parser.add_argument("--height", type=int, default=DEFAULT_HEIGHT)
    parser.add_argument("--fps", type=int, default=DEFAULT_FPS)
    parser.add_argument(
        "--duration",
        type=float,
        default=None,
        help="Limit render length in seconds (useful for tests)",
    )
    parser.add_argument("--frames-dir", default=DEFAULT_FRAME_DIR)
    parser.add_argument("--particles", type=int, default=DEFAULT_PARTICLE_COUNT)
    parser.add_argument(
        "--keep-frames",
        action="store_true",
        help="Do not delete the frames directory after encoding",
    )
    return parser.parse_args()


def normalize(arr: np.ndarray) -> np.ndarray:
    arr = np.asarray(arr, dtype=np.float64)
    return arr / (np.max(arr) + 1e-6)


def smooth(arr: np.ndarray, amount: float = 0.85) -> np.ndarray:
    out = np.zeros_like(arr)
    for i in range(1, len(arr)):
        out[i] = out[i - 1] * amount + arr[i] * (1 - amount)
    return out


def analyze_audio(audio_file: str, fps: int, duration_limit: float | None) -> tuple:
    y, sr = librosa.load(audio_file, sr=None, mono=True)

    duration = librosa.get_duration(y=y, sr=sr)
    if duration_limit is not None:
        duration = min(duration, duration_limit)
        y = y[: int(duration * sr)]

    total_frames = int(duration * fps)
    hop_length = max(1, int(sr / fps))

    stft = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop_length))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)

    bass_bins = np.where((freqs >= 20) & (freqs < 180))[0]
    mid_bins = np.where((freqs >= 180) & (freqs < 2500))[0]
    high_bins = np.where((freqs >= 2500) & (freqs < 8000))[0]

    bass = normalize(np.mean(stft[bass_bins, :], axis=0))
    mid = normalize(np.mean(stft[mid_bins, :], axis=0))
    high = normalize(np.mean(stft[high_bins, :], axis=0))

    bass = smooth(bass, 0.80)
    mid = smooth(mid, 0.85)
    high = smooth(high, 0.70)

    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    onset_env = normalize(onset_env)

    return y, sr, duration, total_frames, bass, mid, high, onset_env


def render_frames(
    *,
    width: int,
    height: int,
    fps: int,
    total_frames: int,
    frame_dir: str,
    bass: np.ndarray,
    mid: np.ndarray,
    high: np.ndarray,
    onset_env: np.ndarray,
    particle_count: int,
) -> None:
    if os.path.exists(frame_dir):
        shutil.rmtree(frame_dir)
    os.makedirs(frame_dir)

    cx, cy = width // 2, height // 2
    trail = np.zeros((height, width, 3), dtype=np.float32)

    particles = np.random.rand(particle_count, 2)
    particles[:, 0] *= width
    particles[:, 1] *= height

    for frame in range(total_frames):
        t = frame / fps
        idx = min(frame, len(bass) - 1)

        b = bass[idx]
        m = mid[idx]
        h = high[idx]
        o = onset_env[idx] if idx < len(onset_env) else 0.0

        trail *= 0.91
        img = np.zeros((height, width, 3), dtype=np.float32)

        bg_strength = 8 + b * 25
        img[:, :, 0] += bg_strength * 0.2
        img[:, :, 1] += bg_strength * 0.05
        img[:, :, 2] += bg_strength * 0.4

        points = []
        n_points = 720
        symmetry = 6 + int(m * 8)
        base_radius = 180 + b * 180 + o * 120
        rotation = t * (0.4 + m * 2.5)

        for i in range(n_points):
            theta = (i / n_points) * np.pi * 2

            r = base_radius
            r += np.sin(theta * symmetry + t * 3.0) * (35 + m * 100)
            r += np.sin(theta * 17 - t * 4.5) * (10 + h * 60)
            r += np.sin(theta * 3 + t * 2.0) * (b * 90)

            angle = theta + rotation
            x = cx + np.cos(angle) * r
            y_pos = cy + np.sin(angle) * r
            points.append([int(x), int(y_pos)])

        points = np.array(points, dtype=np.int32)

        hue = int((t * 35 + b * 120 + h * 80) % 180)
        color_hsv = np.uint8([[[hue, 220, 255]]])
        color_bgr = cv2.cvtColor(color_hsv, cv2.COLOR_HSV2BGR)[0][0]
        color = tuple(int(c) for c in color_bgr)

        cv2.polylines(img, [points], isClosed=True, color=color, thickness=2, lineType=cv2.LINE_AA)

        for scale in (0.72, 1.25):
            scaled = []
            for p in points:
                sx = cx + (p[0] - cx) * scale
                sy = cy + (p[1] - cy) * scale
                scaled.append([int(sx), int(sy)])
            scaled = np.array(scaled, dtype=np.int32)
            cv2.polylines(img, [scaled], isClosed=True, color=color, thickness=1, lineType=cv2.LINE_AA)

        speed = 1.5 + b * 7 + h * 4
        color_arr = np.array(color, dtype=np.float32)

        for i in range(particle_count):
            x, y_pos = particles[i]
            dx = x - cx
            dy = y_pos - cy
            dist = np.sqrt(dx * dx + dy * dy) + 1.0
            angle = np.arctan2(dy, dx)

            swirl = angle + np.pi / 2
            swirl += np.sin(dist * 0.015 - t * 3) * (0.8 + m * 3)

            outward = b * 0.8 + o * 2.0
            vx = np.cos(swirl) * speed + (dx / dist) * outward * speed
            vy = np.sin(swirl) * speed + (dy / dist) * outward * speed

            particles[i, 0] += vx
            particles[i, 1] += vy

            if (
                particles[i, 0] < -50
                or particles[i, 0] > width + 50
                or particles[i, 1] < -50
                or particles[i, 1] > height + 50
            ):
                angle_reset = np.random.rand() * np.pi * 2
                radius_reset = np.random.rand() * 80
                particles[i, 0] = cx + np.cos(angle_reset) * radius_reset
                particles[i, 1] = cy + np.sin(angle_reset) * radius_reset

            px, py = int(particles[i, 0]), int(particles[i, 1])
            if 0 <= px < width and 0 <= py < height:
                brightness = 80 + h * 175
                img[py, px] += color_arr * (brightness / 255.0)

        blur = cv2.GaussianBlur(img, (0, 0), sigmaX=8 + b * 10)
        img = img + blur * 1.6
        trail += img
        final = np.clip(trail, 0, 255).astype(np.uint8)

        if o > 0.6:
            final = cv2.convertScaleAbs(final, alpha=1.15 + o * 0.25, beta=5)

        filename = os.path.join(frame_dir, f"frame_{frame:05d}.png")
        cv2.imwrite(filename, final)

        if frame % 100 == 0:
            print(f"Rendered {frame}/{total_frames}")


def encode_video(
    *,
    audio_file: str,
    output_file: str,
    frame_dir: str,
    total_frames: int,
    fps: int,
    duration: float,
) -> None:
    frame_files = [os.path.join(frame_dir, f"frame_{i:05d}.png") for i in range(total_frames)]

    clip = ImageSequenceClip(frame_files, fps=fps)
    audio = AudioFileClip(audio_file).subclipped(0, duration)
    clip = clip.with_audio(audio)
    clip.write_videofile(output_file, codec="libx264", audio_codec="aac")
    clip.close()
    audio.close()


def main() -> int:
    args = parse_args()

    if not os.path.isfile(args.audio):
        print(f"Audio file not found: {args.audio}", file=sys.stderr)
        print("Place an MP3/WAV at that path, or pass --audio /path/to/song.mp3", file=sys.stderr)
        return 1

    print(f"Analyzing {args.audio}...")
    _, _, duration, total_frames, bass, mid, high, onset_env = analyze_audio(
        args.audio, args.fps, args.duration
    )
    print(f"Rendering {total_frames} frames at {args.fps} fps ({duration:.1f}s)...")

    render_frames(
        width=args.width,
        height=args.height,
        fps=args.fps,
        total_frames=total_frames,
        frame_dir=args.frames_dir,
        bass=bass,
        mid=mid,
        high=high,
        onset_env=onset_env,
        particle_count=args.particles,
    )

    print("Encoding video...")
    encode_video(
        audio_file=args.audio,
        output_file=args.output,
        frame_dir=args.frames_dir,
        total_frames=total_frames,
        fps=args.fps,
        duration=duration,
    )

    if not args.keep_frames:
        shutil.rmtree(args.frames_dir)

    print(f"Done: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

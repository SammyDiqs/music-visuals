from __future__ import annotations

import os
import sys
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parent.parent
APP_SUPPORT_NAME = "Music Oscilloscope 2"


def user_data_dir() -> Path:
    if sys.platform == "darwin":
        path = Path.home() / "Library" / "Application Support" / APP_SUPPORT_NAME
    else:
        path = Path.home() / ".music-oscilloscope"
    path.mkdir(parents=True, exist_ok=True)
    return path


def load_project_env(path: Path | None = None) -> None:
    """Load simple KEY=VALUE entries without overriding the process environment."""
    candidates = [
        path,
        PROJECT_ROOT / ".env",
        user_data_dir() / ".env",
    ]
    for env_path in candidates:
        if env_path is None:
            continue
        _load_env_file(env_path)


def _load_env_file(env_path: Path) -> None:
    try:
        lines = env_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return

    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()

        key, separator, value = line.partition("=")
        key = key.strip()
        if not separator or not key or not key.replace("_", "").isalnum():
            continue

        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        os.environ.setdefault(key, value)

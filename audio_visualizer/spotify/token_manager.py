from __future__ import annotations

import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class TokenInfo:
    access_token: str
    token_type: str
    expires_at: float
    refresh_token: str | None = None
    scope: str | None = None

    @staticmethod
    def from_spotify_token_response(payload: dict[str, Any], *, now: float | None = None) -> TokenInfo:
        now_ts = float(time.time() if now is None else now)
        expires_in = float(payload.get("expires_in", 0))
        return TokenInfo(
            access_token=str(payload.get("access_token", "")),
            token_type=str(payload.get("token_type", "Bearer")),
            expires_at=now_ts + expires_in,
            refresh_token=payload.get("refresh_token"),
            scope=payload.get("scope"),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "access_token": self.access_token,
            "token_type": self.token_type,
            "expires_at": self.expires_at,
            "refresh_token": self.refresh_token,
            "scope": self.scope,
        }


class TokenManager:
    def __init__(self, cache_path: Path):
        self.cache_path = cache_path

    def should_cache(self, config: dict[str, Any]) -> bool:
        return bool((config or {}).get("spotify_cache_tokens", True))

    def load(self, config: dict[str, Any]) -> TokenInfo | None:
        if not self.should_cache(config) or not self.cache_path.exists():
            return None
        try:
            data = json.loads(self.cache_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        try:
            return TokenInfo(
                access_token=str(data.get("access_token", "")),
                token_type=str(data.get("token_type", "Bearer")),
                expires_at=float(data.get("expires_at", 0)),
                refresh_token=data.get("refresh_token"),
                scope=data.get("scope"),
            )
        except (TypeError, ValueError):
            return None

    def save(self, config: dict[str, Any], token: TokenInfo) -> bool:
        if not self.should_cache(config):
            return False
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(token.to_dict(), indent=2) + "\n", encoding="utf-8")
            try:
                import os

                os.chmod(self.cache_path, 0o600)
            except OSError:
                pass
            return True
        except OSError:
            return False

    def clear(self) -> bool:
        try:
            if self.cache_path.exists():
                self.cache_path.unlink()
            return True
        except OSError:
            return False

    @staticmethod
    def is_expired(token: TokenInfo, *, skew_seconds: int = 60) -> bool:
        return time.time() >= float(token.expires_at) - float(skew_seconds)

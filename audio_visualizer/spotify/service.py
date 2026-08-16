from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from ..config import user_data_dir
from .auth import SpotifyPKCEAuth, extract_code_from_redirect_url, get_effective_client_id
from .catalog import (
    LIKED_PLAYLIST_ID,
    normalize_playlist,
    normalize_playlist_items,
    normalize_track,
    playback_payload,
)
from .client import SpotifyClient
from .token_manager import TokenManager

DEFAULT_SCOPES = [
    "playlist-read-private",
    "playlist-read-collaborative",
    "user-library-read",
    "user-modify-playback-state",
    "user-read-playback-state",
    "user-read-currently-playing",
]

HARMONI_CONFIG = Path.home() / "harmoni" / "config.json"
OAUTH_STATE_TTL_SECONDS = 600


def secure_loopback_redirect_uri(redirect_uri: str, *, port: int) -> str:
    """Normalize to a Spotify loopback redirect on 127.0.0.1.

    Newer Spotify apps often only accept https:// redirects in the dashboard.
    Prefer https for loopback so the registered URI can match; the Mac UI can
    complete login by pasting the callback URL if the browser cannot load TLS.
    """
    raw = str(redirect_uri or "").strip()
    if not raw:
        return f"https://127.0.0.1:{port}/spotify/callback"
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if host in {"localhost", "::1"}:
        host = "127.0.0.1"
    if host != "127.0.0.1":
        return f"https://127.0.0.1:{port}/spotify/callback"
    path = parsed.path or "/spotify/callback"
    if not path.startswith("/"):
        path = f"/{path}"
    scheme = (parsed.scheme or "https").lower()
    if scheme not in {"http", "https"}:
        scheme = "https"
    return f"{scheme}://127.0.0.1:{port}{path}"


def build_spotify_config(*, port: int) -> dict[str, Any]:
    data_dir = user_data_dir()
    token_path = data_dir / "spotify_tokens.json"
    oauth_state_path = data_dir / "spotify_oauth_state.json"
    client_id = os.environ.get("SPOTIFY_CLIENT_ID", "").strip()
    redirect_uri = os.environ.get("SPOTIFY_REDIRECT_URI", "").strip()

    if not client_id and HARMONI_CONFIG.exists():
        try:
            harmoni = json.loads(HARMONI_CONFIG.read_text(encoding="utf-8"))
            client_id = str(harmoni.get("spotify_client_id") or "").strip()
        except (OSError, json.JSONDecodeError):
            pass

    redirect_uri = secure_loopback_redirect_uri(redirect_uri, port=port)

    return {
        "spotify_client_id": client_id,
        "spotify_redirect_uri": redirect_uri,
        "spotify_scopes": DEFAULT_SCOPES,
        "spotify_cache_tokens": True,
        "spotify_auto_refresh": True,
        "spotify_token_path": token_path,
        "spotify_oauth_state_path": oauth_state_path,
    }


class SpotifyService:
    def __init__(self, *, port: int):
        self.config = build_spotify_config(port=port)
        self.token_manager = TokenManager(self.config["spotify_token_path"])
        self.client = SpotifyClient(self.config, token_manager=self.token_manager)
        self.auth = SpotifyPKCEAuth(self.config, token_manager=self.token_manager)
        self._playlist_cache: dict[str, list[dict[str, Any]]] = {}
        self._status_cache: dict[str, Any] | None = None
        self._local_status_cache: dict[str, Any] | None = None
        self._tempo_cache: dict[str, float] = {}

    @property
    def enabled(self) -> bool:
        return bool(get_effective_client_id(self.config))

    @property
    def redirect_uri(self) -> str:
        return str(self.config.get("spotify_redirect_uri") or "")

    def _oauth_state_path(self) -> Path:
        return Path(self.config["spotify_oauth_state_path"])

    def _load_oauth_state(self) -> dict[str, Any] | None:
        path = self._oauth_state_path()
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        if not isinstance(payload, dict):
            return None
        created_at = float(payload.get("created_at") or 0)
        if created_at <= 0 or time.time() - created_at > OAUTH_STATE_TTL_SECONDS:
            self._clear_oauth_state()
            return None
        return payload

    def _save_oauth_state(self, payload: dict[str, Any]) -> None:
        path = self._oauth_state_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass

    def _clear_oauth_state(self) -> None:
        path = self._oauth_state_path()
        try:
            if path.exists():
                path.unlink()
        except OSError:
            pass

    def cached_status(self) -> dict[str, Any]:
        """Return local auth state without making a Spotify network request."""
        if self._status_cache is not None:
            return dict(self._status_cache)
        if self._local_status_cache is not None:
            return dict(self._local_status_cache)

        token = self.auth.load_cached_token()
        self._local_status_cache = {
            "ok": True,
            "enabled": self.enabled,
            "authenticated": token is not None,
            "redirect_uri": self.redirect_uri,
            "client_id_set": bool(str(self.config.get("spotify_client_id") or "").strip()),
            "display_name": "",
            "message": "Connected" if token is not None else "Connect Spotify to load your library",
        }
        return dict(self._local_status_cache)

    def status(self) -> dict[str, Any]:
        if self._status_cache is not None:
            return dict(self._status_cache)

        token = self.auth.load_cached_token()
        payload: dict[str, Any] = {
            "ok": True,
            "enabled": self.enabled,
            "authenticated": False,
            "redirect_uri": self.redirect_uri,
            "client_id_set": bool(str(self.config.get("spotify_client_id") or "").strip()),
        }
        if not self.enabled:
            payload["message"] = "Set SPOTIFY_CLIENT_ID in .env or harmoni/config.json"
            self._status_cache = dict(payload)
            self._local_status_cache = dict(payload)
            return payload
        if token is None:
            payload["message"] = "Connect Spotify to load your library"
            self._status_cache = dict(payload)
            self._local_status_cache = dict(payload)
            return payload
        try:
            profile = self.client.me()
        except RuntimeError as exc:
            payload["message"] = str(exc)
            self._status_cache = dict(payload)
            self._local_status_cache = dict(payload)
            return payload
        payload.update(
            {
                "authenticated": True,
                "display_name": profile.get("display_name") or profile.get("id") or "Spotify",
                "message": "Connected",
            }
        )
        self._status_cache = dict(payload)
        self._local_status_cache = dict(payload)
        return payload

    def begin_auth(self) -> dict[str, Any]:
        flow = self.auth.begin_oauth_flow(show_dialog=True)
        self._save_oauth_state(
            {
                "state": flow["state"],
                "code_verifier": flow["pkce_pair"].code_verifier,
                "created_at": time.time(),
            }
        )
        return {
            "ok": True,
            "auth_url": flow["auth_url"],
            "redirect_uri": self.redirect_uri,
        }

    def complete_auth(self, *, code: str, state: str | None = None) -> dict[str, Any]:
        pending = self._load_oauth_state() or {}
        expected_state = str(pending.get("state") or "")
        if not expected_state:
            raise RuntimeError("Spotify login expired. Start connect again.")
        if not state or state != expected_state:
            raise RuntimeError("Spotify login state mismatch. Try connecting again.")
        code_verifier = str(pending.get("code_verifier") or "")
        if not code_verifier:
            raise RuntimeError("Spotify login expired. Start connect again.")
        # One-time use: clear before exchange so a replayed callback cannot succeed.
        self._clear_oauth_state()
        token = self.auth.exchange_code_for_token(code=code, code_verifier=code_verifier)
        self.client.set_token(token)
        self._playlist_cache.clear()
        self._status_cache = None
        self._local_status_cache = None
        return self.status()

    def complete_auth_from_redirect(self, redirect_url: str) -> dict[str, Any]:
        raw = str(redirect_url or "").strip()
        parsed_url = urlparse(raw)
        host = (parsed_url.hostname or "").lower()
        # Allow pasted https://127.0.0.1… URLs even when local TLS is unavailable.
        if host and host not in {"127.0.0.1", "localhost"}:
            raise RuntimeError("Spotify callback must use the local loopback address.")
        if not host and "code=" not in raw:
            raise RuntimeError("Paste the full callback URL from your browser address bar.")
        parsed = extract_code_from_redirect_url(raw)
        if parsed.get("error"):
            raise RuntimeError(parsed["error"])
        code = parsed.get("code")
        if not code:
            raise RuntimeError("Missing authorization code — paste the full address-bar URL")
        return self.complete_auth(code=code, state=parsed.get("state"))

    def disconnect(self) -> dict[str, Any]:
        self.token_manager.clear()
        self.client._token = None
        self._clear_oauth_state()
        self._playlist_cache.clear()
        self._status_cache = None
        self._local_status_cache = None
        return self.status()

    def playlists(self) -> dict[str, Any]:
        playlists = [normalize_playlist(item) for item in self.client.get_user_playlists()]
        playlists.insert(
            0,
            {
                "id": LIKED_PLAYLIST_ID,
                "name": "Liked Songs",
                "trackCount": 0,
            },
        )
        return {"ok": True, "source": "spotify", "playlists": playlists}

    def playlist_tracks(self, playlist_id: str) -> dict[str, Any]:
        if playlist_id in self._playlist_cache:
            tracks = self._playlist_cache[playlist_id]
            return {"ok": True, "playlist_id": playlist_id, "tracks": tracks}

        if playlist_id == LIKED_PLAYLIST_ID:
            items = self.client.get_liked_tracks()
        else:
            items = self.client.get_playlist_tracks(playlist_id)
        tracks = normalize_playlist_items(items, playlist_id=playlist_id)
        self._playlist_cache[playlist_id] = tracks
        return {"ok": True, "playlist_id": playlist_id, "tracks": tracks}

    def search(self, query: str) -> dict[str, Any]:
        needle = str(query or "").strip()
        if not needle:
            return {"ok": True, "tracks": [], "playlists": []}
        payload = self.client.search(needle, limit=20)
        tracks_block = payload.get("tracks") if isinstance(payload.get("tracks"), dict) else {}
        playlists_block = payload.get("playlists") if isinstance(payload.get("playlists"), dict) else {}
        tracks = [
            normalized
            for item in tracks_block.get("items") or []
            if isinstance(item, dict)
            for normalized in [normalize_track(item, playlist_id="__search__")]
            if normalized
        ]
        playlists = [normalize_playlist(item) for item in playlists_block.get("items") or [] if isinstance(item, dict)]
        return {"ok": True, "tracks": tracks, "playlists": playlists}

    def tempo_for_track(self, track_id: str | None) -> float | None:
        if not track_id or self.auth.load_cached_token() is None:
            return None
        cached = self._tempo_cache.get(track_id)
        if cached is not None:
            return cached
        try:
            features = self.client.get_audio_features(track_id)
        except RuntimeError:
            return None
        tempo = float(features.get("tempo") or 0)
        if tempo <= 0:
            return None
        self._tempo_cache[track_id] = tempo
        return tempo

    def player_state(self) -> dict[str, Any]:
        try:
            state = self.client.get_playback_state()
        except RuntimeError:
            return playback_payload({})
        payload = playback_payload(state)
        track_id = payload.get("track_id")
        if track_id:
            tempo = self.tempo_for_track(str(track_id))
            if tempo is not None:
                payload["tempo"] = round(tempo, 2)
                payload["tempoSource"] = "spotify"
        return payload

    def play_track(
        self,
        *,
        uri: str | None = None,
        track_id: str | None = None,
        context_uri: str | None = None,
    ) -> dict[str, Any]:
        resolved = uri or (f"spotify:track:{track_id}" if track_id else None)
        if not resolved and not context_uri:
            raise RuntimeError("Missing track uri")
        if context_uri:
            self.client.play(context_uri=context_uri)
        else:
            self.client.play(uris=[str(resolved)])
        return self.player_state()

    def queue_track(self, *, uri: str | None = None, track_id: str | None = None) -> dict[str, Any]:
        resolved = uri or (f"spotify:track:{track_id}" if track_id else None)
        if not resolved:
            raise RuntimeError("Missing track uri")
        self.client.add_to_queue(str(resolved))
        return {"ok": True}

    def control(self, action: str, *, position: float | None = None) -> dict[str, Any]:
        action = str(action or "").strip().lower()
        if action == "toggle":
            state = self.client.get_playback_state()
            if state and state.get("is_paused"):
                self.client.resume()
            else:
                self.client.pause()
        elif action == "play":
            self.client.resume()
        elif action == "pause":
            self.client.pause()
        elif action in {"next", "previous"}:
            if action == "next":
                self.client.next_track()
            else:
                self.client.previous_track()
        elif action == "seek":
            if position is None:
                raise RuntimeError("Seek requires position in seconds")
            self.client.seek(int(max(0.0, float(position)) * 1000))
        else:
            raise RuntimeError(f"Unknown action: {action}")
        return self.player_state()

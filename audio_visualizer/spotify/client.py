from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from .auth import SpotifyPKCEAuth
from .token_manager import TokenInfo, TokenManager

SPOTIFY_API_BASE_URL = "https://api.spotify.com/v1"


class SpotifyClient:
    def __init__(self, config: dict[str, Any], *, token_manager: TokenManager | None = None):
        self.config = config or {}
        cache_path = config.get("spotify_token_path")
        self.token_manager = token_manager or TokenManager(cache_path)
        self._token: TokenInfo | None = None

    def set_token(self, token: TokenInfo) -> None:
        self._token = token
        self.token_manager.save(self.config, token)

    def get_token(self) -> TokenInfo:
        if self._token is None:
            self._token = self.token_manager.load(self.config)
        if self._token is None:
            raise RuntimeError("Connect Spotify to continue.")
        if not self.token_manager.is_expired(self._token):
            return self._token
        if not bool(self.config.get("spotify_auto_refresh", True)):
            raise RuntimeError("Spotify session expired. Connect again.")
        if not self._token.refresh_token:
            raise RuntimeError("Spotify session expired. Connect again.")
        auth = SpotifyPKCEAuth(self.config, token_manager=self.token_manager)
        self._token = auth.refresh_access_token(refresh_token=self._token.refresh_token)
        return self._token

    def request_json(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
        retry_401_refresh: bool = True,
    ) -> dict[str, Any]:
        max_retries = int(self.config.get("spotify_max_retries", 4))
        attempt = 0
        while True:
            attempt += 1
            token = self.get_token()
            url = f"{SPOTIFY_API_BASE_URL}{path}"
            if params:
                url = f"{url}?{urllib.parse.urlencode({k: str(v) for k, v in params.items() if v is not None})}"

            data = None
            headers = {
                "Authorization": f"{token.token_type} {token.access_token}",
                "Accept": "application/json",
            }
            if body is not None:
                data = json.dumps(body).encode("utf-8")
                headers["Content-Type"] = "application/json"

            request = urllib.request.Request(url, data=data, method=method.upper(), headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    raw = response.read().decode("utf-8")
                    status = getattr(response, "status", 200)
            except urllib.error.HTTPError as exc:
                status = exc.code
                raw = exc.read().decode("utf-8") if hasattr(exc, "read") else ""
                if status == 401 and retry_401_refresh and self._token and self._token.refresh_token:
                    auth = SpotifyPKCEAuth(self.config, token_manager=self.token_manager)
                    self._token = auth.refresh_access_token(refresh_token=self._token.refresh_token)
                    retry_401_refresh = False
                    continue
                if status == 429 and attempt <= max_retries:
                    retry_after = exc.headers.get("Retry-After") if exc.headers else None
                    delay = float(retry_after or 1.0)
                    time.sleep(min(60.0, max(1.0, delay)))
                    continue
                if status >= 500 and attempt <= max_retries:
                    time.sleep(min(30.0, float(attempt)))
                    continue
                detail = raw
                try:
                    payload = json.loads(raw) if raw else {}
                    if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
                        detail = str(payload["error"].get("message") or raw)
                except json.JSONDecodeError:
                    pass
                raise RuntimeError(f"Spotify API error {status}: {detail}") from exc
            except OSError as exc:
                if attempt <= max_retries:
                    time.sleep(float(attempt))
                    continue
                raise RuntimeError(f"Spotify API request failed: {exc}") from exc

            if status == 204 or not raw:
                return {}
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError as exc:
                raise RuntimeError(f"Spotify API response was not JSON: {raw}") from exc
            if not isinstance(payload, dict):
                raise RuntimeError(f"Spotify API response was not an object: {payload}")
            return payload

    def _paginate(self, path: str, *, params: dict[str, Any] | None = None, page_key: str = "items") -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        limit = int((params or {}).get("limit") or 50)
        offset = int((params or {}).get("offset") or 0)
        while True:
            page = self.request_json("GET", path, params={**(params or {}), "limit": limit, "offset": offset})
            items = page.get(page_key) or []
            if isinstance(items, list):
                out.extend(item for item in items if isinstance(item, dict))
            total = page.get("total")
            if total is None:
                break
            got = len(items) if isinstance(items, list) else 0
            offset += got
            if got <= 0 or offset >= int(total):
                break
        return out

    def me(self) -> dict[str, Any]:
        return self.request_json("GET", "/me")

    def get_user_playlists(self) -> list[dict[str, Any]]:
        return self._paginate("/me/playlists", params={"limit": 50})

    def get_playlist_tracks(self, playlist_id: str) -> list[dict[str, Any]]:
        return self._paginate(
            f"/playlists/{playlist_id}/items",
            params={"limit": 100, "additional_types": "track"},
        )

    def get_liked_tracks(self) -> list[dict[str, Any]]:
        return self._paginate("/me/tracks", params={"limit": 50})

    def search(self, query: str, *, limit: int = 20) -> dict[str, Any]:
        return self.request_json(
            "GET",
            "/search",
            params={"q": query, "type": "track,playlist", "limit": min(50, limit)},
        )

    def get_devices(self) -> list[dict[str, Any]]:
        payload = self.request_json("GET", "/me/player/devices")
        devices = payload.get("devices") or []
        return [device for device in devices if isinstance(device, dict)]

    def get_playback_state(self) -> dict[str, Any]:
        return self.request_json("GET", "/me/player")

    def get_audio_features(self, track_id: str) -> dict[str, Any]:
        return self.request_json("GET", f"/audio-features/{track_id}")

    def _active_device_id(self) -> str | None:
        state = self.get_playback_state()
        device = state.get("device") if isinstance(state.get("device"), dict) else None
        if device and device.get("id"):
            return str(device["id"])
        for candidate in self.get_devices():
            if candidate.get("is_active") and candidate.get("id"):
                return str(candidate["id"])
        for candidate in self.get_devices():
            if candidate.get("type") == "Computer" and candidate.get("id"):
                return str(candidate["id"])
        devices = self.get_devices()
        if devices and devices[0].get("id"):
            return str(devices[0]["id"])
        return None

    def play(
        self,
        *,
        uris: list[str] | None = None,
        context_uri: str | None = None,
        offset: dict[str, Any] | None = None,
        device_id: str | None = None,
    ) -> None:
        device_id = device_id or self._active_device_id()
        path = "/me/player/play"
        if device_id:
            path = f"{path}?{urllib.parse.urlencode({'device_id': device_id})}"
        body: dict[str, Any] = {}
        if uris:
            body["uris"] = uris
        if context_uri:
            body["context_uri"] = context_uri
        if offset:
            body["offset"] = offset
        self.request_json("PUT", path, body=body or None)

    def pause(self, *, device_id: str | None = None) -> None:
        device_id = device_id or self._active_device_id()
        path = "/me/player/pause"
        if device_id:
            path = f"{path}?{urllib.parse.urlencode({'device_id': device_id})}"
        self.request_json("PUT", path)

    def resume(self, *, device_id: str | None = None) -> None:
        self.play(device_id=device_id)

    def next_track(self, *, device_id: str | None = None) -> None:
        device_id = device_id or self._active_device_id()
        path = "/me/player/next"
        if device_id:
            path = f"{path}?{urllib.parse.urlencode({'device_id': device_id})}"
        self.request_json("POST", path)

    def previous_track(self, *, device_id: str | None = None) -> None:
        device_id = device_id or self._active_device_id()
        path = "/me/player/previous"
        if device_id:
            path = f"{path}?{urllib.parse.urlencode({'device_id': device_id})}"
        self.request_json("POST", path)

    def seek(self, position_ms: int, *, device_id: str | None = None) -> None:
        device_id = device_id or self._active_device_id()
        params: dict[str, Any] = {"position_ms": max(0, int(position_ms))}
        if device_id:
            params["device_id"] = device_id
        self.request_json("PUT", "/me/player/seek", params=params)

    def add_to_queue(self, uri: str, *, device_id: str | None = None) -> None:
        params: dict[str, Any] = {"uri": uri}
        device_id = device_id or self._active_device_id()
        if device_id:
            params["device_id"] = device_id
        self.request_json("POST", "/me/player/queue", params=params)

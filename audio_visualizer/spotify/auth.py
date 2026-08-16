from __future__ import annotations

import base64
import hashlib
import json
import secrets
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

from .token_manager import TokenInfo, TokenManager

SPOTIFY_ACCOUNTS_BASE_URL = "https://accounts.spotify.com"
EXPORTIFY_FALLBACK_CLIENT_ID = "d99b082b01d74d61a100c9a0e056380b"


def _base64url_no_pad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("utf-8").rstrip("=")


def code_challenge_from_verifier(verifier: str) -> str:
    digest = hashlib.sha256((verifier or "").encode("utf-8")).digest()
    return _base64url_no_pad(digest)


def get_effective_client_id(config: dict[str, Any]) -> str:
    client_id = str(config.get("spotify_client_id", "")).strip()
    return client_id or EXPORTIFY_FALLBACK_CLIENT_ID


def extract_code_from_redirect_url(redirect_url: str) -> dict[str, str]:
    parsed = urllib.parse.urlparse(str(redirect_url or "").strip())
    qs = urllib.parse.parse_qs(parsed.query)
    out: dict[str, str] = {}
    if qs.get("code"):
        out["code"] = str(qs["code"][0])
    if qs.get("state"):
        out["state"] = str(qs["state"][0])
    if qs.get("error"):
        out["error"] = str(qs["error"][0])
    return out


@dataclass(frozen=True)
class PKCEPair:
    code_verifier: str
    code_challenge: str


class SpotifyPKCEAuth:
    def __init__(self, config: dict[str, Any], *, token_manager: TokenManager | None = None):
        self.config = config or {}
        cache_path = config.get("spotify_token_path")
        self.token_manager = token_manager or TokenManager(cache_path)

    @staticmethod
    def generate_pkce_pair() -> PKCEPair:
        verifier = secrets.token_urlsafe(64).rstrip("=")[:128]
        if len(verifier) < 43:
            verifier = (verifier + secrets.token_urlsafe(64)).rstrip("=")[:43]
        return PKCEPair(code_verifier=verifier, code_challenge=code_challenge_from_verifier(verifier))

    def get_authorize_url(
        self,
        *,
        code_challenge: str,
        state: str | None = None,
        scopes: list[str] | None = None,
        show_dialog: bool = False,
    ) -> str:
        redirect_uri = str(self.config.get("spotify_redirect_uri", "")).strip()
        if not redirect_uri:
            raise ValueError("Missing spotify_redirect_uri")

        scope_list = scopes if scopes is not None else list(self.config.get("spotify_scopes") or [])
        scope_str = " ".join(str(item).strip() for item in scope_list if str(item).strip())
        params: dict[str, str] = {
            "client_id": get_effective_client_id(self.config),
            "response_type": "code",
            "redirect_uri": redirect_uri,
            "code_challenge_method": "S256",
            "code_challenge": str(code_challenge),
            "show_dialog": "true" if show_dialog else "false",
        }
        if scope_str:
            params["scope"] = scope_str
        if state:
            params["state"] = str(state)
        return f"{SPOTIFY_ACCOUNTS_BASE_URL}/authorize?{urllib.parse.urlencode(params)}"

    def begin_oauth_flow(self, *, show_dialog: bool = True) -> dict[str, Any]:
        pkce = self.generate_pkce_pair()
        state = secrets.token_urlsafe(16).rstrip("=")
        return {
            "auth_url": self.get_authorize_url(
                code_challenge=pkce.code_challenge,
                state=state,
                show_dialog=show_dialog,
            ),
            "pkce_pair": pkce,
            "state": state,
        }

    def exchange_code_for_token(self, *, code: str, code_verifier: str) -> TokenInfo:
        payload = self._post_form(
            f"{SPOTIFY_ACCOUNTS_BASE_URL}/api/token",
            {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": str(self.config.get("spotify_redirect_uri", "")).strip(),
                "client_id": get_effective_client_id(self.config),
                "code_verifier": code_verifier,
            },
        )
        token = TokenInfo.from_spotify_token_response(payload)
        if not token.access_token:
            raise RuntimeError(f"Spotify token exchange failed: {payload}")
        self.token_manager.save(self.config, token)
        return token

    def refresh_access_token(self, *, refresh_token: str) -> TokenInfo:
        payload = self._post_form(
            f"{SPOTIFY_ACCOUNTS_BASE_URL}/api/token",
            {
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "client_id": get_effective_client_id(self.config),
            },
        )
        token = TokenInfo.from_spotify_token_response(payload)
        if not token.refresh_token:
            token = TokenInfo(
                access_token=token.access_token,
                token_type=token.token_type,
                expires_at=token.expires_at,
                refresh_token=refresh_token,
                scope=token.scope,
            )
        if not token.access_token:
            raise RuntimeError(f"Spotify token refresh failed: {payload}")
        self.token_manager.save(self.config, token)
        return token

    def load_cached_token(self) -> TokenInfo | None:
        return self.token_manager.load(self.config)

    def _post_form(self, url: str, form: dict[str, Any]) -> dict[str, Any]:
        data = urllib.parse.urlencode({k: str(v) for k, v in form.items() if v is not None}).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=data,
            method="POST",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                body = response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8") if hasattr(exc, "read") else str(exc)
            raise RuntimeError(f"Spotify token request failed (HTTP {exc.code}): {detail}") from exc
        except OSError as exc:
            raise RuntimeError(f"Spotify token request failed: {exc}") from exc

        try:
            payload = json.loads(body)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"Spotify token response was not JSON: {body}") from exc
        if not isinstance(payload, dict):
            raise RuntimeError(f"Spotify token response was not an object: {payload}")
        return payload

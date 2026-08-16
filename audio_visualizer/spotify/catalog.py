from __future__ import annotations

from typing import Any


LIKED_PLAYLIST_ID = "__liked__"


def track_title(track: dict[str, Any]) -> str:
    artists = track.get("artists") or []
    artist = ""
    if artists and isinstance(artists[0], dict):
        artist = str(artists[0].get("name") or "").strip()
    name = str(track.get("name") or "Untitled").strip()
    return f"{artist} - {name}" if artist else name


def normalize_track(track_obj: dict[str, Any] | None, *, playlist_id: str) -> dict[str, Any] | None:
    if not isinstance(track_obj, dict) or not track_obj.get("id"):
        return None
    if track_obj.get("is_local"):
        return None
    title = track_title(track_obj)
    artists = track_obj.get("artists") or []
    artist = ""
    if artists and isinstance(artists[0], dict):
        artist = str(artists[0].get("name") or "").strip()
    return {
        "id": str(track_obj["id"]),
        "uri": str(track_obj.get("uri") or f"spotify:track:{track_obj['id']}"),
        "title": title,
        "artist": artist,
        "name": str(track_obj.get("name") or "Untitled"),
        "playlist": playlist_id,
        "duration_ms": int(track_obj.get("duration_ms") or 0),
        "size": 0,
    }


def normalize_playlist(playlist: dict[str, Any]) -> dict[str, Any]:
    tracks = playlist.get("tracks") if isinstance(playlist.get("tracks"), dict) else {}
    return {
        "id": str(playlist.get("id") or ""),
        "name": str(playlist.get("name") or "Untitled playlist"),
        "trackCount": int(tracks.get("total") or 0),
    }


def normalize_playlist_items(items: list[dict[str, Any]], *, playlist_id: str) -> list[dict[str, Any]]:
    tracks: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        track_obj = item.get("track") if isinstance(item.get("track"), dict) else item.get("item")
        normalized = normalize_track(track_obj if isinstance(track_obj, dict) else None, playlist_id=playlist_id)
        if normalized:
            tracks.append(normalized)
    return tracks


def playback_payload(state: dict[str, Any]) -> dict[str, Any]:
    if not state:
        return {
            "ok": True,
            "playing": False,
            "loading": False,
            "title": "",
            "artist": "",
            "display": "",
            "position": 0.0,
            "duration": 0.0,
            "track_id": None,
            "uri": None,
        }

    item = state.get("item") if isinstance(state.get("item"), dict) else {}
    artist = ""
    artists = item.get("artists") or []
    if artists and isinstance(artists[0], dict):
        artist = str(artists[0].get("name") or "").strip()
    title = str(item.get("name") or "").strip()
    display = f"{artist} - {title}" if artist and title else title
    duration_ms = int(item.get("duration_ms") or 0)
    progress_ms = int(state.get("progress_ms") or 0)
    return {
        "ok": True,
        "playing": not bool(state.get("is_paused")),
        "loading": False,
        "title": display or "",
        "artist": artist,
        "display": display,
        "position": progress_ms / 1000.0,
        "duration": duration_ms / 1000.0,
        "track_id": item.get("id"),
        "uri": item.get("uri"),
    }

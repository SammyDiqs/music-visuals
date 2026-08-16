from __future__ import annotations

import json
import plistlib
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "ios" / "RetroScope" / "RemoteCatalogConfig.plist"


def request(url: str, *, token: str | None = None, byte_range: str | None = None):
    headers = {"User-Agent": "RetroScope-Catalog-Check/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if byte_range:
        headers["Range"] = byte_range
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return opener.open(urllib.request.Request(url, headers=headers), timeout=30)


def main() -> int:
    with CONFIG.open("rb") as handle:
        configuration = plistlib.load(handle)
    catalog_url = configuration["CatalogURL"]
    token = configuration["AccessToken"]

    try:
        request(catalog_url)
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403):
            raise
    else:
        raise SystemExit("Catalog endpoint accepted a request without authorization")

    with request(catalog_url, token=token) as response:
        catalog = json.load(response)

    playlists = catalog.get("playlists", [])
    tracks = catalog.get("tracks", [])
    if not playlists or not tracks:
        raise SystemExit("Live catalog did not return playlists and tracks")

    with request(tracks[0]["url"], byte_range="bytes=0-1023") as response:
        payload = response.read()
        if response.status != 206:
            raise SystemExit(f"Expected media status 206, received {response.status}")
        if len(payload) != 1024:
            raise SystemExit(f"Expected 1024 range bytes, received {len(payload)}")
        if not response.headers.get("Content-Range"):
            raise SystemExit("Range response is missing Content-Range")

    print(f"Verified {len(tracks)} live tracks across {len(playlists)} playlists")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

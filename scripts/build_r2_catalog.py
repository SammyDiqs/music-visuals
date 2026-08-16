from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from audio_visualizer.config import load_project_env  # noqa: E402


AUDIO_EXTENSIONS = {".aac", ".flac", ".m4a", ".mp3", ".wav"}
DEFAULT_OUTPUT = ROOT / "ios" / "RetroScope" / "catalog.json"
MAX_EXPIRY_SECONDS = 7 * 24 * 60 * 60


def required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"{name} is missing from .env")
    return value


def sign(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()


def signing_key(secret: str, date_stamp: str) -> bytes:
    date_key = sign(("AWS4" + secret).encode("utf-8"), date_stamp)
    region_key = sign(date_key, "auto")
    service_key = sign(region_key, "s3")
    return sign(service_key, "aws4_request")


def encode_query(parameters: dict[str, str]) -> str:
    return "&".join(
        f"{urllib.parse.quote(key, safe='-_.~')}={urllib.parse.quote(value, safe='-_.~')}"
        for key, value in sorted(parameters.items())
    )


def canonical_path(bucket: str, key: str = "") -> str:
    path = f"/{bucket}"
    if key:
        path += "/" + key.lstrip("/")
    return urllib.parse.quote(path, safe="/-_.~")


class R2Client:
    def __init__(self) -> None:
        self.endpoint = required_env("CLOUDFLARE_S3_ENDPOINT").rstrip("/")
        self.access_key = required_env("CLOUDFLARE_ACCESS_KEY")
        self.secret_key = required_env("CLOUDFLARE_SECRET_KEY")
        self.bucket = required_env("CLOUDFLARE_R2_BUCKET")
        self.prefix = os.environ.get("CLOUDFLARE_R2_PREFIX", "").strip().strip("/")
        parsed = urllib.parse.urlparse(self.endpoint)
        if parsed.scheme != "https" or not parsed.hostname:
            raise SystemExit("CLOUDFLARE_S3_ENDPOINT must be a complete HTTPS URL")
        self.host = parsed.netloc

    def list_objects(self) -> list[dict[str, object]]:
        results: list[dict[str, object]] = []
        continuation_token = ""

        while True:
            parameters = {"list-type": "2", "max-keys": "1000"}
            if self.prefix:
                parameters["prefix"] = self.prefix.rstrip("/") + "/"
            if continuation_token:
                parameters["continuation-token"] = continuation_token

            payload = self._signed_request(parameters)
            root = ET.fromstring(payload)
            namespace = {"s3": root.tag.partition("}")[0].lstrip("{")}
            for item in root.findall("s3:Contents", namespace):
                key = item.findtext("s3:Key", default="", namespaces=namespace)
                size_text = item.findtext("s3:Size", default="0", namespaces=namespace)
                if Path(key).suffix.lower() not in AUDIO_EXTENSIONS:
                    continue
                results.append({"key": key, "size": int(size_text or 0)})

            truncated = root.findtext("s3:IsTruncated", default="false", namespaces=namespace)
            continuation_token = root.findtext(
                "s3:NextContinuationToken",
                default="",
                namespaces=namespace,
            )
            if truncated.lower() != "true" or not continuation_token:
                return results

    def _signed_request(self, parameters: dict[str, str]) -> bytes:
        now = dt.datetime.now(dt.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        query = encode_query(parameters)
        path = canonical_path(self.bucket)
        empty_hash = hashlib.sha256(b"").hexdigest()
        canonical_headers = (
            f"host:{self.host}\n"
            f"x-amz-content-sha256:{empty_hash}\n"
            f"x-amz-date:{amz_date}\n"
        )
        signed_headers = "host;x-amz-content-sha256;x-amz-date"
        canonical_request = "\n".join(
            ["GET", path, query, canonical_headers, signed_headers, empty_hash]
        )
        scope = f"{date_stamp}/auto/s3/aws4_request"
        string_to_sign = "\n".join(
            [
                "AWS4-HMAC-SHA256",
                amz_date,
                scope,
                hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
            ]
        )
        signature = hmac.new(
            signing_key(self.secret_key, date_stamp),
            string_to_sign.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        authorization = (
            f"AWS4-HMAC-SHA256 Credential={self.access_key}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        )
        request = urllib.request.Request(
            f"{self.endpoint}{path}?{query}",
            headers={
                "Authorization": authorization,
                "x-amz-content-sha256": empty_hash,
                "x-amz-date": amz_date,
            },
        )
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read()

    def presigned_url(self, key: str, expires: int) -> str:
        now = dt.datetime.now(dt.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        scope = f"{date_stamp}/auto/s3/aws4_request"
        parameters = {
            "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
            "X-Amz-Credential": f"{self.access_key}/{scope}",
            "X-Amz-Date": amz_date,
            "X-Amz-Expires": str(expires),
            "X-Amz-SignedHeaders": "host",
        }
        query = encode_query(parameters)
        path = canonical_path(self.bucket, key)
        canonical_request = "\n".join(
            ["GET", path, query, f"host:{self.host}\n", "host", "UNSIGNED-PAYLOAD"]
        )
        string_to_sign = "\n".join(
            [
                "AWS4-HMAC-SHA256",
                amz_date,
                scope,
                hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
            ]
        )
        signature = hmac.new(
            signing_key(self.secret_key, date_stamp),
            string_to_sign.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return f"{self.endpoint}{path}?{query}&X-Amz-Signature={signature}"


def display_title(key: str) -> str:
    stem = Path(key).stem
    stem = re.sub(r"^\d+[\s._-]+", "", stem)
    stem = re.sub(r"[_]+", " ", stem)
    stem = re.sub(r"\s+", " ", stem).strip()
    return stem or Path(key).name


def playlist_for_key(key: str, prefix: str) -> str:
    """Map music/<playlist>/<file> → playlist name; loose files → Unsorted."""
    relative = key
    if prefix and key.startswith(prefix + "/"):
        relative = key[len(prefix) + 1 :]
    if "/" not in relative:
        return "Unsorted"
    return relative.split("/", 1)[0]


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate the temporary iOS R2 catalog.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--expires", type=int, default=MAX_EXPIRY_SECONDS)
    args = parser.parse_args()
    if not 60 <= args.expires <= MAX_EXPIRY_SECONDS:
        parser.error(f"--expires must be between 60 and {MAX_EXPIRY_SECONDS}")

    load_project_env()
    client = R2Client()
    objects = client.list_objects()
    generated_at = dt.datetime.now(dt.timezone.utc)
    playlist_counts: dict[str, int] = {}
    tracks = []
    for item in objects:
        key = str(item["key"])
        playlist = playlist_for_key(key, client.prefix)
        playlist_counts[playlist] = playlist_counts.get(playlist, 0) + 1
        tracks.append(
            {
                "id": hashlib.sha256(key.encode("utf-8")).hexdigest()[:16],
                "title": display_title(key),
                "playlist": playlist,
                "size": item["size"],
                "url": client.presigned_url(key, args.expires),
            }
        )
    playlists = [
        {"id": name, "name": name, "trackCount": count}
        for name, count in sorted(playlist_counts.items(), key=lambda pair: pair[0].casefold())
    ]
    catalog = {
        "generatedAt": generated_at.isoformat(),
        "expiresAt": (generated_at + dt.timedelta(seconds=args.expires)).isoformat(),
        "playlists": playlists,
        "tracks": tracks,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")
    os.chmod(args.output, 0o600)
    playlist_summary = ", ".join(f"{item['name']} ({item['trackCount']})" for item in playlists)
    print(f"Generated {len(tracks)} tracks across {len(playlists)} playlist(s) at {args.output}")
    if playlist_summary:
        print(playlist_summary)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

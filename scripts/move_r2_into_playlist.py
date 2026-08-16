from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import hmac
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from audio_visualizer.config import load_project_env  # noqa: E402

AUDIO_EXTENSIONS = {".aac", ".flac", ".m4a", ".mp3", ".wav"}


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
        parsed = urllib.parse.urlparse(self.endpoint)
        if parsed.scheme != "https" or not parsed.hostname:
            raise SystemExit("CLOUDFLARE_S3_ENDPOINT must be a complete HTTPS URL")
        self.host = parsed.netloc

    def list_audio_keys(self, prefix: str) -> list[str]:
        results: list[str] = []
        continuation_token = ""
        prefix = prefix.strip("/")
        if prefix:
            prefix += "/"

        while True:
            parameters = {"list-type": "2", "max-keys": "1000"}
            if prefix:
                parameters["prefix"] = prefix
            if continuation_token:
                parameters["continuation-token"] = continuation_token

            payload = self._request("GET", "", parameters=parameters)
            root = ET.fromstring(payload)
            namespace = {"s3": root.tag.partition("}")[0].lstrip("{")}
            for item in root.findall("s3:Contents", namespace):
                key = item.findtext("s3:Key", default="", namespaces=namespace)
                if Path(key).suffix.lower() in AUDIO_EXTENSIONS:
                    results.append(key)

            truncated = root.findtext("s3:IsTruncated", default="false", namespaces=namespace)
            continuation_token = root.findtext(
                "s3:NextContinuationToken",
                default="",
                namespaces=namespace,
            )
            if truncated.lower() != "true" or not continuation_token:
                return results

    def copy_object(self, source_key: str, dest_key: str) -> None:
        copy_source = urllib.parse.quote(f"{self.bucket}/{source_key}", safe="/-_.~")
        self._request(
            "PUT",
            dest_key,
            extra_headers={"x-amz-copy-source": copy_source},
            payload_hash="UNSIGNED-PAYLOAD",
        )

    def delete_object(self, key: str) -> None:
        self._request("DELETE", key)

    def _request(
        self,
        method: str,
        key: str,
        parameters: dict[str, str] | None = None,
        extra_headers: dict[str, str] | None = None,
        payload_hash: str | None = None,
    ) -> bytes:
        now = dt.datetime.now(dt.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        parameters = parameters or {}
        query = encode_query(parameters)
        path = canonical_path(self.bucket, key)
        body_hash = payload_hash or hashlib.sha256(b"").hexdigest()

        headers = {
            "host": self.host,
            "x-amz-content-sha256": body_hash,
            "x-amz-date": amz_date,
        }
        if extra_headers:
            headers.update(extra_headers)

        signed_header_names = ";".join(sorted(headers))
        canonical_headers = "".join(f"{name}:{headers[name]}\n" for name in sorted(headers))
        canonical_request = "\n".join(
            [method, path, query, canonical_headers, signed_header_names, body_hash]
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
            f"SignedHeaders={signed_header_names}, Signature={signature}"
        )

        url = f"{self.endpoint}{path}"
        if query:
            url += f"?{query}"
        request = urllib.request.Request(
            url,
            method=method,
            headers={
                "Authorization": authorization,
                **{name: value for name, value in headers.items() if name != "host"},
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            raise SystemExit(f"{method} {key or '/'} failed ({error.code}): {detail}") from error


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Move loose audio files under a prefix into a playlist folder."
    )
    parser.add_argument(
        "--playlist",
        default="how to walk",
        help='Playlist folder name under the music prefix (default: "how to walk")',
    )
    parser.add_argument(
        "--prefix",
        default=None,
        help="Source prefix (defaults to CLOUDFLARE_R2_PREFIX or music)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show moves without changing R2",
    )
    args = parser.parse_args()

    load_project_env()
    client = R2Client()
    prefix = (args.prefix or os.environ.get("CLOUDFLARE_R2_PREFIX") or "music").strip().strip("/")
    playlist = args.playlist.strip().strip("/")
    destination_prefix = f"{prefix}/{playlist}"

    keys = client.list_audio_keys(prefix)
    moves: list[tuple[str, str]] = []
    skipped = 0

    for key in keys:
        relative = key[len(prefix) + 1 :] if key.startswith(prefix + "/") else key
        # Only move files sitting directly in music/, not already in a playlist folder.
        if "/" in relative:
            skipped += 1
            continue
        dest = f"{destination_prefix}/{relative}"
        if dest == key:
            skipped += 1
            continue
        moves.append((key, dest))

    if not moves:
        print(f"Nothing to move under {prefix}/ into {destination_prefix}/")
        print(f"Skipped {skipped} object(s) already in subfolders or already placed.")
        return 0

    print(f"Moving {len(moves)} track(s) into {destination_prefix}/")
    for source, dest in moves:
        print(f"  {source} -> {dest}")
        if args.dry_run:
            continue
        client.copy_object(source, dest)
        client.delete_object(source)

    if args.dry_run:
        print("Dry run only — no objects were changed.")
    else:
        print(f"Done. Moved {len(moves)} track(s). Skipped {skipped} already nested object(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

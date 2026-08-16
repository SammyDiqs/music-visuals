from __future__ import annotations

import os
import plistlib
import re
import secrets
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
WORKER = ROOT / "worker"
WRANGLER = WORKER / "node_modules" / ".bin" / "wrangler"
SECRETS_FILE = WORKER / ".dev.vars"
IOS_CONFIG = ROOT / "ios" / "RetroScope" / "RemoteCatalogConfig.plist"
sys.path.insert(0, str(ROOT))

from audio_visualizer.config import load_project_env  # noqa: E402


def read_or_create_secrets() -> dict[str, str]:
    values: dict[str, str] = {}
    if SECRETS_FILE.exists():
        for line in SECRETS_FILE.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            if separator and key.strip():
                values[key.strip()] = value.strip()

    changed = False
    for key in ("APP_ACCESS_TOKEN", "MEDIA_SIGNING_SECRET"):
        if not values.get(key):
            values[key] = secrets.token_urlsafe(48)
            changed = True

    if changed or not SECRETS_FILE.exists():
        SECRETS_FILE.write_text(
            "".join(f"{key}={values[key]}\n" for key in sorted(values)),
            encoding="utf-8",
        )
        os.chmod(SECRETS_FILE, 0o600)
    return values


def run_wrangler(arguments: list[str], *, stdin: str | None = None) -> str:
    if not WRANGLER.exists():
        raise SystemExit("Wrangler is missing. Run npm install in worker/.")
    environment = os.environ.copy()
    process = subprocess.run(
        [str(WRANGLER), *arguments],
        cwd=WORKER,
        env=environment,
        input=stdin,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        check=False,
    )
    print(process.stdout, end="")
    if process.returncode != 0:
        raise SystemExit(process.returncode)
    return process.stdout


def deployment_url(output: str) -> str:
    ansi_escape = re.compile(r"\x1b\[[0-9;]*m")
    plain = ansi_escape.sub("", output)
    matches = re.findall(r"https://[^\s]+\.workers\.dev", plain)
    if not matches:
        raise SystemExit("Wrangler deployed, but no workers.dev URL was found.")
    return matches[-1].rstrip("/")


def write_ios_config(base_url: str, access_token: str) -> None:
    IOS_CONFIG.parent.mkdir(parents=True, exist_ok=True)
    with IOS_CONFIG.open("wb") as handle:
        plistlib.dump(
            {
                "CatalogURL": f"{base_url}/catalog",
                "AccessToken": access_token,
            },
            handle,
            sort_keys=True,
        )
    os.chmod(IOS_CONFIG, 0o600)


def main() -> int:
    load_project_env()
    use_oauth = os.environ.get("WRANGLER_USE_OAUTH") == "1"
    if use_oauth:
        os.environ.pop("CLOUDFLARE_API_TOKEN", None)
    required = ("CLOUDFLARE_ACCOUNT_ID",) if use_oauth else (
        "CLOUDFLARE_API_TOKEN",
        "CLOUDFLARE_ACCOUNT_ID",
    )
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        raise SystemExit(f"Missing Cloudflare configuration: {', '.join(missing)}")

    worker_secrets = read_or_create_secrets()

    # The first deployment creates the Worker before secrets are attached.
    run_wrangler(["deploy"])
    for name in ("APP_ACCESS_TOKEN", "MEDIA_SIGNING_SECRET"):
        run_wrangler(["secret", "put", name], stdin=worker_secrets[name])
    output = run_wrangler(["deploy"])

    url = deployment_url(output)
    write_ios_config(url, worker_secrets["APP_ACCESS_TOKEN"])
    print(f"Configured the iOS live catalog at {url}/catalog")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

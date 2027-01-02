#!/usr/bin/env python3
"""Add the newest experimental release to the update manifest.

The in-app update notice reads landing/updates.json from the manifest branch
(frontend/src/services/updateCheck.ts). Someone who turned on Help →
Experimental Updates, or who is already running a beta, is offered a channel's
`beta` entry while it is newer than the stable one. This writes those entries
for the channels downloaded from GitHub (dmg, win, linux); the store builds
get their betas from TestFlight and the Play beta track instead.

    beta-manifest.py landing/updates.json --tag v2.18.0-beta.1 \\
        --assets names.txt --repo owner/name
    beta-manifest.py landing/updates.json --tag ""      # no beta: clear them

Every run starts by removing the old beta entries, so a beta the stable
release has overtaken disappears on its own. Run by the store watch
(.github/workflows/store-watch.yml), which every release dispatches.

Standard library only: it runs on a bare GitHub runner.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

# Asset whose presence confirms a build for the channel.
CHANNEL_ASSETS = {
    "dmg": r"_aarch64\.dmg$",
    "win": r"_x64-setup\.exe$",
    "linux": r"_amd64\.AppImage$",
}

_TAG = re.compile(r"^v(\d+\.\d+\.\d+-beta\.\d+)$")


def version_key(v: str) -> tuple:
    """Sort key matching compareVersions() in updateCheck.ts for X.Y.Z[-beta.N]."""
    core, _, pre = v.partition("-")
    nums = tuple(int(p) if p.isdigit() else 0 for p in core.split("."))
    nums = (nums + (0, 0, 0))[:3]
    if not pre:
        return nums + (1, 0)
    m = re.match(r"beta\.(\d+)$", pre)
    return nums + (0, int(m.group(1)) if m else 0)


def apply(manifest: dict, tag: str, assets: list[str], repo: str) -> list[str]:
    """Rewrite the beta entries in place; returns a line per change for the log."""
    log: list[str] = []
    channels = manifest.get("channels") or {}
    for name in CHANNEL_ASSETS:
        entry = channels.get(name)
        if isinstance(entry, dict) and entry.pop("beta", None) is not None:
            log.append(f"{name}: cleared the previous beta")

    if not tag:
        log.append("no published experimental release")
        return log
    m = _TAG.match(tag)
    if not m:
        raise ValueError(f"'{tag}' is not a vX.Y.Z-beta.N tag")
    version = m.group(1)

    for name, pattern in CHANNEL_ASSETS.items():
        entry = channels.get(name)
        if not isinstance(entry, dict):
            continue
        stable = str(entry.get("version") or "0.0.0")
        if version_key(version) <= version_key(stable):
            log.append(f"{name}: stable {stable} is not older than {version}; no beta")
            continue
        asset = next((a for a in assets if re.search(pattern, a) and version in a), None)
        if not asset:
            log.append(f"{name}: {tag} has no matching download; no beta")
            continue
        entry["beta"] = {
            "version": version,
            # Older Mac clients have no architecture selector.
            "url": (f"https://github.com/{repo}/releases/tag/{tag}" if name == "dmg"
                    else f"https://github.com/{repo}/releases/download/{tag}/{asset}"),
        }
        log.append(f"{name}: beta {version}")
    return log


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("manifest", type=Path)
    ap.add_argument("--tag", default="", help="newest published pre-release tag, or empty")
    ap.add_argument("--assets", type=Path, help="file listing that release's asset names")
    ap.add_argument("--repo", required=True)
    args = ap.parse_args(argv)

    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        assets: list[str] = []
        if args.assets and args.assets.exists():
            assets = [l.strip() for l in args.assets.read_text().splitlines() if l.strip()]
        for line in apply(manifest, args.tag.strip(), assets, args.repo):
            print(f"  {line}")
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    args.manifest.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                             encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

#!/usr/bin/env python3
"""Write a GitHub release's description from the app's own What's New list.

The release notes are written once, in the About dialog
(frontend/src/components/MenuBar.tsx), as part of the release checklist
(docs/RELEASE.md step 3). This turns that version's entry into Markdown and
adds a download table built from the files actually attached to the release,
so the GitHub page says what changed without anyone writing it twice.

    release-notes.py 2.12.0 --check
        exit 1 unless MenuBar.tsx has a non-empty What's New entry for 2.12.0
    release-notes.py 2.13.0-beta.2 --check
        exit 1 unless the 2.13.0 entry has an item the previous beta's tag
        did not have (needs the release tags: git fetch --tags)
    release-notes.py 2.12.0 --assets names.txt --repo owner/name > body.md
        the whole release description; names.txt holds one asset name a line
    release-notes.py 2.12.0 --notes-only
        just the What's New bullets
    release-notes.py 2.13.0-beta.1 --what-to-test
        plain text for TestFlight's What to Test (experimental releases)

An experimental release (X.Y.Z-beta.N) has no What's New entry of its own.
It is written into the entry for the X.Y.Z it leads up to, and every beta has
to add to that entry: --check refuses a beta whose entry has no item that the
previous beta's tag (vX.Y.Z-beta.M, the highest M below N) lacked. An item
reworded since then counts as new. The beta's release page and TestFlight
notes list those items under "New in beta N", then the rest under earlier
betas. The entry is read at the beta's own tag when it exists locally, and
from the working tree before the tag is made (release.sh).

The GitHub page is not shown inside the Apple apps, so text wrapped in
<NotOnApple> is kept in its full, non-Apple wording here, and text wrapped in
<DesktopDownloadsOnly> is kept too.

Standard library only: it runs on a bare GitHub runner and from release.sh.
"""

from __future__ import annotations

import argparse
import html.parser
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MENUBAR_PATH = "frontend/src/components/MenuBar.tsx"
MENUBAR = ROOT / MENUBAR_PATH

BLOCK_START = "i18n-ignore-start: release notes"
BLOCK_END = "i18n-ignore-end"

# (pattern on the asset name, label). Order is the order of the table. Files
# a person cannot install themselves (the Play bundle, the App Store IPA) are
# left out; the store links below cover those platforms.
ASSET_LABELS: list[tuple[str, str | None]] = [
    (r"_aarch64\.dmg$", "macOS — Apple Silicon"),
    (r"_x64\.dmg$", "macOS — Intel, macOS 12 or later"),
    (r"_x86_64-legacy\.dmg$", "macOS — Intel, macOS 10.13 to 11"),
    (r"_x64-setup\.exe$", "Windows — installer"),
    (r"_x64_en-US\.msi$", "Windows — MSI"),
    (r"_amd64\.deb$", "Linux — Debian / Ubuntu"),
    (r"\.x86_64\.rpm$", "Linux — Fedora / RHEL"),
    (r"_amd64\.AppImage$", "Linux — AppImage"),
    (r"_android\.apk$", "Android — APK"),
    (r"_android_arm64-v8a\.apk$", "Android — APK, 64-bit ARM only (smaller)"),
    (r"_android\.aab$", None),
    (r"_ios\.ipa$", None),
]

APP_STORE = "https://apps.apple.com/us/app/open-draft-screenwriting/id6761807809"
PLAY_STORE = "https://play.google.com/store/apps/details?id=com.proteus.opendraft"
PLAY_TESTING = "https://play.google.com/apps/testing/com.proteus.opendraft"

# TestFlight's What to Test is capped at 4,000 characters.
WHAT_TO_TEST_LIMIT = 4000

_BETA = re.compile(r"^(\d+\.\d+\.\d+)-beta\.(\d+)$")


def beta_parts(version: str) -> tuple[str, int] | None:
    """('2.18.0', 3) for 2.18.0-beta.3; None for a stable version."""
    m = _BETA.match(version)
    return (m.group(1), int(m.group(2))) if m else None


class NotesError(Exception):
    pass


# ── What's New → Markdown ──────────────────────────────────────────────────


def changelog_block(source: str) -> str:
    start = source.find(BLOCK_START)
    if start < 0:
        raise NotesError(f"no '{BLOCK_START}' marker in {MENUBAR.name}")
    end = source.find(BLOCK_END, start)
    if end < 0:
        raise NotesError(f"no '{BLOCK_END}' marker after the release notes in {MENUBAR.name}")
    return source[start:end]


def version_list(block: str, version: str) -> str:
    """The <ul> that follows the 'vX.Y.Z' subsection title."""
    title = re.search(
        r'<div className="about-subsection-title">\s*v' + re.escape(version) + r"\s*</div>",
        block,
    )
    if not title:
        raise NotesError(f"no What's New entry for v{version} in {MENUBAR.name}")
    rest = block[title.end():]
    ul = re.match(r'\s*<ul className="about-list">(.*?)</ul>', rest, re.S)
    if not ul:
        raise NotesError(f"the v{version} entry in {MENUBAR.name} is not followed by its list")
    return ul.group(1)


def unjsx(fragment: str) -> str:
    """Reduce the JSX in a release-notes list to plain HTML."""
    fragment = re.sub(r"\{/\*.*?\*/\}", "", fragment, flags=re.S)
    # String-literal expressions, e.g. {'{page}'} or {' '}. Set aside first, so
    # the braces they print are not mistaken for an expression below.
    literals: list[str] = []

    def keep(m: re.Match) -> str:
        literals.append(m.group(1) if m.group(1) is not None else m.group(2))
        return f"\0{len(literals) - 1}\0"

    fragment = re.sub(r"\{'((?:[^'\\]|\\.)*)'\}|\{\"((?:[^\"\\]|\\.)*)\"\}", keep, fragment)
    expr = re.search(r"\{[^}]*\}", fragment)
    if expr:
        raise NotesError(f"unsupported JSX expression in the release notes: {expr.group(0)}")
    return re.sub(r"\0(\d+)\0", lambda m: literals[int(m.group(1))], fragment)


_MD_SPECIAL = re.compile(r"([\\`*_\[\]<~])")


class _ToMarkdown(html.parser.HTMLParser):
    INLINE = {"strong": "**", "b": "**", "em": "*", "i": "*"}
    TRANSPARENT = {"notonapple", "desktopdownloadsonly", "span"}

    def __init__(self, desktop: bool = True) -> None:
        super().__init__(convert_charrefs=True)
        # False for notes shown in the store apps: <DesktopDownloadsOnly> items are dropped.
        self.desktop = desktop
        self.desktop_only = 0
        self.items: list[str] = []
        self.buf: list[str] | None = None
        self.raw: list[str] | None = None  # inside <code> / <kbd>
        self.raw_tag = ""
        self.href: str | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "li":
            self.buf = []
        elif tag in self.TRANSPARENT:
            # <NotOnApple> or <DesktopDownloadsOnly> can wrap a whole <li>
            if tag == "desktopdownloadsonly":
                self.desktop_only += 1
        elif self.buf is None:
            raise NotesError(f"<{tag}> outside a list item in the release notes")
        elif tag in ("code", "kbd"):
            self.raw, self.raw_tag = [], tag
        elif tag in self.INLINE:
            self.buf.append(self.INLINE[tag])
        elif tag == "a":
            self.href = dict(attrs).get("href", "")
            self.buf.append("[")
        elif tag == "br":
            self.buf.append(" ")
        else:
            raise NotesError(f"unsupported <{tag}> in the release notes")

    def handle_endtag(self, tag):
        if tag == "li":
            text = re.sub(r"\s+", " ", "".join(self.buf or [])).strip()
            if text and (self.desktop or not self.desktop_only):
                self.items.append(text)
            self.buf = None
        elif tag == "desktopdownloadsonly":
            self.desktop_only = max(0, self.desktop_only - 1)
        elif self.buf is None:
            return
        elif tag in ("code", "kbd") and self.raw is not None:
            content = re.sub(r"\s+", " ", "".join(self.raw))
            if tag == "kbd":
                content = content.replace("&", "&amp;").replace("<", "&lt;")
                self.buf.append(f"<kbd>{content}</kbd>")
            else:
                fence = "``" if "`" in content else "`"
                pad = " " if content.startswith("`") or content.endswith("`") else ""
                self.buf.append(f"{fence}{pad}{content}{pad}{fence}")
            self.raw = None
        elif tag in self.INLINE:
            self.buf.append(self.INLINE[tag])
        elif tag == "a":
            self.buf.append(f"]({self.href or ''})")
            self.href = None

    def handle_data(self, data):
        if self.raw is not None:
            self.raw.append(data)
        elif self.buf is not None:
            self.buf.append(_MD_SPECIAL.sub(r"\\\1", data))


def whats_new(version: str, source: str | None = None, desktop: bool = True) -> list[str]:
    if source is not None:
        entry = version_list(changelog_block(source), version)
    else:
        try:
            entry = version_list(changelog_block(MENUBAR.read_text(encoding="utf-8")), version)
        except NotesError:
            # CI writes the page from main, and a release cut from another
            # branch (2.x) may not be merged there yet: its own tag has it.
            tagged = source_at(f"v{version}")
            if tagged is None:
                raise
            entry = version_list(changelog_block(tagged), version)
    fragment = unjsx(entry)
    parser = _ToMarkdown(desktop)
    parser.feed(fragment)
    parser.close()
    if not parser.items:
        raise NotesError(f"the What's New entry for v{version} in {MENUBAR.name} is empty")
    # A bold title followed by "— text" is how every item reads; keep it.
    return parser.items


# ── What each beta adds ────────────────────────────────────────────────────


def _git(*args: str) -> str | None:
    """stdout of a git command run in the repository, or None if it fails."""
    try:
        done = subprocess.run(["git", *args], cwd=ROOT, capture_output=True,
                              text=True, timeout=120, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout if done.returncode == 0 else None


def tags_visible() -> bool:
    """Whether this checkout has the release tags to compare betas with.

    A shallow CI checkout has none; release.sh and the workflows that need
    them fetch them (git fetch --tags, or checkout's fetch-depth: 0).
    """
    return bool((_git("tag", "--list", "v*") or "").strip())


def previous_beta_tag(version: str) -> str | None:
    """The highest vX.Y.Z-beta.M tag with M below this beta's N, if any."""
    base, n = beta_parts(version) or (version, 0)
    best: tuple[int, str] | None = None
    for line in (_git("tag", "--list", f"v{base}-beta.*") or "").splitlines():
        m = _BETA.match(line.strip().removeprefix("v"))
        if m and int(m.group(2)) < n and (best is None or int(m.group(2)) > best[0]):
            best = (int(m.group(2)), line.strip())
    return best[1] if best else None


def source_at(ref: str) -> str | None:
    """MenuBar.tsx as it is at a git ref, or None if git cannot show it."""
    return _git("show", f"{ref}:{MENUBAR_PATH}")


def items_or_none(version: str, source: str, desktop: bool = True) -> list[str]:
    """The entry's items, or none if that source has no entry for it yet."""
    try:
        return whats_new(version, source, desktop)
    except NotesError:
        return []


def split_beta(items: list[str], previous: list[str]) -> tuple[list[str], list[str]]:
    """(items the previous beta did not have, items it already had)."""
    before = set(previous)
    return [i for i in items if i not in before], [i for i in items if i in before]


class BetaNotes:
    """What a beta's X.Y.Z entry holds, split by what this beta added."""

    def __init__(self, version: str, items: list[str], new: list[str],
                 earlier: list[str], previous_tag: str | None, history: bool):
        self.version = version
        self.items = items
        self.new = new
        self.earlier = earlier
        self.previous_tag = previous_tag
        self.history = history  # False: no tags here to compare with


def beta_notes(version: str, source: str | None = None, desktop: bool = True) -> BetaNotes:
    """Read a beta's X.Y.Z entry and what it adds since the previous beta.

    Raises NotesError if the entry is missing or empty.
    """
    base, _ = beta_parts(version) or (version, 0)
    if not tags_visible():
        own = source if source is not None else MENUBAR.read_text(encoding="utf-8")
        items = whats_new(base, own, desktop)
        return BetaNotes(version, items, items, [], None, history=False)
    if source is None:
        source = source_at(f"v{version}") or MENUBAR.read_text(encoding="utf-8")
    items = whats_new(base, source, desktop)
    previous_tag = previous_beta_tag(version)
    previous: list[str] = []
    if previous_tag:
        previous_source = source_at(previous_tag)
        if previous_source is None:
            raise NotesError(f"cannot read {MENUBAR_PATH} at {previous_tag}")
        previous = items_or_none(base, previous_source, desktop)
    new, earlier = split_beta(items, previous)
    return BetaNotes(version, items, new, earlier, previous_tag, history=True)


def check_beta(version: str) -> BetaNotes:
    """Refuse a beta that does not say what it adds."""
    base, _ = beta_parts(version) or (version, 0)
    if not tags_visible():
        raise NotesError("no release tags in this checkout to compare the beta with; "
                         "run git fetch --tags (CI: actions/checkout with fetch-depth: 0)")
    try:
        notes = beta_notes(version)
    except NotesError as e:
        raise NotesError(f"{e}. Every beta lists what is new in it: add the v{base} "
                         f"entry to the What's New in {MENUBAR.name} first "
                         f"(docs/RELEASE.md, \"Every beta says what is new in it\")") from None
    if not notes.new:
        raise NotesError(f"the v{base} entry in {MENUBAR.name} has nothing that "
                         f"{notes.previous_tag} did not already have. Every beta lists what "
                         f"is new in it: add this beta's changes to the v{base} entry first "
                         f"(docs/RELEASE.md, \"Every beta says what is new in it\")")
    return notes


# ── The whole release description ──────────────────────────────────────────


def download_rows(assets: list[str], repo: str, tag: str) -> list[str]:
    rows: list[tuple[int, str]] = []
    for name in assets:
        for order, (pattern, label) in enumerate(ASSET_LABELS):
            if re.search(pattern, name):
                if label:
                    url = f"https://github.com/{repo}/releases/download/{tag}/{name}"
                    rows.append((order, f"| {label} | [{name}]({url}) |"))
                break
    return [row for _, row in sorted(rows)]


def beta_banner(version: str, testflight_link: str | None) -> list[str]:
    base, n = beta_parts(version) or (version, 0)
    join = [f"[Google Play testing]({PLAY_TESTING})"]
    if testflight_link:
        join.insert(0, f"[TestFlight]({testflight_link})")
    return [
        f"> **Experimental release — beta {n} of {base}.** It has the newest work and may have"
        " bugs. Keep a backup of scripts you care about. The stable release is always under"
        " Latest.",
        "",
        "Phones, tablets and the Mac App Store app get betas through " + " and ".join(join) + ".",
        "",
    ]


def beta_sections(notes: BetaNotes) -> list[str]:
    """A beta page's What's New: this beta's items first, then earlier ones."""
    base, n = beta_parts(notes.version) or (notes.version, 0)
    out: list[str] = []
    # No tags to compare with, or a beta from before every beta had to add
    # something: the whole entry, as before.
    if not notes.history or not notes.new:
        out += [f"## What's New So Far in {base}", ""]
        out += [f"- {item}" for item in notes.items]
        return out + [""]
    out += [f"## New in Beta {n}", ""]
    out += [f"- {item}" for item in notes.new]
    out += [""]
    if notes.earlier:
        out += [f"## Already in Earlier Betas of {base}", ""]
        out += [f"- {item}" for item in notes.earlier]
        out += [""]
    return out


def release_body(version: str, assets: list[str], repo: str, tag: str,
                 source: str | None = None, allow_missing: bool = False,
                 testflight_link: str | None = None) -> str:
    out: list[str] = []
    beta = beta_parts(version)
    notes_version = beta[0] if beta else version
    if beta:
        out += beta_banner(version, testflight_link)
    try:
        if beta:
            out += beta_sections(beta_notes(version, source))
        else:
            items = whats_new(notes_version, source)
            out += [f"## What's New in {version}", ""]
            out += [f"- {item}" for item in items]
            out += [""]
    except NotesError as e:
        # A beta usually comes before its What's New is written.
        if not (allow_missing or beta):
            raise
        if beta:
            out += [f"Everything merged to main since the last release — [see the commits]"
                    f"(https://github.com/{repo}/commits/{tag}).", ""]
        else:
            print(f"::warning::{e}; the release page will carry the downloads only", file=sys.stderr)

    rows = download_rows(assets, repo, tag)
    out += ["## Download", ""]
    if rows:
        out += ["| Platform | File |", "|----------|------|", *rows, ""]
    out += [
        f"Phones and tablets: [App Store]({APP_STORE}) · [Google Play]({PLAY_STORE}).",
        "",
        "### Installing",
        "",
        "- **macOS:** open the `.dmg` and drag OpenDraft to Applications.",
        # A beta ships no .msi or .deb (release.yml, build-desktop).
        "- **Windows:** run the `.exe` installer." if beta else
        "- **Windows:** run the `.exe` or `.msi` installer.",
        "- **Linux:** `sudo dnf install ./OpenDraft-*.rpm`, or make the `.AppImage` executable"
        " and run it." if beta else
        "- **Linux:** `sudo apt install ./OpenDraft_*.deb`, `sudo dnf install ./OpenDraft-*.rpm`,"
        " or make the `.AppImage` executable and run it.",
        "- **Android APK:** open it on the device and allow installing from this source when asked.",
        "",
        "The desktop app is fully standalone — no Python, Node.js or internet connection needed"
        " after installing.",
        "",
        "### Run in a browser (self-hosted)",
        "",
        "```",
        f"git clone https://github.com/{repo}.git",
        "cd OpenDraft",
        "./setup.sh",
        "```",
        "",
        f"See [INSTALLATION.md](https://github.com/{repo}/blob/main/docs/INSTALLATION.md) for details.",
        "",
    ]
    return "\n".join(out)


def plain(item: str) -> str:
    """Markdown from whats_new() reduced to the plain text TestFlight shows."""
    item = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", item)
    item = re.sub(r"</?kbd>", "", item)
    item = item.replace("**", "").replace("`", "")
    item = re.sub(r"(?<!\\)\*", "", item)
    return re.sub(r"\\([\\`*_\[\]<~])", r"\1", item)


def what_to_test(version: str, source: str | None = None) -> str:
    beta = beta_parts(version)
    base = beta[0] if beta else version
    lines = [f"OpenDraft {version} is an experimental build: it has the newest work and may have"
             " bugs. Keep a backup of scripts you care about, and report problems on GitHub.", ""]
    try:
        if beta:
            # TestFlight is the iOS app: no desktop-only items.
            notes = beta_notes(version, source, desktop=False)
            if notes.history and notes.new:
                lines += ["New in this beta:", *[f"• {plain(i)}" for i in notes.new]]
                if notes.earlier:
                    lines += ["", f"Already in earlier betas of {base}:",
                              *[f"• {plain(i)}" for i in notes.earlier]]
            else:
                lines += [f"New so far in {base}:", *[f"• {plain(i)}" for i in notes.items]]
        else:
            items = whats_new(base, source, desktop=False)
            lines += [f"New so far in {base}:", *[f"• {plain(i)}" for i in items]]
    except NotesError:
        lines += ["Everything merged since the last release."]
    text = "\n".join(lines)
    if len(text) > WHAT_TO_TEST_LIMIT:
        text = text[: WHAT_TO_TEST_LIMIT - 1].rsplit("\n", 1)[0] + "\n…"
    return text


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("version", help="X.Y.Z (a leading v is ignored)")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true",
                      help="only check the What's New entry exists (a beta: that it adds to it)")
    mode.add_argument("--notes-only", action="store_true", help="print just the What's New bullets")
    mode.add_argument("--what-to-test", action="store_true",
                      help="plain text for TestFlight's What to Test")
    ap.add_argument("--assets", type=Path, help="file listing the release's asset names, one a line")
    ap.add_argument("--repo", default="Proteus-Technologies-Private-Limited/OpenDraft")
    ap.add_argument("--allow-missing", action="store_true",
                    help="write the downloads alone, with a warning, if the notes are missing")
    ap.add_argument("--testflight-link", default=None,
                    help="the TestFlight public link, named on an experimental release's page")
    args = ap.parse_args(argv)
    version = args.version.removeprefix("v")

    try:
        if args.check and beta_parts(version):
            notes = check_beta(version)
            since = f"since {notes.previous_tag}" if notes.previous_tag else "(first beta)"
            print(f"What's New for v{version}: {len(notes.new)} new item(s) {since}, "
                  f"{len(notes.items)} in the v{beta_parts(version)[0]} entry")
        elif args.check:
            items = whats_new(version)
            print(f"What's New for v{version}: {len(items)} item(s)")
        elif args.notes_only:
            print("\n".join(f"- {item}" for item in whats_new(version)))
        elif args.what_to_test:
            print(what_to_test(version))
        else:
            assets = []
            if args.assets:
                assets = [l.strip() for l in args.assets.read_text().splitlines() if l.strip()]
            sys.stdout.write(release_body(version, assets, args.repo, f"v{version}",
                                          allow_missing=args.allow_missing,
                                          testflight_link=args.testflight_link or None))
    except NotesError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

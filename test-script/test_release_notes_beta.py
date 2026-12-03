#!/usr/bin/env python3
"""Every beta has to say what is new in it (.github/scripts/release-notes.py).

Builds a throwaway git repository with a copy of the script, a minimal
MenuBar.tsx and real beta tags, then checks:

- a beta with no X.Y.Z What's New entry is refused
- the first beta passes with any non-empty entry
- a later beta whose entry adds nothing since the previous beta's tag is refused
- an added or reworded item lets it through, and the release page and
  TestFlight notes put this beta's items first, then the earlier ones
- an existing beta tag is read at the tag, not from the working tree
- a checkout without release tags is refused rather than guessing
- stable versions are checked as before

    python3 test-script/test_release_notes_beta.py
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / ".github" / "scripts" / "release-notes.py"

failures: list[str] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        failures.append(name)
        if detail:
            print("      " + detail.replace("\n", "\n      "))


def menubar(entries: dict[str, list[str]]) -> str:
    blocks = []
    for version, items in entries.items():
        lis = "\n".join(f"    <li><strong>{i}</strong> &mdash; text.</li>" for i in items)
        blocks.append(f'  <div className="about-subsection-title">v{version}</div>\n'
                      f'  <ul className="about-list">\n{lis}\n  </ul>')
    return ("export function About() { return (<div>\n"
            "  {/* i18n-ignore-start: release notes stay English */}\n"
            + "\n".join(blocks) +
            "\n  {/* i18n-ignore-end */}\n</div>); }\n")


class Repo:
    def __init__(self, root: Path):
        self.root = root
        (root / ".github" / "scripts").mkdir(parents=True)
        (root / "frontend" / "src" / "components").mkdir(parents=True)
        shutil.copy(SCRIPT, root / ".github" / "scripts" / "release-notes.py")
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        self.git("config", "commit.gpgsign", "false")
        self.git("config", "tag.gpgsign", "false")

    def git(self, *args: str) -> None:
        subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True)

    def write(self, entries: dict[str, list[str]]) -> None:
        (self.root / "frontend/src/components/MenuBar.tsx").write_text(menubar(entries))

    def commit(self, message: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def tag(self, name: str) -> None:
        self.git("tag", "-a", name, "-m", name)

    def run(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, ".github/scripts/release-notes.py", *args],
                              cwd=self.root, capture_output=True, text=True)


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        repo = Repo(Path(tmp))
        repo.write({"2.17.0": ["Old feature"]})
        repo.commit("2.17.0")

        # No tags at all yet: the beta cannot be compared, so it is refused.
        r = repo.run("2.18.0-beta.1", "--check")
        check("no release tags: refused", r.returncode == 1 and "git fetch --tags" in r.stderr, r.stderr)

        repo.tag("v2.17.0")

        r = repo.run("2.18.0-beta.1", "--check")
        check("first beta without an entry: refused",
              r.returncode == 1 and "no What's New entry for v2.18.0" in r.stderr, r.stderr)

        repo.write({"2.18.0": ["Alpha", "Bravo"], "2.17.0": ["Old feature"]})
        repo.commit("notes for beta 1")
        r = repo.run("2.18.0-beta.1", "--check")
        check("first beta with an entry: passes",
              r.returncode == 0 and "2 new item(s) (first beta)" in r.stdout, r.stdout + r.stderr)

        # Cut beta.1 the way release.sh does: a version commit on a side
        # branch, tagged, while main moves on without it.
        repo.git("checkout", "-q", "-b", "beta/v2.18.0-beta.1")
        repo.git("commit", "-q", "--allow-empty", "-m", "Experimental release 2.18.0-beta.1")
        repo.tag("v2.18.0-beta.1")
        repo.git("checkout", "-q", "-")

        r = repo.run("2.18.0-beta.2", "--check")
        check("second beta adding nothing: refused",
              r.returncode == 1 and "v2.18.0-beta.1 did not already have" in r.stderr, r.stderr)

        repo.write({"2.18.0": ["Alpha", "Bravo", "Charlie"], "2.17.0": ["Old feature"]})
        repo.commit("notes for beta 2")
        r = repo.run("2.18.0-beta.2", "--check")
        check("second beta adding an item: passes",
              r.returncode == 0 and "1 new item(s) since v2.18.0-beta.1, 3 in the v2.18.0 entry" in r.stdout,
              r.stdout + r.stderr)

        body = repo.run("2.18.0-beta.2", "--repo", "o/r").stdout
        new_at, earlier_at = body.find("## New in Beta 2"), body.find("## Already in Earlier Betas of 2.18.0")
        new_part = body[new_at:earlier_at]
        check("release page: this beta's items first",
              0 <= new_at < earlier_at and "Charlie" in new_part and "Alpha" not in new_part, body[:600])
        check("release page: earlier items after", "Alpha" in body[earlier_at:] and "Bravo" in body[earlier_at:])

        wtt = repo.run("2.18.0-beta.2", "--what-to-test").stdout
        check("TestFlight notes: this beta first",
              wtt.find("New in this beta:") < wtt.find("• Charlie") < wtt.find("Already in earlier betas")
              < wtt.find("• Alpha"), wtt)

        repo.git("checkout", "-q", "-b", "beta/v2.18.0-beta.2")
        repo.git("commit", "-q", "--allow-empty", "-m", "Experimental release 2.18.0-beta.2")
        repo.tag("v2.18.0-beta.2")
        repo.git("checkout", "-q", "-")

        # main moves on; a re-run for beta.2 still describes what beta.2 shipped.
        repo.write({"2.18.0": ["Alpha", "Bravo", "Charlie", "Delta"], "2.17.0": ["Old feature"]})
        repo.commit("notes after beta 2")
        body = repo.run("2.18.0-beta.2", "--repo", "o/r").stdout
        check("existing beta tag is read at the tag", "Charlie" in body and "Delta" not in body, body[:600])

        # Rewording an item counts as new.
        repo.write({"2.18.0": ["Alpha (now faster)", "Bravo", "Charlie"], "2.17.0": ["Old feature"]})
        repo.commit("reword")
        r = repo.run("2.18.0-beta.3", "--check")
        check("reworded item counts as new", r.returncode == 0 and "1 new item(s) since v2.18.0-beta.2" in r.stdout,
              r.stdout + r.stderr)

        # Stable versions: unchanged.
        r = repo.run("2.17.0", "--check")
        check("stable with an entry: passes", r.returncode == 0 and "1 item(s)" in r.stdout, r.stdout + r.stderr)
        r = repo.run("2.19.0", "--check")
        check("stable without an entry: refused", r.returncode == 1, r.stderr)

    print()
    print(f"{len(failures)} failure(s)" if failures else "all passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

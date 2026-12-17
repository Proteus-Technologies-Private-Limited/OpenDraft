#!/usr/bin/env python3
"""Check the two Android builds against what their stores need (issue #459).

    verify-android-distribution.py apk  <file.apk>...
    verify-android-distribution.py play <file.aab>

`apk` is the sideload APK on GitHub Releases, which F-Droid-style repositories
such as IzzyOnDroid serve as-is. Their scanner rejects or flags:

  * proprietary Google libraries (Play Core / Play review, Play services,
    Firebase) in the dex;
  * the "dependency info" block Android Gradle Plugin writes into the APK
    signing block, encrypted with a Google key, so nobody else can read it;

and their size limit (about 30 MB an APK) is out of reach while the native
libraries carry debug info. All three are checked here.

`play` is the Play bundle, which is meant to keep Play's in-app review sheet:
it fails if PlayReview did not make it in.

Exits non-zero with a ::error:: line per problem, so a release cannot ship a
regression unnoticed. Needs only the standard library.
"""

from __future__ import annotations

import os
import struct
import sys
import zipfile

# Type descriptors as they appear in a dex string table.
NON_FREE_PACKAGES = (
    b"Lcom/google/android/play/",
    b"Lcom/google/android/gms/",
    b"Lcom/google/firebase/",
)
DEPENDENCY_INFO_BLOCK_ID = 0x504B4453
SIGNING_BLOCK_MAGIC = b"APK Sig Block 42"
PLAY_REVIEW_CLASS = b"Lcom/proteus/opendraft/PlayReview;"


def error(message: str) -> None:
    print(f"::error::{message}")


def signing_block_ids(data: bytes) -> list[int] | None:
    """IDs of the pairs in the APK signing block, or None if there is none."""
    eocd = data.rfind(b"PK\x05\x06")
    if eocd < 0:
        raise ValueError("no end-of-central-directory record; not a zip")
    cd_offset = struct.unpack_from("<I", data, eocd + 16)[0]
    if data[cd_offset - 16:cd_offset] != SIGNING_BLOCK_MAGIC:
        return None
    size = struct.unpack_from("<Q", data, cd_offset - 24)[0]
    pos = cd_offset - size - 8 + 8  # skip the leading size field
    end = cd_offset - 24
    ids = []
    while pos + 12 <= end:
        length = struct.unpack_from("<Q", data, pos)[0]
        ids.append(struct.unpack_from("<I", data, pos + 8)[0])
        pos += 8 + length
    return ids


def elf_section_names(blob: bytes) -> list[str]:
    """Section names of a little-endian ELF shared object."""
    if blob[:4] != b"\x7fELF":
        raise ValueError("not an ELF file")
    is64 = blob[4] == 2
    if blob[5] != 1:
        raise ValueError("big-endian ELF is not expected on Android")
    if is64:
        shoff = struct.unpack_from("<Q", blob, 0x28)[0]
        shentsize, shnum, shstrndx = struct.unpack_from("<HHH", blob, 0x3A)
    else:
        shoff = struct.unpack_from("<I", blob, 0x20)[0]
        shentsize, shnum, shstrndx = struct.unpack_from("<HHH", blob, 0x2E)
    if shoff == 0 or shnum == 0:
        return []

    def header(index: int) -> tuple[int, int, int]:
        base = shoff + index * shentsize
        name = struct.unpack_from("<I", blob, base)[0]
        if is64:
            offset, size = struct.unpack_from("<QQ", blob, base + 0x18)
        else:
            offset, size = struct.unpack_from("<II", blob, base + 0x10)
        return name, offset, size

    _, str_offset, str_size = header(shstrndx)
    strtab = blob[str_offset:str_offset + str_size]
    names = []
    for i in range(shnum):
        name_offset = header(i)[0]
        names.append(strtab[name_offset:strtab.index(b"\0", name_offset)].decode("ascii", "replace"))
    return names


def check_apk(path: str) -> int:
    problems = 0
    name = os.path.basename(path)
    size_mb = os.path.getsize(path) / 1_000_000
    print(f"{name}: {size_mb:.1f} MB")

    with open(path, "rb") as f:
        data = f.read()

    ids = signing_block_ids(data)
    if ids is None:
        error(f"{name} has no APK signing block: it is not signed with the v2+ scheme")
        problems += 1
    elif DEPENDENCY_INFO_BLOCK_ID in ids:
        error(f"{name} carries Google's encrypted dependency-info block; "
              "set android.dependenciesInfo.includeInApk = false (release.yml)")
        problems += 1
    else:
        print("  signing block: no dependency-info block")

    with zipfile.ZipFile(path) as z:
        dexes = [i.filename for i in z.infolist()
                 if i.filename.startswith("classes") and i.filename.endswith(".dex")]
        if not dexes:
            error(f"{name} has no classes.dex")
            problems += 1
        found = set()
        for dex in dexes:
            content = z.read(dex)
            for package in NON_FREE_PACKAGES:
                if package in content:
                    found.add(package.decode()[1:].replace("/", ".").rstrip("."))
        if found:
            error(f"{name} contains proprietary Google classes ({', '.join(sorted(found))}); "
                  "they belong in the Play bundle only (OPENDRAFT_PLAY_BUILD)")
            problems += 1
        else:
            print("  dex: no Play, Play services or Firebase classes")

        libs = [i.filename for i in z.infolist()
                if i.filename.startswith("lib/") and i.filename.endswith(".so")]
        if not libs:
            error(f"{name} has no native libraries")
            problems += 1
        for lib in libs:
            debug = [s for s in elf_section_names(z.read(lib)) if s.startswith(".debug_")]
            if debug:
                error(f"{name}: {lib} still has debug info ({', '.join(debug[:3])}…); "
                      "the APK's native libraries should be stripped (keepDebugSymbols)")
                problems += 1
            else:
                print(f"  {lib}: stripped")
    return problems


def check_play_bundle(path: str) -> int:
    name = os.path.basename(path)
    with zipfile.ZipFile(path) as z:
        for info in z.infolist():
            if info.filename.endswith(".dex") and PLAY_REVIEW_CLASS in z.read(info.filename):
                print(f"{name}: PlayReview is in {info.filename}")
                return 0
    error(f"{name} has no PlayReview class: the Play build lost its in-app review sheet "
          "(OPENDRAFT_PLAY_BUILD must be set on the AAB build)")
    return 1


def main(argv: list[str]) -> int:
    if len(argv) < 3 or argv[1] not in ("apk", "play"):
        print(__doc__)
        return 2
    problems = 0
    for path in argv[2:]:
        try:
            problems += check_apk(path) if argv[1] == "apk" else check_play_bundle(path)
        except (OSError, ValueError, zipfile.BadZipFile, struct.error) as e:
            error(f"could not read {path}: {e}")
            problems += 1
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

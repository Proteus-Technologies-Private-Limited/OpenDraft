#!/usr/bin/env python3
"""
Build frontend/src/data/thesaurus/thesaurus-en.txt, the English thesaurus behind
Tools > Thesaurus… and the Synonyms menu, from LibreOffice's MyThes thesaurus
(th_en_US_v2.dat, derived from Princeton's WordNet). See the README there.

Usage:
    python3 test-script/build_thesaurus.py [th_en_US_v2.dat] [out-file]

Without a path the pinned file is downloaded and its SHA-256 checked, so the
output is the same on every run.

MyThes lists every meaning once per word in it; this keeps each meaning once.
Output: one meaning per line, tab-free, fields split by "|":
    <n|v|a|r>|<word>[#rank]|=<word>…|~<similar>|^<related>|!<antonym>
The plain words are the meaning's own words (a lookup finds a meaning through
them); "~", "^" and "!" mark the similar, related and opposite words MyThes
gives with it. "word#3" says this is the word's fourth meaning in MyThes,
which lists them most common first; no number means its first. "=word" is a
word MyThes gives with the meaning but not under the word itself, so looking
it up does not find this meaning (MyThes has "walk" under "ambulatory", but no
adjective "walk"). Broader terms ("generic term") are left out.
"""
import hashlib
import re
import sys
import urllib.request
from pathlib import Path

COMMIT = '79195b017e6d70151337856c59e7d13d311d6630'
URL = f'https://raw.githubusercontent.com/LibreOffice/dictionaries/{COMMIT}/en/th_en_US_v2.dat'
SHA256 = '8a3e4637450b7277428da248f0a604b5c92942bc30507220c051181462340f39'
OUT = Path(__file__).resolve().parent.parent / 'frontend/src/data/thesaurus/thesaurus-en.txt'
POS = {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'r'}
TAGS = {'similar term': '~', 'related term': '^', 'antonym': '!'}
TAGGED = re.compile(r'(.*) \((similar term|related term|antonym|generic term)\)$')


def notice() -> str:
    """The WordNet licence from LICENSE.md as '#' lines: it must appear on every copy, the app's included."""
    text = (OUT.parent / 'LICENSE.md').read_text(encoding='utf-8')
    block = re.search(r'```\n(.*?)```', text, re.S).group(1)
    return ''.join(f'# {l}'.rstrip() + '\n' for l in block.splitlines())


def read(path: str | None) -> str:
    data = Path(path).read_bytes() if path else urllib.request.urlopen(URL).read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SHA256:
        sys.exit(f'unexpected SHA-256 {digest}')
    return data.decode('utf-8')


def meanings(text: str):
    lines = text.split('\n')[1:]  # the first line names the encoding
    i = 0
    while i < len(lines):
        if not lines[i]:
            i += 1
            continue
        word, count = lines[i].rsplit('|', 1)
        for rank, line in enumerate(lines[i + 1:i + 1 + int(count)]):
            pos, *terms = line.split('|')
            words, extra = [], []
            for term in terms:
                tagged = TAGGED.match(term)
                if not tagged:
                    words.append(term)
                elif tagged[2] in TAGS:
                    extra.append(TAGS[tagged[2]] + tagged[1])
            # Headwords are in lower case: "paris" is the "Paris" in the list.
            if word.lower() not in {w.lower() for w in words}:
                words.append(word)
            words = list(dict.fromkeys(words))
            own = next(w for w in words if w.lower() == word.lower())
            yield POS[pos.strip('()')], tuple(sorted(words)), tuple(dict.fromkeys(extra)), own, rank
        i += 1 + int(count)


def main() -> None:
    kept: dict[tuple, dict[str, int]] = {}
    for pos, words, extra, own, rank in meanings(read(sys.argv[1] if len(sys.argv) > 1 else None)):
        if len(words) < 2 and not extra:
            continue
        kept.setdefault((pos, words, extra), {})[own] = rank

    def line(pos, words, extra, ranks):
        def field(w):
            if w not in ranks:
                return '=' + w
            return f'{w}#{ranks[w]}' if ranks[w] else w
        return '|'.join((pos, *map(field, words), *extra)) + '\n'

    out = Path(sys.argv[2]) if len(sys.argv) > 2 else OUT
    out.write_text(notice() + ''.join(line(*key, ranks) for key, ranks in kept.items()), encoding='utf-8')
    print(f'{len(kept)} meanings, {out.stat().st_size} bytes -> {out}')


if __name__ == '__main__':
    main()

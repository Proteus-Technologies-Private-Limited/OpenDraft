# English thesaurus

`thesaurus-en.txt` is the thesaurus behind **Tools > Thesaurus…** and the **Synonyms** menu on a right-click in the script. It is built by `test-script/build_thesaurus.py` from `th_en_US_v2.dat` in [LibreOffice's dictionaries](https://github.com/LibreOffice/dictionaries/tree/79195b017e6d70151337856c59e7d13d311d6630/en) (pinned commit), the MyThes thesaurus LibreOffice derives from Princeton University's [WordNet](https://wordnet.princeton.edu/).

It is not under OpenDraft's MIT licence: [`LICENSE.md`](LICENSE.md) gives WordNet's terms.

## Format

The file opens with WordNet's licence as `#` lines, so the notice travels in every build that carries the data, as the licence asks; they are skipped when it is read. After that, one meaning per line, fields split by `|`:

```
<n|v|a|r>|<word>[#rank]|=<word>|~<similar>|^<related>|!<opposite>
```

- The first field is the part of speech: noun, verb, adjective or adverb.
- Plain words are the meaning's own words. Looking one up finds the meaning.
- `#3` after a word says the meaning is that word's fourth in MyThes, which lists a word's meanings most common first. No number means its first.
- `=word` is shown with the meaning, but looking it up does not find it. MyThes gives "walk" with "ambulatory", for instance, but has no adjective "walk".
- `~`, `^` and `!` mark the similar, related and opposite words MyThes gives with the meaning.

MyThes repeats a meaning under every word in it; here each meaning is kept once. Broader terms ("generic term") are left out, which halves the file.

## Rebuilding

```bash
python3 test-script/build_thesaurus.py
```

It downloads the pinned file, checks its SHA-256 and writes the same `thesaurus-en.txt` every time, with the licence from `LICENSE.md` at the top.

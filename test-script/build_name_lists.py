#!/usr/bin/env python3
"""
Build the character name lists in frontend/src/data/names/ from official
open statistics. See frontend/src/data/names/README.md for the sources, their
licences and where to download each file.

Usage:
    python3 test-script/build_name_lists.py <downloads-dir> [out-dir]

<downloads-dir> holds the files as downloaded:
    dist.female.first, dist.male.first      US Census Bureau, 1990 first names
    surnames.zip                             US Census Bureau, 2010 surnames
    gb-ons.xlsx                              ONS, baby names England and Wales 1996-2025
    fr-insee.zip                             INSEE, prénoms par département (dpt2022)
    ie-girls.csv, ie-boys.csv                CSO Ireland, VSA60 and VSA50
    ca-on-f.csv, ca-on-m.csv                 Ontario, top baby names
    no-ssb.csv, no-ssb.json                  Statistics Norway, table 10501 (data and its metadata)
    br-ibge-f.json, br-ibge-m.json           IBGE, Censo 2010 name ranking

Each country's names are counted as shares of that country's people (or
births) of the same sex, so a big country does not drown out a small one;
a name's world score is its average share over the countries. The 500 most
common girls' and 500 most common boys' names are kept, always including each
country's 25 most common, so every country is represented.
"""
import csv
import io
import json
import sys
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

PER_SEX = 500
EACH_COUNTRY = 25
SURNAMES = 1000
# A name is tagged with a country when it is among that country's most common (per sex).
COUNTRY_TOP = 300
# Birth-year sources count births from this year on: roughly the people alive now.
FROM_YEAR = 1940


def key(name: str) -> str:
    """Names compared without case but with their accents: Emma and Émma are different names."""
    return unicodedata.normalize('NFC', name).casefold()


def title(name: str) -> str:
    """MARIE-HÉLÈNE → Marie-Hélène; a name written in mixed case is kept as it is."""
    if name != name.upper():
        return name
    return '-'.join(part[:1].upper() + part[1:].lower() for part in name.split('-'))


def usable(name: str) -> bool:
    return len(name) >= 2 and all(c.isalpha() or c in "-'" for c in name) and not name.startswith('_')


def us(src: Path):
    out = {'F': {}, 'M': {}}
    for sex, file in (('F', 'dist.female.first'), ('M', 'dist.male.first')):
        for line in (src / file).read_text().splitlines():
            parts = line.split()
            if len(parts) >= 2:
                out[sex][parts[0]] = float(parts[1])
    return out


def gb(src: Path):
    import openpyxl
    out = {'F': defaultdict(float), 'M': defaultdict(float)}
    wb = openpyxl.load_workbook(src / 'gb-ons.xlsx', read_only=True)
    for sex, sheet in (('F', 'Table_1'), ('M', 'Table_2')):
        header = None
        for row in wb[sheet].iter_rows(values_only=True):
            if row and row[0] == 'Name':
                header = row
                continue
            if not header or not row or not row[0]:
                continue
            for i, col in enumerate(header):
                if isinstance(col, str) and col.endswith('Count') and isinstance(row[i], (int, float)):
                    out[sex][str(row[0])] += row[i]
    return out


def fr(src: Path):
    out = {'F': defaultdict(float), 'M': defaultdict(float)}
    with zipfile.ZipFile(src / 'fr-insee.zip') as z:
        name = [n for n in z.namelist() if n.endswith('.csv')][0]
        for row in csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8'), delimiter=';'):
            if not row['annais'].isdigit() or int(row['annais']) < FROM_YEAR:
                continue
            out['M' if row['sexe'] == '1' else 'F'][row['preusuel']] += float(row['nombre'])
    return out


def ie(src: Path):
    out = {'F': defaultdict(float), 'M': defaultdict(float)}
    for sex, file, stat, col in (('F', 'ie-girls.csv', 'VSA60C01', 'Girls Names'), ('M', 'ie-boys.csv', 'VSA50C01', 'Boys Names')):
        for row in csv.DictReader(open(src / file, encoding='utf-8-sig')):
            if row['STATISTIC'] == stat and row['VALUE'] and int(row['Year']) >= FROM_YEAR:
                out[sex][row[col]] += float(row['VALUE'])
    return out


def ca(src: Path):
    out = {'F': defaultdict(float), 'M': defaultdict(float)}
    for sex, file in (('F', 'ca-on-f.csv'), ('M', 'ca-on-m.csv')):
        for row in csv.reader(open(src / file, encoding='utf-8-sig')):
            if len(row) >= 3 and row[0].isdigit() and int(row[0]) >= FROM_YEAR and row[2].strip().isdigit():
                out[sex][row[1].strip()] += float(row[2])
    return out


def no(src: Path):
    out = {'F': {}, 'M': {}}
    codes = json.loads((src / 'no-ssb.json').read_text())['variables'][0]['values']
    # Statistics Norway writes its CSV in Latin-1.
    rows = list(csv.reader(open(src / 'no-ssb.csv', encoding='latin-1')))[1:]
    # The CSV lists the names in the table's order; a code's first digit is 1 for girls, 2 for boys.
    for code, row in zip(codes, rows):
        if row[1].strip().isdigit():
            out['F' if code[0] == '1' else 'M'][row[0]] = float(row[1])
    return out


# IBGE strips accents from its ranking; these are the names as they are written in Brazil.
BR_SPELLING = {'ANTONIA': 'Antônia', 'MARCIA': 'Márcia', 'PATRICIA': 'Patrícia', 'JESSICA': 'Jéssica',
               'LETICIA': 'Letícia', 'JULIA': 'Júlia', 'JOSE': 'José', 'JOAO': 'João', 'ANTONIO': 'Antônio'}


def br(src: Path):
    out = {'F': {}, 'M': {}}
    for sex in ('F', 'M'):
        for entry in json.loads((src / f'br-ibge-{sex.lower()}.json').read_text())[0]['res']:
            out[sex][BR_SPELLING.get(entry['nome'], entry['nome'])] = float(entry['frequencia'])
    return out


COUNTRIES = {'US': us, 'GB': gb, 'FR': fr, 'IE': ie, 'CA': ca, 'NO': no, 'BR': br}


def first_names(src: Path):
    # sex -> key -> {score, countries, spellings}
    names = {'F': defaultdict(lambda: {'score': 0.0, 'countries': {}, 'spellings': defaultdict(float)}),
             'M': defaultdict(lambda: {'score': 0.0, 'countries': {}, 'spellings': defaultdict(float)})}
    top = {'F': set(), 'M': set()}
    for code, read in COUNTRIES.items():
        data = read(src)
        for sex in ('F', 'M'):
            counts = {n: c for n, c in data[sex].items() if usable(n)}
            total = sum(counts.values())
            ranked = sorted(counts, key=counts.get, reverse=True)
            for rank, name in enumerate(ranked):
                k = key(name)
                entry = names[sex][k]
                share = counts[name] / total
                entry['score'] += share / len(COUNTRIES)
                entry['countries'][code] = min(entry['countries'].get(code, rank), rank)
                entry['spellings'][title(name)] += share
                if rank < EACH_COUNTRY:
                    top[sex].add(k)
    lines = []
    for sex in ('F', 'M'):
        score = lambda k: names[sex][k]['score']  # noqa: E731
        ranked = sorted(names[sex], key=score, reverse=True)
        rest = [k for k in ranked if k not in top[sex]]
        chosen = sorted(list(top[sex]) + rest[:max(0, PER_SEX - len(top[sex]))], key=score, reverse=True)
        for k in chosen:
            entry = names[sex][k]
            spelling = max(entry['spellings'], key=entry['spellings'].get)
            countries = ' '.join(c for c, _ in sorted(entry['countries'].items(), key=lambda kv: kv[1]) if entry['countries'][c] < COUNTRY_TOP)
            lines.append((sex, spelling, countries, entry['score']))
    return lines


IRISH_O = {'OBRIEN', 'OCONNOR', 'ONEILL', 'ODONNELL', 'OCONNELL', 'ONEAL', 'OHARA', 'OKEEFE', 'OROURKE', 'OLEARY',
           'OREILLY', 'OMALLEY', 'OSULLIVAN', 'ODONNELL', 'OBRYANT', 'ODANIEL', 'ODELL'}


def surname_title(name: str) -> str:
    if name in IRISH_O and name != 'ODELL':
        return "O'" + name[1:].capitalize()
    if name.startswith('MC') and len(name) > 3:
        return 'Mc' + name[2:].capitalize()
    return name.capitalize()


def surnames(src: Path):
    with zipfile.ZipFile(src / 'surnames.zip') as z:
        name = [n for n in z.namelist() if n.endswith('.csv')][0]
        rows = list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8')))
    rows = [r for r in rows if r['name'] != 'ALL OTHER NAMES' and r['rank'].isdigit()]
    rows.sort(key=lambda r: int(r['rank']))
    return [surname_title(r['name']) for r in rows[:SURNAMES]]


def main():
    src = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / 'frontend/src/data/names'
    out.mkdir(parents=True, exist_ok=True)
    header = ('# The most common first names across the countries in README.md, most common first.\n'
              '# Each line: name, F or M, then the countries where it is among the 300 most common, most common there first.\n')
    lines = first_names(src)
    with open(out / 'first-names.txt', 'w', encoding='utf-8') as f:
        f.write(header)
        for sex in ('F', 'M'):
            for s, spelling, countries, _ in lines:
                if s == sex:
                    f.write(f'{spelling}\t{sex}\t{countries}\n')
    with open(out / 'surnames.txt', 'w', encoding='utf-8') as f:
        f.write('# The most common surnames in the United States (2010 census), most common first.\n')
        f.write('\n'.join(surnames(src)) + '\n')
    print(f'{len(lines)} first names, {SURNAMES} surnames written to {out}')


if __name__ == '__main__':
    main()

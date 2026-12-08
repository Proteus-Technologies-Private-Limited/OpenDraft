#!/usr/bin/env python3
"""
Build the character name lists in frontend/src/data/names/ from official open
statistics and Wikipedia's ranked name lists. See the README there for every
source, its licence and where to download it.

Usage (needs openpyxl, xlrd and beautifulsoup4 with lxml):
    python3 test-script/build_name_lists.py <downloads-dir> [out-dir]

The downloads folder holds the files under the names read below
(OFFICIAL_GIVEN, OFFICIAL_SURNAMES), and Wikipedia's pages, saved as HTML,
in a wiki/ folder inside it.

How names are ranked:
- Each country counts once. Its names become shares: of its people or births
  where it publishes counts, and by rank (1/rank, normalised) where it
  publishes only a ranking, as Wikipedia's lists do.
- A name's score is its average share over all the countries.
- Every country's most common names are always kept (EACH_COUNTRY), and so
  is every name in the curated lists (Arabic and Indian given names, Irish
  surnames), so that no part of the world is crowded out. The rest of the
  5,000 are the highest scores.
- Official statistics are used where a country publishes them; Wikipedia's
  lists only for countries that do not.

How names are written:
- Each name in the spelling its sources use most, accents and all; names in
  capitals are title-cased ("MARÍA DEL CARMEN" -> "María del Carmen").
- Sources that drop accents (Spain's INE, Brazil's IBGE) get them back for
  the common names that have them (SPANISH_ACCENTS, BR_SPELLING), and
  accents some sources add wrongly are taken off (MISSPELT).
- Entries that are not names (Baby, Infant, Wm…) are left out (NOT_NAMES).
- Names are compared with their accents: Emma and Émma stay apart.
- Non-Latin scripts are left to their romanisation: Chinese in pinyin
  without tone marks, Japanese in Hepburn, Korean in its common spelling,
  Arabic and Indian names as English writes them.
"""
import csv
import io
import json
import re
import sys
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

PER_SEX = 5000
SURNAMES = 5000
EACH_COUNTRY = 40
# A name is tagged with a country when it is among that country's most common.
COUNTRY_TOP = 300
# Birth registers are counted from this year on: roughly the people alive now.
FROM_YEAR = 1940
# A curated list with no country of its own: names used across the Arab world.
ARAB = 'ARAB'

# ── Spelling ─────────────────────────────────────────────────────────────────


# Accents some sources add that the names do not have: Spanish marks no stress on the last
# syllable of a word ending in z, and Hungarian writes Németh.
MISSPELT = {'Ortíz': 'Ortiz', 'Ruíz': 'Ruiz', 'Maríano': 'Mariano', 'Neméth': 'Németh'}


def nfc(s: str) -> str:
    """Unicode NFC, with typographic apostrophes as plain ones so O’Neill and O'Neill are one name."""
    s = re.sub('[’‘ʼ`´]', "'", unicodedata.normalize('NFC', s))
    return MISSPELT.get(s, s)


def key(name: str) -> str:
    return nfc(name).casefold()


def fold(s: str) -> str:
    return ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c)).casefold()


# Entries in name statistics that are not names: placeholders for an unnamed baby, and the
# abbreviations old registers wrote names in (Wm for William, Md for Mohammad), and the
# Arabic prefixes Wikipedia lists on their own (Abd, as in Abd al-Rahman).
NOT_NAMES = {'baby', 'infant', 'unknown', 'unnamed', 'noname', 'male', 'female', 'boy', 'girl', 'child', 'twin',
             'wm', 'md', 'mohd', 'muhd', 'chas', 'geo', 'jas', 'jno', 'thos', 'robt', 'saml', 'benj', 'richd', 'ab', 'abd'}


def latin(s: str) -> bool:
    """Only Latin letters, with spaces, hyphens and apostrophes between them."""
    return bool(s) and all(
        c in " -'’" or (c.isalpha() and unicodedata.name(c, '').startswith('LATIN')) for c in s
    ) and s[0].isalpha()


PARTICLES = {'de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'das', 'do', 'dos', 'van', 'von', 'der', 'den', 'du', 'des'}


def title(name: str, particles: bool = False) -> str:
    """MARIE-HÉLÈNE -> Marie-Hélène; mixed case is kept as written."""
    name = re.sub(r'\s+', ' ', nfc(name)).strip()
    if name != name.upper():
        return name
    words = []
    for i, word in enumerate(name.split(' ')):
        if particles and i > 0 and word.lower() in PARTICLES:
            words.append(word.lower())
            continue
        words.append('-'.join(p[:1].upper() + p[1:].lower() for p in word.split('-')))
    out = ' '.join(words)
    return re.sub(r"(['’])(\w)", lambda m: m.group(1) + m.group(2).upper(), out)


def clean(cell: str) -> str:
    """A name from a table cell: footnotes, notes in brackets and other scripts left out."""
    s = re.sub(r'\[[^\]]*\]', '', cell)
    s = re.split(r'\s*[(/,;|]\s*|\s+or\s+|\s+–\s+', s)[0]
    s = ''.join(c for c in s if not c.isalpha() or unicodedata.name(c, '').startswith('LATIN') or c in " -'’")
    s = re.sub(r'\s+', ' ', s).strip(" -'’.*")
    # Tables mark a missing entry with N/A.
    return '' if re.fullmatch(r'N\.?A\.?', s, re.I) else nfc(s)


# Chinese names in pinyin, as they are written in English: no tone marks, a given name in one word.
PINYIN = {'CN', 'TW', 'HK', 'MO'}


def pinyin(name: str) -> str:
    plain = ''.join(c for c in unicodedata.normalize('NFKD', name) if not unicodedata.combining(c))
    return plain.replace(' ', '').replace('-', '').capitalize()


# The common Spanish names INE writes without their accents.
SPANISH_ACCENTS = {fold(n): n for n in (
    'María José Jesús Ángel Ángela Ángeles Ramón Martín Adrián Andrés Óscar Iván Rubén Víctor Raúl Joaquín '
    'Sebastián Nicolás Tomás Julián Agustín Germán Hernán Fermín Mónica Verónica Sofía Lucía Rocío Inés Álvaro '
    'Álex Íñigo Simón Damián Fabián Darío Concepción Asunción Encarnación Purificación Rosalía Débora Bárbara '
    'Úrsula Ágata Noemí Matías Elías Tobías Isaías Jonás Moisés Saúl Héctor César Félix Benjamín Valentín '
    'Crispín Belén Aitor Gisela Lidia Noé Abraham Efraín Joel Sergio Rodrigo Ramiro '
    'Eugenia Sonia Leonor Ainhoa Begoña Iñaki Nerea Josefa Dolores Rosario Trinidad Soledad Milagros Esperanza '
    'Remedios Montserrat Núria Mercè Jordi Àlex Pérez García Martínez López Sánchez González Gómez Fernández '
    'Rodríguez Hernández Jiménez Muñoz Álvarez Gutiérrez Domínguez Vázquez Ramírez Martín Díaz Ruiz').split()
    if any(ord(c) > 127 for c in n)}

# IBGE strips accents from its ranking; these are the names as Brazil writes them.
BR_SPELLING = {'ANTONIA': 'Antônia', 'MARCIA': 'Márcia', 'PATRICIA': 'Patrícia', 'JESSICA': 'Jéssica',
               'LETICIA': 'Letícia', 'JULIA': 'Júlia', 'JOSE': 'José', 'JOAO': 'João', 'ANTONIO': 'Antônio'}


def spanish(name: str) -> str:
    return ' '.join(SPANISH_ACCENTS.get(fold(w), w) for w in title(name, particles=True).split(' '))


IRISH_O = {'OBRIEN', 'OCONNOR', 'ONEILL', 'ODONNELL', 'OCONNELL', 'ONEAL', 'OHARA', 'OKEEFE', 'OROURKE',
           'OLEARY', 'OREILLY', 'OMALLEY', 'OSULLIVAN', 'OBRYANT', 'ODANIEL', 'OSHEA', 'ODONOVAN', 'OGRADY'}


def surname_title(name: str) -> str:
    name = re.sub(r"^(MC|MAC|Mc|Mac) (?=\w)", lambda m: m.group(1), name)
    name = re.sub(r"^(O|Ó) (?=\w)", lambda m: m.group(1) + "'", name)
    if name.startswith("O'") or name.startswith("Ó'"):
        return name[:2] + title(name[2:], particles=False)
    if name in IRISH_O:
        return "O'" + name[1:].capitalize()
    if name.startswith('MC') and len(name) > 3 and name.isupper():
        return 'Mc' + name[2:].capitalize()
    return title(name, particles=True)


# ── Official statistics: given names ─────────────────────────────────────────
# Each reader returns {'F': {name: count}, 'M': {name: count}}.


def both():
    return {'F': defaultdict(float), 'M': defaultdict(float)}


def us(src):
    out = both()
    for sex, file in (('F', 'dist.female.first'), ('M', 'dist.male.first')):
        for line in (src / file).read_text().splitlines():
            parts = line.split()
            if len(parts) >= 2:
                out[sex][title(parts[0])] += float(parts[1])
    return out


def gb(src):
    import openpyxl
    out = both()
    wb = openpyxl.load_workbook(src / 'gb-ons.xlsx', read_only=True)
    for sex, sheet in (('F', 'Table_1'), ('M', 'Table_2')):
        header = None
        for row in wb[sheet].iter_rows(values_only=True):
            if row and row[0] == 'Name':
                header = row
                continue
            if header and row and row[0]:
                for i, col in enumerate(header):
                    if isinstance(col, str) and col.endswith('Count') and isinstance(row[i], (int, float)):
                        out[sex][str(row[0])] += row[i]
    # Northern Ireland: one table per sex, each year three columns (name, number, rank).
    wb = openpyxl.load_workbook(src / 'ni-full.xlsx', read_only=True)
    for sex, sheet in (('M', 'Table 1'), ('F', 'Table 2')):
        started = False
        for row in wb[sheet].iter_rows(values_only=True):
            if row and isinstance(row[0], str) and row[0].endswith('Name'):
                started = True
                continue
            if started and row:
                for i in range(0, len(row) - 1, 3):
                    if isinstance(row[i], str) and isinstance(row[i + 1], (int, float)):
                        out[sex][row[i].strip()] += row[i + 1]
    return out


def fr(src):
    out = both()
    with zipfile.ZipFile(src / 'fr-insee.zip') as z:
        name = [n for n in z.namelist() if n.endswith('.csv')][0]
        for row in csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8'), delimiter=';'):
            if row['annais'].isdigit() and int(row['annais']) >= FROM_YEAR and not row['preusuel'].startswith('_'):
                out['M' if row['sexe'] == '1' else 'F'][title(row['preusuel'])] += float(row['nombre'])
    return out


def ie(src):
    out = both()
    for sex, file, stat, col in (('F', 'ie-girls.csv', 'VSA60C01', 'Girls Names'), ('M', 'ie-boys.csv', 'VSA50C01', 'Boys Names')):
        for row in csv.DictReader(open(src / file, encoding='utf-8-sig')):
            if row['STATISTIC'] == stat and row['VALUE'] and int(row['Year']) >= FROM_YEAR:
                out[sex][row[col]] += float(row['VALUE'])
    return out


def ca(src):
    out = both()
    for sex, file in (('F', 'ca-on-f.csv'), ('M', 'ca-on-m.csv')):
        for row in csv.reader(open(src / file, encoding='utf-8-sig')):
            if len(row) >= 3 and row[0].isdigit() and int(row[0]) >= FROM_YEAR and row[2].strip().isdigit():
                out[sex][title(row[1].strip())] += float(row[2])
    return out


def no(src):
    out = both()
    codes = json.loads((src / 'no-ssb.json').read_text())['variables'][0]['values']
    # Statistics Norway writes its CSV in Latin-1, the names in the table's order;
    # a code's first digit is 1 for girls, 2 for boys.
    rows = list(csv.reader(open(src / 'no-ssb.csv', encoding='latin-1')))[1:]
    for code, row in zip(codes, rows):
        if row[1].strip().isdigit():
            out['F' if code[0] == '1' else 'M'][row[0]] += float(row[1])
    return out


def br(src):
    out = both()
    for sex in ('F', 'M'):
        for entry in json.loads((src / f'br-ibge-{sex.lower()}.json').read_text())[0]['res']:
            out[sex][BR_SPELLING.get(entry['nome'], title(entry['nome']))] += float(entry['frequencia'])
    return out


def es(src):
    import openpyxl
    out = both()
    wb = openpyxl.load_workbook(src / 'es-ine.xlsx', read_only=True)
    for sex, sheet in (('M', 'Hombres'), ('F', 'Mujeres')):
        for row in wb[sheet].iter_rows(values_only=True):
            if row and isinstance(row[0], int) and isinstance(row[1], str) and isinstance(row[2], (int, float)):
                out[sex][spanish(row[1])] += row[2]
    return out


def au(src):
    out = both()
    for row in csv.DictReader(open(src / 'au-qld-1960-2005.csv', encoding='utf-8-sig')):
        if row['Count'].strip().isdigit():
            out['F' if row['Sex'].startswith('F') else 'M'][title(row['Name'])] += float(row['Count'])
    for file in ('au-qld-2015.csv', 'au-qld-2025.csv'):
        for row in csv.DictReader(open(src / file, encoding='utf-8-sig')):
            for sex, name_col, count_col in (('F', 'Girl Names', 'Count of Girl Names'), ('M', 'Boy Names', 'Count of Boy Names')):
                if row.get(name_col) and (row.get(count_col) or '').strip().isdigit():
                    out[sex][title(row[name_col])] += float(row[count_col])
    return out


def de(src):
    """Leipzig and Bonn count every given name; position 1 is the first name, the rest middle names."""
    out = both()
    for file in sorted(src.glob('de-leipzig-*.csv')):
        for row in csv.DictReader(open(file, encoding='utf-8-sig'), delimiter=';'):
            if row['geschlecht'] in ('w', 'm') and row['anzahl'].isdigit() and row['position'] == '1':
                out['F' if row['geschlecht'] == 'w' else 'M'][row['vorname']] += float(row['anzahl'])
    for file in sorted(src.glob('de-bonn-*.csv')):
        sex = 'F' if '-f-' in file.name else 'M'
        for row in csv.DictReader(open(file, encoding='utf-8-sig')):
            if str(row['anzahl']).isdigit() and row['position'] == '1':
                out[sex][row['vorname']] += float(row['anzahl'])
    return out


def fi(src):
    import openpyxl
    out = both()
    wb = openpyxl.load_workbook(src / 'fi-first.xlsx', read_only=True)
    # "ens": the first of a person's given names, as a character would be called.
    for sex, sheet in (('M', 'Miehet ens'), ('F', 'Naiset ens')):
        for row in wb[sheet].iter_rows(min_row=2, values_only=True):
            if row and isinstance(row[0], str) and isinstance(row[1], (int, float)):
                out[sex][row[0]] += row[1]
    return out


def se(src):
    out = both()
    for row in csv.DictReader(open(src / 'se-newborn.csv', encoding='latin-1')):
        if row['GRUPPERING'] == 'Total' and row['ANTAL'].isdigit():
            out['F' if row['KÖN'].startswith('K') else 'M'][row['NAMN']] += float(row['ANTAL'])
    return out


def be(src):
    import openpyxl
    out = both()
    for sex in ('F', 'M'):
        wb = openpyxl.load_workbook(src / f'be-{sex.lower()}-2016-2025.xlsx', read_only=True)
        for row in wb[wb.sheetnames[0]].iter_rows(min_row=2, values_only=True):
            if row and isinstance(row[3], str) and isinstance(row[4], (int, float)):
                out[sex][row[3]] += row[4]
    return out


def ranked(names):
    """Shares for a list in rank order: 1/rank, so the first counts most."""
    return {n: 1 / (i + 1) for i, n in enumerate(dict.fromkeys(names))}


def dk(src):
    out = both()
    for sex, file in (('F', 'Fornavne - kvinder - 1000 mest frekvente.txt'), ('M', 'Fornavne - mænd - 1000 mest frekvente.txt')):
        lines = [l.split('\t')[0].strip() for l in (src / 'dk' / file).read_text(encoding='utf-8').splitlines()]
        out[sex].update(ranked([title(l) for l in lines if l]))
    return out


def lu(src):
    out = both()
    rows = list(csv.DictReader(open(src / 'lu-2020.csv', encoding='latin-1')))
    for sex in ('F', 'M'):
        out[sex].update(ranked([r['PRENOM'] for r in rows if r['SEXE'] == sex]))
    return out


OFFICIAL_GIVEN = {'US': us, 'GB': gb, 'FR': fr, 'IE': ie, 'CA': ca, 'NO': no, 'BR': br, 'ES': es, 'AU': au,
                  'DE': de, 'FI': fi, 'SE': se, 'BE': be, 'DK': dk, 'LU': lu}

# ── Official statistics: surnames ────────────────────────────────────────────


def us_surnames(src):
    with zipfile.ZipFile(src / 'surnames.zip') as z:
        name = [n for n in z.namelist() if n.endswith('.csv')][0]
        rows = csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8'))
        return {surname_title(r['name']): float(r['count']) for r in rows if r['name'] != 'ALL OTHER NAMES' and r['count'].isdigit()}


def fr_surnames(src):
    out = defaultdict(float)
    for row in csv.DictReader(open(src / 'fr-patronymes.csv', encoding='utf-8')):
        if row['count'].isdigit():
            out[surname_title(row['patronyme'])] += float(row['count'])
    return out


def fi_surnames(src):
    import openpyxl
    wb = openpyxl.load_workbook(src / 'fi-surnames.xlsx', read_only=True)
    return {r[0]: float(r[1]) for r in wb['Nimet'].iter_rows(min_row=2, values_only=True)
            if r and isinstance(r[0], str) and isinstance(r[1], (int, float))}


def dk_surnames(src):
    lines = (src / 'dk' / 'Efternavne - 5000 mest frekvente.txt').read_text(encoding='utf-8').splitlines()
    return ranked([surname_title(l.split('\t')[0].strip()) for l in lines if l.strip()])


def ie_surnames(src):
    out = defaultdict(float)
    for row in csv.DictReader(open(src / 'ie-surnames.csv', encoding='utf-8-sig')):
        if row['STATISTIC'] == 'VSA110C02' and row['VALUE']:
            out[surname_title(row['Surnames'])] += float(row['VALUE'])
    return out


def ch_surnames(src):
    out = defaultdict(float)
    for row in csv.DictReader(open(src / 'ch-zurich-surnames.csv', encoding='utf-8-sig')):
        # Names too rare to publish are grouped as "Andere Nachnamen" (other surnames).
        if row['Nachname'] != 'Andere Nachnamen':
            out[row['Nachname']] += float(row['AnzBestWir'] or 0)
    return out


OFFICIAL_SURNAMES = {'US': us_surnames, 'FR': fr_surnames, 'FI': fi_surnames, 'DK': dk_surnames,
                     'IE': ie_surnames, 'CH': ch_surnames}

# ── Wikipedia ────────────────────────────────────────────────────────────────

REGION_OVERRIDES = {
    'Arab world': ARAB, 'Basque Country': 'ES', 'Bosniaks': 'BA', 'Canary Islands': 'ES', 'Catalonia': 'ES',
    'Dubai': 'AE', 'East Timor': 'TL', 'Ivory Coast': 'CI', 'Moscow': 'RU', 'Serbs': 'RS', 'Tahiti': 'PF',
    'Turkey': 'TR', 'Korea': 'KR', 'Kosovo': 'XK', 'England': 'GB', 'Scotland': 'GB', 'Wales': 'GB',
    'Northern Ireland': 'GB', 'Hawaii': 'US', 'Quebec': 'CA', 'Croats': 'HR',
    'Most common Swedish surnames in Finland': 'FI',
}
NOT_PLACES = {'By province', 'Category', 'External links', 'Further reading', 'Given names', 'Notes',
              'References', 'See also', 'Surnames', 'Contents', 'Sources', 'Bibliography', 'Literature'}


def region_code(text: str):
    import pycountry
    name = re.split(r'\s*[\(\[]', text)[0].strip()
    if name in NOT_PLACES or not name:
        return None
    for part in (name, name.split(',')[0].strip(), re.split(r'\s+[–-]\s+', name)[0].strip()):
        if part in REGION_OVERRIDES:
            return REGION_OVERRIDES[part]
        last = part.split(',')[-1].strip()
        if last in REGION_OVERRIDES:
            return REGION_OVERRIDES[last]
    base = re.split(r'\s+[–-]\s+|,', name)[0].strip()
    try:
        return pycountry.countries.lookup(base).alpha_2
    except LookupError:
        try:
            return pycountry.countries.search_fuzzy(base)[0].alpha_2
        except LookupError:
            return None


def page(src, file):
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(open(src / 'wiki' / file, encoding='utf-8'), 'lxml')
    return max(soup.select('.mw-parser-output'), key=lambda x: len(str(x)))


def grid(table):
    """A table as rows of cell texts, rowspans and colspans filled in, and the header rows' text per column."""
    rows, carry = [], {}
    for tr in table.find_all('tr'):
        if tr.find_parent('table') is not table:
            continue
        row, col = [], 0
        cells = tr.find_all(['th', 'td'], recursive=False)
        it = iter(cells)
        while True:
            while col in carry:
                text, left = carry[col]
                row.append(text)
                carry[col] = (text, left - 1) if left > 1 else None
                if carry[col] is None:
                    del carry[col]
                col += 1
            cell = next(it, None)
            if cell is None:
                break
            text = cell.get_text(' ', strip=True)
            for _ in range(int(cell.get('colspan', 1) or 1)):
                if int(cell.get('rowspan', 1) or 1) > 1:
                    carry[col] = (text, int(cell['rowspan']) - 1)
                row.append(text)
                col += 1
        rows.append((all(c.name == 'th' for c in cells) and bool(cells), row))
    head = [r for is_head, r in rows if is_head]
    body = [r for is_head, r in rows if not is_head]
    width = max((len(r) for _, r in rows), default=0)
    labels = [' '.join(h[i] for h in head if i < len(h)) for i in range(width)]
    return labels, body


def column(labels, *patterns):
    for pattern in patterns:
        for i, label in enumerate(labels):
            if re.search(pattern, label, re.I):
                return i
    return None


def wiki_given(src):
    """Wikipedia's "List of most popular given names": per country, names in rank order."""
    out = {'F': defaultdict(list), 'M': defaultdict(list)}
    c = page(src, 'given-popular.html')
    sex = None
    for el in c.find_all(['h4', 'table']):
        if el.name == 'h4':
            text = el.get_text(' ', strip=True).lower()
            sex = 'M' if text.startswith('male') else 'F' if text.startswith('female') else None
            continue
        if not sex:
            continue
        for tr in el.find_all('tr')[1:]:
            cells = tr.find_all(['th', 'td'])
            if len(cells) < 2:
                continue
            code = region_code(cells[0].get_text(' ', strip=True))
            if not code:
                continue
            names = [clean(td.get_text(' | ', strip=True).split(' | ')[0]) for td in cells[1:]]
            if code in PINYIN:
                names = [pinyin(n) for n in names]
            rank = out[sex][code]
            for i, n in enumerate(names):
                if latin(n):
                    rank.append((i, n))
    return {sex: {code: [n for _, n in sorted(v, key=lambda x: x[0])] for code, v in d.items()} for sex, d in out.items()}


def wiki_korea(src):
    """South Korea's most popular given names by year, with counts: boys' table, then girls'."""
    out = both()
    c = page(src, 'kr-given.html')
    # Each year's boys' and girls' tables sit side by side inside an outer table; the header breaks "Common<br>spelling".
    tables = [t for t in c.find_all('table')
              if not t.find('table') and t.find('th') and t.find('th').get_text(' ', strip=True).startswith('Common spelling')]
    for i, t in enumerate(tables):
        labels, body = grid(t)
        name, count = column(labels, r'^Common spelling'), column(labels, r'^Count')
        for row in body:
            if name is not None and count is not None and len(row) > max(name, count):
                n = clean(row[name])
                number = re.sub(r'[^\d]', '', row[count])
                if latin(n) and number:
                    out['M' if i % 2 == 0 else 'F'][n] += float(number)
    return out


def category(src, file):
    """A category page's names: single words, a "(given name)" or "(surname)" note dropped."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(open(src / 'wiki' / file, encoding='utf-8'), 'lxml')
    names = []
    for a in soup.select('#mw-pages li a'):
        n = re.sub(r'\s*\(.*\)$', '', a.get_text(strip=True)).strip()
        if latin(n) and ' ' not in n:
            names.append(nfc(n))
    return names


def wiki_arabic(src):
    out = {'F': [], 'M': []}
    c = page(src, 'arabic-given.html')
    sex = None
    for el in c.find_all(['h2', 'li']):
        if el.name == 'h2':
            text = el.get_text(strip=True)
            sex = 'M' if text == 'Masculine' else 'F' if text == 'Feminine' else None
            continue
        if sex:
            n = re.sub(r'\s*\(.*$', '', el.get_text(' ', strip=True)).strip()
            if latin(n) and len(n) > 1 and len(n.split()) <= 3 and n[0].isupper():
                out[sex].append(nfc(n))
    return out


def wiki_surnames(src):
    """Wikipedia's lists of most common surnames, by continent and country: per country, in rank order."""
    out = defaultdict(list)
    for file in ('surnames-europe.html', 'surnames-asia.html', 'surnames-north-america.html',
                 'surnames-oceania.html', 'surnames-south-america.html'):
        c = page(src, file)
        code = None
        for el in c.find_all(['h2', 'h3', 'table']):
            if el.name in ('h2', 'h3'):
                found = region_code(el.get_text(' ', strip=True))
                if found or el.name == 'h2':
                    code = found
                continue
            if not code or 'navbox' in (el.get('class') or []):
                continue
            labels, body = grid(el)
            col = column(labels, r'romani[sz]|transliter|latin', r'surname|family name|last name', r'^name')
            if col is None:
                continue
            names = [surname_cell(r[col], code) for r in body if len(r) > col]
            out[code].extend(n for n in names if latin(n) and n[0].isupper() and len(n.split()) <= 2)
    return {c: list(dict.fromkeys(v)) for c, v in out.items()}


SURNAME_PARTICLES = PARTICLES | {'dela', 'di', 'le', 'el', 'al', 'ben', 'bin', 'ibn', 'mac', 'mc', 'st', 'san', 'abu'}


def surname_cell(cell: str, code: str) -> str:
    """A surname from a table cell; a second spelling after it ("Levi Levy") is left out."""
    name = clean(cell)
    if code in PINYIN:
        return pinyin(name)
    words = name.split()
    if len(words) == 2 and words[0].lower() not in SURNAME_PARTICLES and words[1][:1].isupper():
        return words[0]
    return name


def wiki_china(src):
    """The 400 commonest Chinese surnames with their share of the population; pinyin without tone marks."""
    c = page(src, 'cn-surnames.html')
    for t in c.find_all('table'):
        labels, body = grid(t)
        pinyin, share = column(labels, r'^Pinyin$', r'Pinyin'), column(labels, r'% of pop')
        if pinyin is not None and share is not None and len(body) > 300:
            out = {}
            for r in body:
                if len(r) > max(pinyin, share):
                    n = clean(fold(r[pinyin]).capitalize())
                    v = re.sub(r'[^\d.]', '', r[share])
                    if latin(n) and v:
                        out.setdefault(n, float(v))
            return out
    return {}


def wiki_table_counts(src, file, code, name_pattern, count_pattern):
    c = page(src, file)
    for t in c.find_all('table'):
        labels, body = grid(t)
        name, count = column(labels, name_pattern), column(labels, count_pattern)
        if name is None or count is None or len(body) < 20:
            continue
        out = {}
        for r in body:
            if len(r) > max(name, count):
                n = surname_cell(r[name], code)
                v = re.sub(r'[^\d]', '', r[count])
                if latin(n) and v:
                    out.setdefault(n, float(v))
        return out
    return {}


def wiki_germany(src):
    c = page(src, 'de-surnames.html')
    names = []
    ol = c.find('ol')
    if ol:
        names = [(i + 1, clean(li.get_text(' ', strip=True))) for i, li in enumerate(ol.find_all('li', recursive=False))]
    for ul in c.find_all('ul'):
        for li in ul.find_all('li', recursive=False):
            m = re.match(r'(\d+)\.\s*(.+)', li.get_text(' ', strip=True))
            if m:
                names.append((int(m.group(1)), clean(m.group(2))))
    return {n: 1 / rank for rank, n in sorted(names) if latin(n)}

# ── Ranking ──────────────────────────────────────────────────────────────────


def shares(counts):
    total = sum(counts.values()) or 1
    return {n: c / total for n, c in counts.items()}


class Pool:
    """Names from every country, with their shares, spellings and the countries they are common in."""

    def __init__(self, countries: int):
        self.countries = countries
        self.score = defaultdict(float)
        self.spellings = defaultdict(lambda: defaultdict(float))
        self.rank = defaultdict(dict)
        self.required = set()

    def add(self, code: str, counts, keep: int = EACH_COUNTRY, words: int = 2):
        names = {n: c for n, c in counts.items()
                 if latin(n) and len(n) >= 2 and len(n.split()) <= words and fold(n) not in NOT_NAMES}
        for rank, (name, share) in enumerate(sorted(shares(names).items(), key=lambda kv: (-kv[1], kv[0]))):
            k = key(name)
            self.score[k] += share / self.countries
            self.spellings[k][name] += share
            self.rank[k][code] = min(self.rank[k].get(code, rank), rank)
            if rank < keep:
                self.required.add(k)

    def curated(self, code: str, names, known=None):
        """Names from a list without counts: kept, tagged with `code`, scored as little as anything."""
        for name in names:
            k = key(name)
            if (known is not None and k not in known) or fold(name) in NOT_NAMES:
                continue
            self.spellings[k][name] += 1e-9
            self.rank[k].setdefault(code, 0)
            self.required.add(k)

    def best(self, count: int):
        def order(k):
            # Ties go by key: the pool is a set, whose order changes from run to run with Python's hash seed.
            return -self.score.get(k, 0), k

        by_score = sorted(self.score.keys() | self.required, key=order)
        chosen = [k for k in by_score if k in self.required][:count]
        chosen += [k for k in by_score if k not in self.required][:count - len(chosen)]
        chosen.sort(key=order)
        out = []
        for k in chosen:
            spelling = max(self.spellings[k], key=self.spellings[k].get)
            tags = [c for c, r in sorted(self.rank[k].items(), key=lambda kv: kv[1]) if r < COUNTRY_TOP]
            out.append((spelling, tags or [min(self.rank[k], key=self.rank[k].get)]))
        return out


def first_names(src):
    official = {code: read(src) for code, read in OFFICIAL_GIVEN.items()}
    wiki = wiki_given(src)
    korea = wiki_korea(src)
    arabic = wiki_arabic(src)
    indian = {'F': category(src, 'in-feminine.html'), 'M': category(src, 'in-masculine.html')}
    indian_any = category(src, 'in-given.html')
    lines = []
    for sex in ('F', 'M'):
        others = {c: v for c, v in wiki[sex].items() if c not in official and c != 'KR'}
        pool = Pool(len(official) + len(others) + 1)
        for code, data in official.items():
            pool.add(code, data[sex])
        pool.add('KR', korea[sex])
        for code, names in others.items():
            pool.add(code, ranked(names))
        pool.curated(ARAB, arabic[sex])
        pool.curated('IN', indian[sex])
        # Indian names whose sex the category does not say: only those another list gives this sex.
        pool.curated('IN', indian_any, known=set(pool.score) - {key(n) for n in indian['M' if sex == 'F' else 'F']})
        for spelling, tags in pool.best(PER_SEX):
            lines.append(f'{spelling}\t{sex}\t{" ".join(tags)}')
    return lines


def restore_accents(counts, spellings):
    """An accent-stripped source's names, accented as `spellings` write them where that is unambiguous."""
    accented = defaultdict(set)
    for name in spellings:
        if fold(name) != name.casefold():
            accented[fold(name)].add(name)
    out = defaultdict(float)
    for name, count in counts.items():
        forms = accented.get(fold(name), set())
        out[next(iter(forms)) if len(forms) == 1 and fold(name) == name.casefold() else name] += count
    return out


def surnames(src):
    official = {code: read(src) for code, read in OFFICIAL_SURNAMES.items()}
    wiki = wiki_surnames(src)
    # France's surname file is in capitals without accents: they come back from INSEE's
    # accented first names (André, Noël…) and Wikipedia's French surnames.
    french = OFFICIAL_GIVEN['FR'](src)
    official['FR'] = restore_accents(official['FR'], [*french['F'], *french['M'], *wiki.get('FR', [])])
    wiki['CN'] = wiki_china(src) or wiki.get('CN', [])
    wiki['JP'] = wiki_table_counts(src, 'jp-surnames.html', 'JP', r'Romaji', r'Numbers') or wiki.get('JP', [])
    wiki['HR'] = wiki_table_counts(src, 'hr-surnames.html', 'HR', r'^Surname', r'2021') or wiki.get('HR', [])
    wiki['DE'] = wiki_germany(src) or wiki.get('DE', [])
    others = {c: v for c, v in wiki.items() if c not in official and v}
    pool = Pool(len(official) + len(others))
    for code, counts in official.items():
        pool.add(code, counts)
    for code, names in others.items():
        pool.add(code, names if isinstance(names, dict) else ranked(names))
    pool.curated('IE', category(src, 'ie-surnames.html'))
    # No Arab country publishes surnames. Arab family names are mostly a forebear's given name,
    # so the Arab world's are its masculine given names that the sources above show as surnames.
    pool.curated(ARAB, wiki_arabic(src)['M'], known=set(pool.spellings))
    return [f'{s}\t{" ".join(tags)}' for s, tags in pool.best(SURNAMES)]


def countries(lines, field: int) -> int:
    return len({c for line in lines for c in line.split('\t')[field].split()} - {ARAB})


def main():
    src = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / 'frontend/src/data/names'
    out.mkdir(parents=True, exist_ok=True)
    first = first_names(src)
    (out / 'first-names.txt').write_text(
        f'# Common first names from {countries(first, 2)} countries, by the sources in README.md, most common first.\n'
        '# CC BY-SA 4.0: see LICENSE.md.\n'
        '# Each line: name, F or M, then the countries (ISO codes; ARAB for the Arab world) where it is\n'
        f'# among the {COUNTRY_TOP} most common, most common there first.\n' + '\n'.join(first) + '\n', encoding='utf-8')
    last = surnames(src)
    (out / 'surnames.txt').write_text(
        f'# Common surnames from {countries(last, 1)} countries, by the sources in README.md, most common first.\n'
        '# CC BY-SA 4.0: see LICENSE.md.\n'
        f'# Each line: surname, then the countries where it is among the {COUNTRY_TOP} most common.\n'
        + '\n'.join(last) + '\n', encoding='utf-8')
    print(f'{len(first)} first names, {len(last)} surnames written to {out}')


if __name__ == '__main__':
    main()

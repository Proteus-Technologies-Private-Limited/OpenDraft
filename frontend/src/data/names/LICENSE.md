# Licence of the name lists

OpenDraft's code is under the MIT licence. These two data files are not. They are built from other people's data, and each is shared under the licence that data requires.

## `first-names.txt`: CC BY-SA 4.0

`first-names.txt` is licensed under the [Creative Commons Attribution-ShareAlike 4.0 International licence](https://creativecommons.org/licenses/by-sa/4.0/) (CC BY-SA 4.0). It includes names taken from Wikipedia's lists, whose text is under CC BY-SA 4.0, so an adapted version must be shared under the same licence.

## `surnames.txt`: ODbL 1.0

`surnames.txt` is made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (ODbL). It includes surnames from *Liste des patronymes* on data.gouv.fr, which is under the ODbL. As the ODbL requires, a public adapted version of this file must be offered under the ODbL too. Some of its surnames come from Wikipedia's lists under CC BY-SA 4.0; their pages are credited in [README.md](README.md).

## Attribution

[README.md](README.md) lists every source with its licence and the credit it asks for. The sources include:

- the Open Government Licence v3.0 (United Kingdom) and the Open Government Licence – Ontario
- Licence Ouverte / Open Licence 2.0 (France)
- Datenlizenz Deutschland – Namensnennung 2.0 (Leipzig)
- Creative Commons Attribution 4.0 (Ireland, Norway, Queensland, Finland, Belgium, Denmark)
- CC0 1.0 (Bonn, Luxembourg, Zürich)
- public domain (the US Census Bureau)

They allow this use on condition that the sources are credited and the changes noted.

**Changes made to the sources:** names were taken from each source and re-spelt as described in README.md (title case, accents restored or corrected, placeholders removed). They were then ranked by their share in each country, merged across countries and cut to 5,000 per list. `test-script/build_name_lists.py` is the full method.

The sources' publishers do not endorse OpenDraft or these lists.

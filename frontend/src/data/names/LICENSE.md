# Licence of the name lists

OpenDraft's code is under the MIT licence. These two data files are not. They are built from other people's data and shared under the licence that data requires.

## Both files: CC BY-SA 4.0

`first-names.txt` and `surnames.txt` are licensed under the [Creative Commons Attribution-ShareAlike 4.0 International licence](https://creativecommons.org/licenses/by-sa/4.0/) (CC BY-SA 4.0). Both include names taken from Wikipedia's lists, whose text is under CC BY-SA 4.0, so an adapted version must be shared under the same licence. Every other source asks only for credit, which this licence keeps.

## Attribution

[README.md](README.md) lists every source with its licence and the credit it asks for. The sources include:

- the Open Government Licence v3.0 (United Kingdom) and the Open Government Licence – Ontario
- Licence Ouverte / Open Licence 2.0 (INSEE's Fichier des prénoms; *Liste des patronymes* on data.gouv.fr, from the SIRENE register)
- Datenlizenz Deutschland – Namensnennung 2.0 (Leipzig)
- Creative Commons Attribution 4.0 (Ireland, Norway, Queensland, Finland, Belgium, Denmark)
- CC0 1.0 (Bonn, Luxembourg, Zürich)
- public domain (the US Census Bureau)
- the reuse terms of INE (Spain) and IBGE (Brazil), which allow reuse with the source credited, and Skatteverket's (Sweden), free to use without agreement or fee

They allow this use on condition that the sources are credited and the changes noted.

**Changes made to the sources:** names were taken from each source and re-spelt as described in README.md (title case, accents restored or corrected, placeholders removed). They were then ranked by their share in each country, merged across countries and cut to 5,000 per list. `test-script/build_name_lists.py` is the full method.

The sources' publishers do not endorse OpenDraft or these lists.

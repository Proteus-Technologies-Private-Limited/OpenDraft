# Name lists

Plain text lists that **Tools > Character Name Ideas…** draws from. Anyone can read or reuse them. Lines starting with `#` are comments.

- **`first-names.txt`:** the 1,000 most common first names across the countries below (500 female, 500 male), most common first. Each line is tab-separated: the name, `F` or `M`, then the countries where it is among the 300 most common (ISO codes), most common there first.
- **`surnames.txt`:** the 1,000 most common surnames in the United States, most common first.

## How the first names are ranked

Each country's names are counted as shares of that country's people, or births, of the same sex, so a large country doesn't drown out a small one. A name's world score is its average share across the countries. Each country's 25 most common names per sex are always kept, so every country is represented.

Birth registers are counted from 1940 on, roughly the people alive now, so a script's older characters get names of their generation too.

Names are compared with their accents: Emma and Émma are different names. Spellings are as each source writes them, except that IBGE strips accents, so its names are written as they are in Brazil (José, João, Patrícia…).

## Sources

All are official statistics published for reuse. The licences that ask for attribution are credited here.

| Code | Country | Source | Covers | Licence |
|---|---|---|---|---|
| US | United States | US Census Bureau: [1990 first names](https://www2.census.gov/topics/genealogy/1990surnames/) (`dist.female.first`, `dist.male.first`) and [2010 surnames](https://www2.census.gov/topics/genealogy/2010surnames/names.zip) | Population, 1990 / 2010 | Public domain (US government work) |
| GB | England and Wales | Office for National Statistics: [Baby names in England and Wales, 1996 to 2025](https://www.ons.gov.uk/peoplepopulationandcommunity/birthsdeathsandmarriages/livebirths/datasets/babynamesinenglandandwalesfrom1996) | Births, 1996–2025 | [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0. |
| FR | France | INSEE: [Fichier des prénoms](https://www.insee.fr/fr/statistiques/7633685) (`dpt2022`) | Births, 1940–2022 | [Licence Ouverte / Open Licence 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Source: INSEE, Fichier des prénoms. |
| IE | Ireland | Central Statistics Office: VSA50 (boys) and VSA60 (girls), [data.cso.ie](https://data.cso.ie/) | Births, 1964–2024 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: CSO Ireland. |
| CA | Canada (Ontario) | Government of Ontario: [Ontario top baby names](https://data.ontario.ca/dataset/ontario-top-baby-names-female) (female and male) | Births, 1940 on | [Open Government Licence – Ontario](https://www.ontario.ca/page/open-government-licence-ontario). Contains information licensed under the Open Government Licence – Ontario. |
| NO | Norway | Statistics Norway: [table 10501](https://www.ssb.no/en/statbank/table/10501) | Population, latest year | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: Statistics Norway. |
| BR | Brazil | IBGE: [Nomes no Brasil, Censo 2010](https://servicodados.ibge.gov.br/api/docs/nomes) (ranking) | Population, 2010 (top 20 per sex only) | Open data, IBGE. |

## Not included

- **India:** no government body publishes name statistics.
- **Spain (INE)** and **Queensland, Australia:** their files could not be fetched when this was built.

A future rebuild can add them, or other countries that publish open name statistics.

## Rebuilding

Download the files above into a folder, then run:

```
python3 test-script/build_name_lists.py <that folder>
```

The script's docstring lists the file name it expects for each source.

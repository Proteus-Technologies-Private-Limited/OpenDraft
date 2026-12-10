# Name lists

Plain text lists that **Tools > Character Name Ideas…** draws from. Lines starting with `#` are comments. They are not under OpenDraft's MIT licence: [`LICENSE.md`](LICENSE.md) gives the terms for reusing them.

- **`first-names.txt`:** 5,000 common female first names and 5,000 common male first names from 134 countries and the Arab world, most common first. Each line is tab-separated: the name, `F` or `M`, then the countries where it is among the 300 most common (ISO 3166 codes, or `ARAB` for the Arab world), most common there first.
- **`surnames.txt`:** 5,000 common surnames from 75 countries and the Arab world, most common first. Each line is tab-separated: the surname, then its countries, as above.

The app pairs a first name with a surname from the same country. A country with no surnames here borrows those of a country or region sharing its naming customs (the Arab world's for Egypt or Saudi Arabia, Peru's for Bolivia; `SURNAMES_FROM` in `utils/nameIdeas.ts`). Where none does, as in countries whose names traditionally have no family name, the first name comes alone.

The lists are not the whole world's most common names: they cover the countries their sources cover, each counted once.

**Licence:** both files are under CC BY-SA 4.0, as the Wikipedia material they include requires. [`LICENSE.md`](LICENSE.md) gives the terms and the sources' own.

## How the names are ranked

- **Each country counts once**, so a large country doesn't drown out a small one. Its names become shares: of its people or births where it publishes counts, or by rank where it publishes only a ranking, as Wikipedia's lists do.
- **A name's world score** is its average share over all the countries.
- **Every country is represented:** each country's 40 most common names are always kept, and so is every name in the curated lists (Arabic and Indian given names, Irish surnames). The rest are the highest scores.
- **Official statistics come first.** Wikipedia's lists are used only for countries without them.
- **Birth registers are counted from 1940 on**, roughly the people alive now, so a script's older characters get names of their generation too.

## How the names are written

- Placeholders and abbreviations in the registers (Baby, Infant, Wm, Md) are left out.
- Each name is spelt as its sources write it most often, accents and all. Names in capitals are title-cased ("MARÍA DEL CARMEN" becomes "María del Carmen", "OBRIEN" becomes "O'Brien").
- Sources that strip accents (Spain's INE, Brazil's IBGE) get them back for the common names that have them (José, João, Patrícia…), and accents some sources add wrongly are taken off (Ortíz becomes Ortiz).
- Names are compared with their accents: Emma and Émma are different names.
- Everything is in the Latin alphabet. Chinese is in pinyin without tone marks, Japanese in Hepburn, Korean in its common spelling, and Arabic and Indian names as English usually writes them.

## Sources

Every source is published for reuse. Each is credited here as its licence asks.

### Official statistics

| Code | Country | Source | Covers | Licence |
|---|---|---|---|---|
| US | United States | US Census Bureau: [1990 first names](https://www2.census.gov/topics/genealogy/1990surnames/) and [2010 surnames](https://www2.census.gov/topics/genealogy/2010surnames/names.zip) | Population, 1990 / 2010 | Public domain (US government work) |
| GB | United Kingdom | Office for National Statistics: [Baby names in England and Wales, 1996 to 2025](https://www.ons.gov.uk/peoplepopulationandcommunity/birthsdeathsandmarriages/livebirths/datasets/babynamesinenglandandwalesfrom1996); NISRA: [Northern Ireland baby names, full list 1997–2024](https://www.nisra.gov.uk/statistics/births-deaths-and-marriages/baby-names) | Births, 1996–2025 | [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0. |
| FR | France (first names) | INSEE: [Fichier des prénoms](https://www.insee.fr/fr/statistiques/7633685) (`dpt2022`) | Births, 1940–2022 | [Licence Ouverte / Open Licence 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Source: INSEE, Fichier des prénoms. |
| FR | France (surnames) | [Liste des patronymes](https://www.data.gouv.fr/fr/datasets/5bc35259634f41122d982759/), published on data.gouv.fr by one of its users, counted from the SIRENE business register | Surnames of people registered in SIRENE | [Licence Ouverte / Open Licence 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Source: Liste des patronymes, data.gouv.fr, from the SIRENE register. |
| IE | Ireland | Central Statistics Office: VSA50 (boys), VSA60 (girls) and VSA110 (surnames), [data.cso.ie](https://data.cso.ie/) | Births, 1964–2024 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: CSO Ireland. |
| CA | Canada (Ontario) | Government of Ontario: [Ontario top baby names](https://data.ontario.ca/dataset/ontario-top-baby-names-female) (female and male) | Births, 1940 on | [Open Government Licence – Ontario](https://www.ontario.ca/page/open-government-licence-ontario). Contains information licensed under the Open Government Licence – Ontario. |
| NO | Norway | Statistics Norway: [table 10501](https://www.ssb.no/en/statbank/table/10501) | Population | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: Statistics Norway. |
| BR | Brazil | IBGE: [Nomes no Brasil, Censo 2010](https://servicodados.ibge.gov.br/api/docs/nomes) | Population, 2010 (top 20 per sex only) | IBGE's open data, reusable with the source credited. Fonte: IBGE, Censo Demográfico 2010. |
| ES | Spain | INE: [Nombres y apellidos](https://www.ine.es/dyngs/INEbase/es/operacion.htm?c=Estadistica_C&cid=1254736177009&menu=ultiDatos&idp=1254734710990) (`nombres_por_edad_media.xlsx`) | Population | Reuse permitted with attribution. Source: INE. |
| AU | Australia (Queensland) | Queensland Government: [Top baby names](https://www.data.qld.gov.au/dataset/top-100-baby-names) | Births, 1960–2025 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: Queensland Government. |
| DE | Germany (Leipzig, Bonn) | City of Leipzig: [Vornamenstatistik](https://opendata.leipzig.de/en/dataset/vornamenstatistik-2025); City of Bonn: [Vornamen der Neugeborenen](https://opendata.bonn.de/node/2252) (2022, 2024, 2025) | Births | Leipzig: [Datenlizenz Deutschland – Namensnennung 2.0](https://www.govdata.de/dl-de/by-2-0). Source: Stadt Leipzig; ranked and merged with other sources as described above. Bonn: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Datenquelle: Open Data Stadt Bonn. |
| FI | Finland | Digital and Population Data Services Agency: [first names and surnames](https://avoindata.suomi.fi/data/dataset/57282ad6-3ab1-48fb-983a-8aba5ff8d29a) | Population | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: Digital and Population Data Services Agency. |
| SE | Sweden | Skatteverket: [names of newborns](https://skatteverket.entryscape.net/store/26/resource/417), via [Sveriges dataportal](https://www.dataportal.se/) | Births | Skatteverket's [open data](https://www.skatteverket.se/omoss/digitalasamarbeten/omvaraoppnadata/vadaroppnadata.4.96cca41179bad4b1aa68ec.html), free to use without agreement or fee. Source: Skatteverket. |
| BE | Belgium | Statbel: [first names of newborns, 2016–2025](https://statbel.fgov.be/en/themes/population/first-names) | Births, 2016–2025 | [Statbel open data licence (CC BY 4.0)](https://statbel.fgov.be/en/open-data). Source: Statbel. |
| DK | Denmark | Danmarks Statistik: [names registered in Denmark, 2020](https://sprogteknologi.dk/dataset/fornavne-og-efternavne-i-befolkningen-i-danmark), via the Danish Agency for Digital Government | Population | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kilde: Danmarks Statistik. |
| LU | Luxembourg | [Prénoms les plus donnés au Luxembourg](https://data.public.lu/fr/datasets/prenoms-les-plus-donnes-au-luxembourg/), data.public.lu | Births, 2020 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| CH | Switzerland (Zürich) | City of Zürich: [Nachnamen der Bevölkerung](https://data.stadt-zuerich.ch/dataset/bev_bestand_nachnamen_stadtquartier_od3710) | Population | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |

### Wikipedia

For the countries above without official statistics, and for the Arab world and India, the ranked lists on these English Wikipedia pages were used, as they were when this was built:

- [List of most popular given names](https://en.wikipedia.org/wiki/List_of_most_popular_given_names)
- [List of the most popular given names in South Korea](https://en.wikipedia.org/wiki/List_of_the_most_popular_given_names_in_South_Korea)
- [List of Arabic given names](https://en.wikipedia.org/wiki/List_of_Arabic_given_names)
- Categories: [Indian feminine given names](https://en.wikipedia.org/wiki/Category:Indian_feminine_given_names), [Indian masculine given names](https://en.wikipedia.org/wiki/Category:Indian_masculine_given_names), [Irish-language surnames](https://en.wikipedia.org/wiki/Category:Irish-language_surnames)
- Lists of most common surnames in [Asia](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_Asia), [Europe](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_Europe), [North America](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_North_America), [Oceania](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_Oceania) and [South America](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_South_America)
- [List of common Chinese surnames](https://en.wikipedia.org/wiki/List_of_common_Chinese_surnames), [List of the most common surnames in Japan](https://en.wikipedia.org/wiki/List_of_most_common_surnames_in_Japan), [Croatian surnames](https://en.wikipedia.org/wiki/Croatian_name), [List of the most common surnames in Germany](https://en.wikipedia.org/wiki/List_of_the_most_common_surnames_in_Germany)

Wikipedia's text is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The names were taken from these pages, with credit to their authors through the links above (each page's history lists them), and ranked and merged with the other sources as described above. Because of them, both lists are shared under CC BY-SA 4.0.

## Not included

- **India** publishes no name statistics, so its names come from Wikipedia's categories, without ranks.
- **China, Japan, Korea and most of Africa, Asia and Latin America** publish no open name files that could be found, so they rely on Wikipedia.

A future rebuild can add countries as they publish open name statistics.

## Rebuilding

Download the files above into a folder, and save the Wikipedia pages as HTML in a `wiki/` folder inside it. Then run:

```
python3 test-script/build_name_lists.py <that folder>
```

The script's docstring and its readers (`OFFICIAL_GIVEN`, `OFFICIAL_SURNAMES`) give the file name it expects for each source. The same sources always give the same lists: names that tie on how common they are go alphabetically.

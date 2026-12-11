# Real-data starting tokens (Dec 11)

How it works: each stat comes from real data (2023 where available), is converted to tokens on a log scale (smallest country = 1, biggest = 20), then every country is moved 30% of the way toward the class average for that stat. Engine levels, Manpower, Land use and population are unchanged.

- **Energy**: fossil fuel production + nuclear and renewable electricity, TWh (Our World in Data energy dataset).
- **Manufactured goods**: manufacturing value added, current US$ (World Bank, NV.IND.MANF.CD).
- **Food**: agriculture, forestry and fishing value added, current US$ (World Bank, NV.AGR.TOTL.CD).
- **Technology**: R&D spending, % of GDP (GB.XPD.RSDV.GD.ZS) × GDP (NY.GDP.MKTP.CD), US$ (World Bank).
- **Military**: military spending, current US$ (World Bank MS.MIL.XPND.CD, which is SIPRI's data).

Every number is read from the World Bank API (or OWID for energy), using each country's latest value from 2015–2023. Most are 2023. Older ones: USA manufacturing and agriculture (2021), Libya manufacturing (2017), South Sudan manufacturing, agriculture and GDP (2015), Sudan military (2021), Nigeria R&D (2019), South Africa R&D (2022).

Gaps with no World Bank value at all, filled by a rule (marked †):
- Sudan manufacturing: its GDP × the class median manufacturing share of GDP (11.5%).
- R&D for Libya, Sudan, South Sudan, Niger and Micronesia: none reported, counted as 0.01% of GDP.
- Micronesia military: none (it has no army), counted as $1 million.
- Micronesia energy: not in the OWID dataset (it produces almost none), counted as 0.01 TWh.

Averages (tokens before the 30% pull): E 14.1, G 14.1, F 12.2, T 13.0, D 13.3

| Country | Energy TWh | Manufacturing $B | Agriculture $B | R&D $B | Military $B | Tokens E / G / F / T / D | Total |
|---|---|---|---|---|---|---|---|
| CHN | 34036 | 4570.2 | 1258.7 | 470.9 | 296.3 | 18 / 18 / 18 / 17 / 17 | 88 |
| USA | 24989 | 2497.1 | 223.7 | 958.7 | 916.0 | 18 / 18 / 15 / 18 / 18 | 87 |
| IND | 5787 | 466.1 | 618.1 | 22.6 | 82.3 | 17 / 16 / 17 / 15 / 16 | 81 |
| RUS | 15144 | 265.2 | 61.8 | 19.1 | 109.2 | 18 / 16 / 13 / 15 / 16 | 78 |
| DEU | 577 | 864.1 | 42.4 | 143.9 | 68.6 | 15 / 17 / 13 / 16 / 15 | 76 |
| IDN | 5479 | 256.0 | 171.8 | 3.85 | 11.3 | 17 / 16 / 15 / 14 / 14 | 76 |
| BRA | 3044 | 290.4 | 132.0 | 26.2 | 21.8 | 16 / 16 / 14 / 15 / 14 | 75 |
| GBR | 914 | 281.3 | 22.2 | 91.5 | 73.6 | 15 / 16 / 12 / 16 / 16 | 75 |
| AUS | 5046 | 91.4 | 44.6 | 32.2 | 32.4 | 17 / 15 / 13 / 15 / 15 | 75 |
| JPN | 305 | 854.5 | 36.2 | 150.9 | 48.1 | 14 / 17 / 13 / 16 / 15 | 75 |
| FRA | 478 | 298.6 | 45.4 | 66.6 | 59.5 | 14 / 16 / 13 / 16 / 15 | 74 |
| SAU | 7329 | 193.7 | 29.9 | 6.03 | 77.8 | 17 / 15 / 12 / 14 / 16 | 74 |
| MEX | 1697 | 367.2 | 69.0 | 4.80 | 11.8 | 16 / 16 / 14 / 14 / 14 | 74 |
| ITA | 195 | 358.4 | 43.1 | 32.0 | 35.5 | 14 / 16 / 13 / 15 / 15 | 73 |
| TUR | 313 | 222.2 | 72.9 | 16.2 | 19.2 | 14 / 15 / 14 / 15 / 14 | 72 |
| ESP | 201 | 177.3 | 42.2 | 24.2 | 24.8 | 14 / 15 / 13 / 15 / 14 | 71 |
| ARG | 1072 | 107.3 | 38.0 | 3.90 | 4.88 | 15 / 15 / 13 / 14 / 13 | 70 |
| VNM | 604 | 104.6 | 51.5 | 1.80 | 7.96 | 15 / 15 / 13 / 13 / 13 | 69 |
| NGA | 1312 | 45.2 | 135.1 | 1.39 | 3.06 | 15 / 14 / 15 / 13 / 12 | 69 |
| ISR | 207 | 59.0 | 7.15 | 32.6 | 27.1 | 14 / 14 / 10 / 15 / 15 | 68 |
| PAK | 447 | 45.9 | 78.9 | 0.55 | 8.63 | 14 / 14 / 14 / 12 / 13 | 67 |
| ZAF | 1573 | 49.5 | 9.67 | 2.35 | 3.06 | 16 / 14 / 11 / 13 / 12 | 66 |
| UKR | 297 | 15.1 | 13.7 | 0.58 | 65.3 | 14 / 13 / 11 / 12 / 15 | 65 |
| KAZ | 1915 | 32.2 | 10.0 | 0.38 | 1.16 | 16 / 14 / 11 / 12 / 12 | 65 |
| AGO | 661 | 7.85 | 22.2 | 0.03 | 1.25 | 15 / 12 / 12 / 10 / 12 | 61 |
| ETH | 18 | 6.09 | 48.6 | 0.37 | 1.23 | 12 / 12 / 13 / 12 / 12 | 61 |
| KEN | 11 | 8.05 | 23.1 | 0.86 | 1.05 | 11 / 12 / 12 / 12 / 11 | 58 |
| COD | 16 | 5.76 | 7.25 | 0.28 | 0.79 | 11 / 12 / 10 / 12 / 11 | 56 |
| LBY | 822 | 1.88 | 0.78 | 0.00† | 1.57 | 15 / 11 / 7 / 8 / 12 | 53 |
| SDN | 45 | 4.58† | 12.1 | 0.00† | 0.37 | 12 / 12 / 11 / 8 / 10 | 53 |
| CUB | 1 | 12.0 | 2.96 | 0.42 | 0.13 | 9 / 13 / 9 / 12 / 9 | 52 |
| SSD | 85 | 0.42 | 1.24 | 0.00† | 0.15 | 13 / 10 / 8 / 7 / 10 | 48 |
| NER | 0 | 1.23 | 7.46 | 0.00† | 0.33 | 6 / 11 / 10 / 7 / 10 | 44 |
| FSM | 0† | 0.00 | 0.10 | 0.00† | 0.00† | 5 / 5 / 4 / 5 / 5 | 24 |
